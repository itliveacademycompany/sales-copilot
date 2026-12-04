import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Tx } from '../../db/index.js';
import { crmField, crmPipeline, crmSetting, crmStage, seat } from '../../db/schema/index.js';
import { CrmXatosi } from '../xato.js';
import { MAYDON_GURUHI, TALIM_BOSQICHLARI, TALIM_MAYDONLARI, XODIM_ROLLARI, type MaydonKaliti } from './belgilar.js';

/**
 * O'quv markazi moduli sozlamasi — `crm_setting.data.talim` da (boshqa CRM
 * sozlamalari bilan bir qatorda, lekin o'z sxemasi bilan).
 */
export const talimSxemasi = z.object({
  /** Hisobotlar shu voronka bitimlari bo'yicha. */
  pipelineId: z.string().uuid().nullable().default(null),
  /** Hisobot kaliti → CRM maydon ID si (`yosh`, `kurs`, `manba`…). */
  maydonlar: z.record(z.string(), z.string().uuid()).default({}),
  /** Har kuni rahbarga Telegram'da qisqa hisobot. */
  kunlik: z
    .object({
      yoqilgan: z.boolean().default(false),
      soat: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default('20:00'),
      /** Oxirgi yuborilgan kun (YYYY-MM-DD, Toshkent) — bir kunda ikki marta yubormaslik. */
      oxirgi: z.string().nullable().default(null),
    })
    .default({}),
  /** Meta Marketing API — reklama sarfini kunlik olish. */
  meta: z
    .object({
      adAccountId: z.string().regex(/^(act_)?\d{5,25}$/).nullable().default(null),
      oxirgiSinxron: z.string().nullable().default(null),
      xato: z.string().nullable().default(null),
    })
    .default({}),
  /** Reklama sarfi valyutasi (Ads Manager hisobiniki). */
  valyuta: z.string().min(3).max(3).default('USD'),
});
export type TalimSozlama = z.infer<typeof talimSxemasi>;

export async function talimSozlamasi(tx: Tx): Promise<TalimSozlama> {
  const [r] = await tx.select({ data: crmSetting.data }).from(crmSetting).limit(1);
  const xom = ((r?.data ?? {}) as Record<string, unknown>).talim ?? {};
  const p = talimSxemasi.safeParse(xom);
  return p.success ? p.data : talimSxemasi.parse({});
}

/** Qisman yangilash — `crm_setting.data.talim` ga birlashtiriladi (qolgan sozlamalarga tegmaydi). */
export async function talimSozlamasiniYoz(tx: Tx, businessId: string, yangi: TalimSozlama): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`crm-sozlama:${businessId}`}))`);
  const toza = talimSxemasi.parse(yangi);
  await tx
    .insert(crmSetting)
    .values({ businessId, data: { talim: toza } })
    .onConflictDoUpdate({
      target: crmSetting.businessId,
      set: { data: sql`jsonb_set(coalesce(${crmSetting.data}, '{}'::jsonb), '{talim}', ${JSON.stringify(toza)}::jsonb, true)`, updatedAt: new Date() },
    });
}

export const talimYangilash = z.object({
  kunlik: z.object({ yoqilgan: z.boolean(), soat: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) }).optional(),
  adAccountId: z
    .string()
    .trim()
    .regex(/^(act_)?\d{5,25}$/, "Reklama hisobi ID si: act_123… yoki faqat raqamlar")
    .nullable()
    .optional(),
  valyuta: z.string().trim().length(3).toUpperCase().optional(),
  /** Hisobot maydonlarini qo'lda qayta bog'lash (masalan, boshqa "Kurs" maydoni). */
  maydonlar: z.record(z.string(), z.string().uuid().nullable()).optional(),
});

export async function talimniYangila(tx: Tx, businessId: string, k: z.infer<typeof talimYangilash>): Promise<TalimSozlama> {
  const s = await talimSozlamasi(tx);
  if (k.kunlik) s.kunlik = { ...s.kunlik, ...k.kunlik };
  if (k.adAccountId !== undefined) s.meta = { ...s.meta, adAccountId: k.adAccountId, xato: null };
  if (k.valyuta) s.valyuta = k.valyuta;
  if (k.maydonlar) {
    const idlar = Object.values(k.maydonlar).filter((v): v is string => Boolean(v));
    if (idlar.length) {
      const bor = await tx.select({ id: crmField.id }).from(crmField).where(inArray(crmField.id, idlar));
      if (bor.length !== new Set(idlar).size) throw new CrmXatosi('yaroqsiz', 'Maydon topilmadi');
    }
    for (const [kalit, id] of Object.entries(k.maydonlar)) {
      if (!TALIM_MAYDONLARI.some((m) => m.kalit === kalit)) continue;
      if (id) s.maydonlar[kalit] = id;
      else delete s.maydonlar[kalit];
    }
  }
  await talimSozlamasiniYoz(tx, businessId, s);
  return s;
}

/**
 * "O'quv markazi" voronkasi va hisobot maydonlarini yaratadi (idempotent):
 *   • voronka bor bo'lsa — qayta yaratilmaydi;
 *   • maydon kodi bilan mavjud bo'lsa — qayta ishlatiladi, yetishmagan
 *     variantlar qo'shiladi (mavjudlari va ularning ID lari o'zgarmaydi);
 *   • yangi voronka ASOSIY qilinadi (yangi lidlar shu yerga tushadi).
 * Eski voronkalar va bitimlarga tegilmaydi.
 */
export async function talimniYoq(tx: Tx, businessId: string): Promise<TalimSozlama> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`crm-talim-yoqish:${businessId}`}))`);
  const s = await talimSozlamasi(tx);

  let pipelineId = s.pipelineId;
  if (pipelineId) {
    const [p] = await tx.select({ id: crmPipeline.id }).from(crmPipeline).where(and(eq(crmPipeline.id, pipelineId), isNull(crmPipeline.archivedAt))).limit(1);
    if (!p) pipelineId = null;
  }
  if (!pipelineId) {
    await tx.update(crmPipeline).set({ isMain: false, updatedAt: new Date() }).where(eq(crmPipeline.isMain, true));
    const [p] = await tx
      .insert(crmPipeline)
      .values({ businessId, name: "O'quv markazi", sort: -1, isMain: true })
      .returning({ id: crmPipeline.id });
    pipelineId = p!.id;
    await tx.insert(crmStage).values(
      TALIM_BOSQICHLARI.map((b, i) => ({
        businessId,
        pipelineId: pipelineId!,
        name: b.name,
        kind: b.kind,
        color: b.color,
        sort: i,
        role: b.role,
        milestone: b.milestone,
      })),
    );
  }

  const maydonlar: Record<string, string> = { ...s.maydonlar };
  const mavjud = await tx
    .select({ id: crmField.id, code: crmField.code, type: crmField.type, options: crmField.options, archivedAt: crmField.archivedAt })
    .from(crmField);
  const [{ maxSort } = { maxSort: 0 }] = await tx.select({ maxSort: sql<number>`coalesce(max(${crmField.sort}), 0)::int` }).from(crmField);
  let sort = Number(maxSort) + 1;
  for (const m of TALIM_MAYDONLARI) {
    const bor = maydonlar[m.kalit] ? mavjud.find((f) => f.id === maydonlar[m.kalit]) : mavjud.find((f) => f.code === m.code);
    if (bor) {
      const ozgarish: Partial<typeof crmField.$inferInsert> = {};
      if (bor.archivedAt) ozgarish.archivedAt = null;
      if (m.type === 'select' && (bor.type === 'select' || bor.type === 'multiselect')) {
        const eski = (bor.options as { id: string; label: string }[]) ?? [];
        const yoq = m.options.filter((l) => !eski.some((o) => o.label.trim().toLowerCase() === l.toLowerCase()));
        if (yoq.length) ozgarish.options = [...eski, ...yoq.map((label) => ({ id: randomUUID().slice(0, 8), label }))];
      }
      if (Object.keys(ozgarish).length) await tx.update(crmField).set({ ...ozgarish, updatedAt: new Date() }).where(eq(crmField.id, bor.id));
      maydonlar[m.kalit] = bor.id;
      continue;
    }
    // Kod band (boshqa turdagi maydon) bo'lsa — yangi kod bilan
    const kod = mavjud.some((f) => f.code === m.code) ? `${m.code}_oquv` : m.code;
    const [f] = await tx
      .insert(crmField)
      .values({
        businessId,
        code: kod,
        label: m.label,
        type: m.type,
        groupName: MAYDON_GURUHI,
        options: m.options.map((label) => ({ id: randomUUID().slice(0, 8), label })),
        sort: sort++,
      })
      .returning({ id: crmField.id });
    maydonlar[m.kalit] = f!.id;
  }

  const yangi: TalimSozlama = { ...s, pipelineId, maydonlar };
  await talimSozlamasiniYoz(tx, businessId, yangi);
  return yangi;
}

/** Maydon ID si (yo'q bo'lsa null) — hisobot SQL ida `d.fields->>id`. */
export function maydonId(s: TalimSozlama, kalit: MaydonKaliti): string | null {
  return s.maydonlar[kalit] ?? null;
}

// ─── Xodim rollari ───────────────────────────────────────────────────────────

export const rollarKirish = z.object({
  seatId: z.string().uuid(),
  roles: z.array(z.enum(XODIM_ROLLARI)).max(3),
});

export async function xodimRollariniSaqla(tx: Tx, k: z.infer<typeof rollarKirish>): Promise<void> {
  const r = await tx
    .update(seat)
    .set({ crmRoles: [...new Set(k.roles)], updatedAt: new Date() })
    .where(eq(seat.id, k.seatId))
    .returning({ id: seat.id });
  if (!r.length) throw new CrmXatosi('topilmadi', 'Xodim topilmadi');
}
