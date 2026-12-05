import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { foydalanuvchiniBelgila, type Tx } from '../../db/index.js';
import { crmGroup, crmStage, crmTrial, deal, dealEvent, seat } from '../../db/schema/index.js';
import { CrmXatosi } from '../xato.js';
import { bitimniKochir, bitimniOl, type CrmDoira } from '../xizmat.js';
import { DARS_NATIJALARI, PROBNIY_NATIJALARI, TARTIB, type Belgi, type Rol } from './belgilar.js';
import { talimSozlamasi } from './sozlama.js';

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * O'QUV MARKAZI — bitim kartochkasidagi jarayon: mas'ullar, guruh,
 * keyingi aloqa, reklama manbasi, probniy va 1-dars yozuvlari.
 * ═══════════════════════════════════════════════════════════════════════════
 */

const uuidYoki = z.string().uuid().nullable().optional();

export const jarayonKirish = z.object({
  operatorSeatId: uuidYoki,
  sotuvchiSeatId: uuidYoki,
  probniyUstozSeatId: uuidYoki,
  asosiyUstozSeatId: uuidYoki,
  groupId: uuidYoki,
  nextContactAt: z.string().datetime({ offset: true }).nullable().optional(),
  /** Qo'lda (import qilingan yoki noto'g'ri tushgan lid uchun). */
  ad: z
    .object({
      campaignId: z.string().trim().max(60).nullable(),
      campaignName: z.string().trim().max(300).nullable(),
      adsetId: z.string().trim().max(60).nullable(),
      adsetName: z.string().trim().max(300).nullable(),
      adId: z.string().trim().max(60).nullable(),
      adName: z.string().trim().max(300).nullable(),
    })
    .partial()
    .optional(),
});

const ROL_USTUNI: Record<Rol, 'operatorSeatId' | 'sotuvchiSeatId' | 'probniyUstozSeatId' | 'asosiyUstozSeatId'> = {
  operator: 'operatorSeatId',
  sotuvchi: 'sotuvchiSeatId',
  probniy_ustoz: 'probniyUstozSeatId',
  asosiy_ustoz: 'asosiyUstozSeatId',
};

async function seatlarniTekshir(tx: Tx, idlar: (string | null | undefined)[]): Promise<void> {
  const bor = [...new Set(idlar.filter((x): x is string => Boolean(x)))];
  if (!bor.length) return;
  const r = await tx.select({ id: seat.id }).from(seat).where(inArray(seat.id, bor));
  if (r.length !== bor.length) throw new CrmXatosi('yaroqsiz', 'Xodim topilmadi');
}

/**
 * Jarayon maydonlarini yangilash. Ruxsat:
 *   • rahbar — hammasi;
 *   • bitimning hozirgi mas'uli — operatordan tashqari hammasi (sotuvchi va
 *     ustozni tanlash, guruh, keyingi aloqa). Operatorni faqat rahbar almashtiradi.
 * Joriy bosqich roli o'zgargan odamga tegishli bo'lsa, mas'ul ham unga o'tadi.
 */
export async function jarayonniYangila(
  tx: Tx,
  p: { id: string; userId: string; doira: CrmDoira; kirish: z.infer<typeof jarayonKirish> },
): Promise<void> {
  const d = await bitimniOl(tx, p.id, p.doira);
  const k = p.kirish;
  const rahbar = p.doira.yozish === 'all';
  if (!rahbar) {
    if (!p.doira.seatId || d.responsibleSeatId !== p.doira.seatId) throw new CrmXatosi('ruxsat', "Bu lidni o'zgartirishga ruxsatingiz yo'q");
    if (k.operatorSeatId !== undefined && k.operatorSeatId !== d.operatorSeatId) throw new CrmXatosi('ruxsat', 'Operatorni faqat rahbar almashtiradi');
  }
  await foydalanuvchiniBelgila(tx, p.userId);
  await seatlarniTekshir(tx, [k.operatorSeatId, k.sotuvchiSeatId, k.probniyUstozSeatId, k.asosiyUstozSeatId]);

  const ozgarish: Partial<typeof deal.$inferInsert> = {};
  const hodisalar: Record<string, unknown>[] = [];
  for (const ustun of ['operatorSeatId', 'sotuvchiSeatId', 'probniyUstozSeatId', 'asosiyUstozSeatId'] as const) {
    const v = k[ustun];
    if (v !== undefined && v !== d[ustun]) {
      ozgarish[ustun] = v;
      hodisalar.push({ field: ustun, before: d[ustun], after: v });
    }
  }
  if (k.groupId !== undefined && k.groupId !== d.groupId) {
    if (k.groupId) {
      const [g] = await tx.select({ id: crmGroup.id, teacher: crmGroup.teacherSeatId }).from(crmGroup).where(eq(crmGroup.id, k.groupId)).limit(1);
      if (!g) throw new CrmXatosi('yaroqsiz', 'Guruh topilmadi');
      // Guruh ustozi — lidning asosiy ustozi (alohida tanlanmagan bo'lsa)
      if (g.teacher && !d.asosiyUstozSeatId && ozgarish.asosiyUstozSeatId === undefined) {
        ozgarish.asosiyUstozSeatId = g.teacher;
        hodisalar.push({ field: 'asosiyUstozSeatId', before: null, after: g.teacher });
      }
    }
    ozgarish.groupId = k.groupId;
    hodisalar.push({ field: 'groupId', before: d.groupId, after: k.groupId });
  }
  if (k.nextContactAt !== undefined) {
    const yangi = k.nextContactAt ? new Date(k.nextContactAt) : null;
    if ((yangi?.getTime() ?? null) !== (d.nextContactAt?.getTime() ?? null)) {
      ozgarish.nextContactAt = yangi;
      hodisalar.push({ field: 'nextContactAt', before: d.nextContactAt?.toISOString() ?? null, after: yangi?.toISOString() ?? null });
    }
  }
  if (k.ad) {
    const xarita = {
      campaignId: 'adCampaignId',
      campaignName: 'adCampaignName',
      adsetId: 'adAdsetId',
      adsetName: 'adAdsetName',
      adId: 'adId',
      adName: 'adName',
    } as const;
    for (const [kalit, ustun] of Object.entries(xarita) as [keyof typeof xarita, (typeof xarita)[keyof typeof xarita]][]) {
      const v = k.ad[kalit];
      if (v === undefined) continue;
      const toza = v || null;
      if (toza !== d[ustun]) {
        ozgarish[ustun] = toza;
        hodisalar.push({ field: ustun, before: d[ustun], after: toza });
      }
    }
  }
  if (!hodisalar.length) return;

  // Joriy bosqich roli egasi almashsa — hozirgi mas'ul ham u bo'ladi
  const [b] = await tx.select({ role: crmStage.role }).from(crmStage).where(eq(crmStage.id, d.stageId)).limit(1);
  const rol = b?.role as Rol | null | undefined;
  if (rol) {
    const yangiEgasi = ozgarish[ROL_USTUNI[rol]];
    if (yangiEgasi) ozgarish.responsibleSeatId = yangiEgasi;
  }

  await tx
    .update(deal)
    .set({ ...ozgarish, version: sql`${deal.version} + 1`, updatedAt: new Date() })
    .where(eq(deal.id, d.id));
  await tx.insert(dealEvent).values(hodisalar.map((data) => ({ businessId: d.businessId, dealId: d.id, type: 'field', data, authorUserId: p.userId })));
}

// ─── Probniy va 1-dars ───────────────────────────────────────────────────────

export const probniyKirish = z.object({
  kind: z.enum(['probniy', 'birinchi_dars']).default('probniy'),
  scheduledAt: z.string().datetime({ offset: true }),
  teacherSeatId: z.string().uuid().nullable().optional(),
  sotuvchiSeatId: z.string().uuid().nullable().optional(),
  note: z.string().trim().max(2000).nullable().optional(),
});

export const probniyYangilash = z.object({
  scheduledAt: z.string().datetime({ offset: true }).optional(),
  teacherSeatId: z.string().uuid().nullable().optional(),
  sotuvchiSeatId: z.string().uuid().nullable().optional(),
  attended: z.boolean().nullable().optional(),
  result: z.enum([...PROBNIY_NATIJALARI, ...DARS_NATIJALARI]).nullable().optional(),
  note: z.string().trim().max(2000).nullable().optional(),
});

/** Bitimning joriy bosqich belgisi va tartibi. */
async function joriyBelgi(tx: Tx, stageId: string): Promise<{ belgi: Belgi | null; tartib: number | null; kind: string }> {
  const [b] = await tx.select({ m: crmStage.milestone, kind: crmStage.kind }).from(crmStage).where(eq(crmStage.id, stageId)).limit(1);
  const belgi = (b?.m ?? null) as Belgi | null;
  return { belgi, tartib: belgi ? TARTIB[belgi] : null, kind: b?.kind ?? 'open' };
}

/**
 * Jarayon bo'yicha avtomatik bosqich (faqat OLDINGA, ochiq bitimda):
 * probniyga yozildi → "Probniyni eslatish kerak"; probniyda 1-dars sotildi →
 * "Darsni eslatish kerak"; 1-darsda kurs sotildi → "To'lov qilishi kerak";
 * rad → "Rad qildi"; probniyga kelmadi → "Qayta aloqa".
 */
async function jarayonBosqichi(tx: Tx, p: { dealId: string; userId: string; doira: CrmDoira; maqsad: Belgi; faqatOldinga: boolean }): Promise<void> {
  const s = await talimSozlamasi(tx);
  const [d] = await tx.select({ stageId: deal.stageId, pipelineId: deal.pipelineId }).from(deal).where(eq(deal.id, p.dealId)).limit(1);
  if (!d || !s.pipelineId || d.pipelineId !== s.pipelineId) return;
  const j = await joriyBelgi(tx, d.stageId);
  if (j.kind !== 'open') return;
  const maqsadTartib = TARTIB[p.maqsad];
  if (p.faqatOldinga && j.tartib !== null && maqsadTartib !== null && j.tartib >= maqsadTartib) return;
  const [b] = await tx
    .select({ id: crmStage.id })
    .from(crmStage)
    .where(and(eq(crmStage.pipelineId, s.pipelineId), eq(crmStage.milestone, p.maqsad)))
    .orderBy(asc(crmStage.sort))
    .limit(1);
  if (!b || b.id === d.stageId) return;
  // Rahbar doirasida: ustoz bitimning mas'uli bo'lmasa ham jarayon to'xtamasin
  await bitimniKochir(tx, {
    id: p.dealId,
    userId: p.userId,
    doira: { korish: 'all', yozish: 'all', seatId: p.doira.seatId },
    kirish: { stageId: b.id },
    avtomatika: "O'quv jarayoni",
  });
}

export async function probniyYarat(
  tx: Tx,
  p: { dealId: string; userId: string; doira: CrmDoira; kirish: z.infer<typeof probniyKirish> },
): Promise<string> {
  const d = await bitimniOl(tx, p.dealId, p.doira);
  if (p.doira.yozish !== 'all' && (!p.doira.seatId || d.responsibleSeatId !== p.doira.seatId)) {
    throw new CrmXatosi('ruxsat', "Bu lidga probniy yozishga ruxsatingiz yo'q");
  }
  const k = p.kirish;
  await seatlarniTekshir(tx, [k.teacherSeatId, k.sotuvchiSeatId]);
  await foydalanuvchiniBelgila(tx, p.userId);
  const [t] = await tx
    .insert(crmTrial)
    .values({
      businessId: d.businessId,
      dealId: d.id,
      kind: k.kind,
      scheduledAt: new Date(k.scheduledAt),
      teacherSeatId: k.teacherSeatId ?? null,
      sotuvchiSeatId: k.sotuvchiSeatId ?? null,
      note: k.note ?? null,
      createdBy: p.userId,
    })
    .returning({ id: crmTrial.id });

  // Lidning mas'ullari: probniy ustoz / sotuvchi / asosiy ustoz (1-dars)
  const rol: Partial<typeof deal.$inferInsert> = {};
  if (k.kind === 'probniy') {
    if (k.teacherSeatId) rol.probniyUstozSeatId = k.teacherSeatId;
    if (k.sotuvchiSeatId) rol.sotuvchiSeatId = k.sotuvchiSeatId;
  } else if (k.teacherSeatId) rol.asosiyUstozSeatId = k.teacherSeatId;
  if (Object.keys(rol).length) await tx.update(deal).set({ ...rol, updatedAt: new Date() }).where(eq(deal.id, d.id));

  await tx.insert(dealEvent).values({
    businessId: d.businessId,
    dealId: d.id,
    type: 'trial',
    data: { trialId: t!.id, kind: k.kind, scheduledAt: k.scheduledAt, action: 'created' },
    authorUserId: p.userId,
  });
  await jarayonBosqichi(tx, {
    dealId: d.id,
    userId: p.userId,
    doira: p.doira,
    maqsad: k.kind === 'probniy' ? 'probniy_eslatish' : 'dars_eslatish',
    faqatOldinga: true,
  });
  return t!.id;
}

/**
 * Probniy/1-dars natijasini belgilash. Ruxsat: rahbar, lidning mas'uli,
 * shu darsning ustozi yoki taqdimot qilgan sotuvchisi.
 */
export async function probniyniYangila(
  tx: Tx,
  p: { id: string; userId: string; doira: CrmDoira; kirish: z.infer<typeof probniyYangilash> },
): Promise<void> {
  const [t] = await tx.select().from(crmTrial).where(eq(crmTrial.id, p.id)).limit(1);
  if (!t) throw new CrmXatosi('topilmadi', 'Probniy topilmadi');
  const [d] = await tx.select({ id: deal.id, responsible: deal.responsibleSeatId, businessId: deal.businessId }).from(deal).where(eq(deal.id, t.dealId)).limit(1);
  if (!d) throw new CrmXatosi('topilmadi', 'Lid topilmadi');
  const men = p.doira.seatId;
  const ruxsat = p.doira.yozish === 'all' || (men && (d.responsible === men || t.teacherSeatId === men || t.sotuvchiSeatId === men));
  if (!ruxsat) throw new CrmXatosi('topilmadi', 'Probniy topilmadi');
  const k = p.kirish;
  if (k.result && t.kind === 'probniy' && !(PROBNIY_NATIJALARI as readonly string[]).includes(k.result)) {
    throw new CrmXatosi('yaroqsiz', "Probniy natijasi noto'g'ri");
  }
  if (k.result && t.kind === 'birinchi_dars' && !(DARS_NATIJALARI as readonly string[]).includes(k.result)) {
    throw new CrmXatosi('yaroqsiz', "1-dars natijasi noto'g'ri");
  }
  // Ustoz o'zi faqat keldi/kelmadi, natija va izohni belgilaydi; vaqt va ustozni — lid egasi
  if (p.doira.yozish !== 'all' && d.responsible !== men && (k.scheduledAt || k.teacherSeatId !== undefined || k.sotuvchiSeatId !== undefined)) {
    throw new CrmXatosi('ruxsat', "Vaqt va ustozni lid mas'uli o'zgartiradi");
  }
  await seatlarniTekshir(tx, [k.teacherSeatId, k.sotuvchiSeatId]);
  await foydalanuvchiniBelgila(tx, p.userId);

  const ozgarish: Partial<typeof crmTrial.$inferInsert> = {};
  if (k.scheduledAt) ozgarish.scheduledAt = new Date(k.scheduledAt);
  if (k.teacherSeatId !== undefined) ozgarish.teacherSeatId = k.teacherSeatId;
  if (k.sotuvchiSeatId !== undefined) ozgarish.sotuvchiSeatId = k.sotuvchiSeatId;
  if (k.attended !== undefined) ozgarish.attended = k.attended;
  if (k.result !== undefined) ozgarish.result = k.result;
  if (k.note !== undefined) ozgarish.note = k.note;
  if (!Object.keys(ozgarish).length) return;
  // Kelmagan bo'lsa natija bo'lmaydi
  if (ozgarish.attended === false) ozgarish.result = null;
  await tx.update(crmTrial).set({ ...ozgarish, updatedAt: new Date() }).where(eq(crmTrial.id, t.id));

  if (k.teacherSeatId) {
    await tx
      .update(deal)
      .set(t.kind === 'probniy' ? { probniyUstozSeatId: k.teacherSeatId } : { asosiyUstozSeatId: k.teacherSeatId })
      .where(eq(deal.id, t.dealId));
  }
  if (k.sotuvchiSeatId && t.kind === 'probniy') await tx.update(deal).set({ sotuvchiSeatId: k.sotuvchiSeatId }).where(eq(deal.id, t.dealId));

  await tx.insert(dealEvent).values({
    businessId: d.businessId,
    dealId: d.id,
    type: 'trial',
    data: { trialId: t.id, kind: t.kind, action: 'updated', attended: ozgarish.attended, result: ozgarish.result },
    authorUserId: p.userId,
  });

  const natija = ozgarish.result ?? null;
  const asos = { dealId: t.dealId, userId: p.userId, doira: p.doira };
  if (natija === 'rad') await jarayonBosqichi(tx, { ...asos, maqsad: 'rad', faqatOldinga: false });
  else if (natija === 'dars_sotildi') await jarayonBosqichi(tx, { ...asos, maqsad: 'dars_eslatish', faqatOldinga: true });
  else if (natija === 'kurs_sotildi') await jarayonBosqichi(tx, { ...asos, maqsad: 'tolov_kutilmoqda', faqatOldinga: true });
  else if (ozgarish.attended === false && t.kind === 'probniy') await jarayonBosqichi(tx, { ...asos, maqsad: 'qayta_aloqa', faqatOldinga: false });
}

export async function probniyniOchir(tx: Tx, p: { id: string; doira: CrmDoira }): Promise<void> {
  const [t] = await tx.select({ id: crmTrial.id, dealId: crmTrial.dealId }).from(crmTrial).where(eq(crmTrial.id, p.id)).limit(1);
  if (!t) throw new CrmXatosi('topilmadi', 'Probniy topilmadi');
  const d = await bitimniOl(tx, t.dealId, p.doira);
  if (p.doira.yozish !== 'all' && d.responsibleSeatId !== p.doira.seatId) throw new CrmXatosi('ruxsat', "Probniyni o'chirishga ruxsatingiz yo'q");
  await tx.delete(crmTrial).where(eq(crmTrial.id, t.id));
}

/** Bitim kartochkasi uchun: jarayon maydonlari + probniylar. */
export async function bitimJarayoni(tx: Tx, p: { dealId: string; doira: CrmDoira }) {
  const d = await bitimniOl(tx, p.dealId, p.doira);
  const [sinovlar, guruh] = await Promise.all([
    tx.select().from(crmTrial).where(eq(crmTrial.dealId, d.id)).orderBy(asc(crmTrial.scheduledAt)),
    d.groupId
      ? tx.select({ id: crmGroup.id, name: crmGroup.name }).from(crmGroup).where(eq(crmGroup.id, d.groupId)).limit(1)
      : Promise.resolve([]),
  ]);
  return {
    operatorSeatId: d.operatorSeatId,
    sotuvchiSeatId: d.sotuvchiSeatId,
    probniyUstozSeatId: d.probniyUstozSeatId,
    asosiyUstozSeatId: d.asosiyUstozSeatId,
    groupId: d.groupId,
    groupName: guruh[0]?.name ?? null,
    nextContactAt: d.nextContactAt,
    ad: {
      campaignId: d.adCampaignId,
      campaignName: d.adCampaignName,
      adsetId: d.adAdsetId,
      adsetName: d.adAdsetName,
      adId: d.adId,
      adName: d.adName,
      formId: d.adFormId,
    },
    utm: d.utm,
    trials: sinovlar.map((t) => ({
      id: t.id,
      kind: t.kind,
      scheduledAt: t.scheduledAt,
      teacherSeatId: t.teacherSeatId,
      sotuvchiSeatId: t.sotuvchiSeatId,
      attended: t.attended,
      result: t.result,
      note: t.note,
    })),
  };
}

/**
 * Lidning shaxsiy yo'li (CJM): bosqichma-bosqich — qachon o'tdi, qancha turdi,
 * o'sha paytda kimning qo'lida edi va kim o'tkazdi; probniy/1-dars hodisalari bilan.
 */
export async function bitimYoli(tx: Tx, p: { dealId: string; doira: CrmDoira }) {
  const d = await bitimniOl(tx, p.dealId, p.doira);
  const qadamlar = (await tx.execute(sql`
    select h.id, h.changed_at, h.from_stage_id, h.to_stage_id,
      ts.name as stage_name, ts.kind as stage_kind, ts.milestone, ts.color,
      s.display_name as masul, u.display_name as kim,
      lead(h.changed_at) over (order by h.changed_at) as keyingi
    from crm_stage_history h
    left join crm_stage ts on ts.id = h.to_stage_id
    left join seat s on s.id = h.responsible_seat_id
    left join app_user u on u.id = h.changed_by
    where h.deal_id = ${d.id}
    order by h.changed_at`)) as unknown as {
    id: string;
    changed_at: string | Date;
    stage_name: string | null;
    stage_kind: string | null;
    milestone: string | null;
    color: string | null;
    masul: string | null;
    kim: string | null;
    keyingi: string | Date | null;
  }[];
  const sinovlar = (await tx.execute(sql`
    select t.kind, t.scheduled_at, t.attended, t.result, s.display_name as ustoz
    from crm_trial t left join seat s on s.id = t.teacher_seat_id
    where t.deal_id = ${d.id} order by t.scheduled_at`)) as unknown as { kind: string; scheduled_at: string | Date; attended: boolean | null; result: string | null; ustoz: string | null }[];
  const hozir = Date.now();
  return {
    qadamlar: qadamlar.map((q, i) => {
      const boshi = new Date(q.changed_at).getTime();
      const oxiri = q.keyingi ? new Date(q.keyingi).getTime() : q.stage_kind === 'open' ? hozir : null;
      return {
        sana: new Date(q.changed_at).toISOString(),
        bosqich: q.stage_name,
        tur: q.stage_kind,
        milestone: q.milestone,
        rang: q.color,
        masul: q.masul,
        kim: q.kim,
        /** Shu bosqichda turgan vaqt (soat); yakuniy bosqichda — null. */
        turdiSoat: oxiri === null ? null : Math.round(((oxiri - boshi) / 3_600_000) * 10) / 10,
        hozir: i === qadamlar.length - 1,
      };
    }),
    sinovlar: sinovlar.map((t) => ({ kind: t.kind, sana: new Date(t.scheduled_at).toISOString(), keldi: t.attended, natija: t.result, ustoz: t.ustoz })),
  };
}
