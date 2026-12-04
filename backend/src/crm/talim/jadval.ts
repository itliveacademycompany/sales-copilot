import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '../../db/index.js';
import { crmField, crmGroup, crmStage, deal, contact } from '../../db/schema/index.js';
import { CrmXatosi } from '../xato.js';
import { DARS_SLOTLARI, KUN_GURUHLARI, kunGuruhi, slotIndeksi, slotNomi, YOPIQ_HOLATLAR, type KunGuruhi } from './belgilar.js';
import { bugungiSana } from './dvigatel.js';
import { filiallar } from './guruh.js';
import { talimSozlamasi } from './sozlama.js';

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * DARS JADVALI — guruhlar [filial × kunlar × vaqt × xona] bloklariga o'zi tushadi
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Jadvalni hech kim qo'lda to'ldirmaydi: guruh kartasidagi filial, kunlar,
 * vaqt va xona — uning bloki. Holat sanadan: ochilish sanasi bugundan keyin —
 * "Rejada", yetib kelgan — "Faol". Yopilgan/bekor qilingan/o'chirilgan guruh
 * blokni bo'shatadi (o'tgan oylarda tarix sifatida ko'rinadi).
 *
 * Oy tanlovi: tanlangan oyda faol bo'lgan guruhlar — ochilish sanasi oy
 * oxirigacha bo'lgan (yoki sanasiz) va oy boshigacha yopilmagan.
 * R — reja (guruh sig'imi), F — fakt (guruhga yozilib to'lov qilganlar).
 */

export const jadvalSorovi = z.object({
  filial: z.string().uuid().optional(),
  oy: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
});

export interface Blok {
  groupId: string;
  nomi: string;
  kun: KunGuruhi;
  slot: number;
  xona: number;
  holat: 'Faol' | 'Rejada';
  sana: string | null;
  kurs: string | null;
  ustoz: string | null;
  kimga: string | null;
  dars: string | null;
  probniy: string | null;
  r: number;
  f: number;
  /** Rang: reja = fakt / kam / ko'p / rejada / (F yo'q — oq). */
  rang: 'rejada' | 'teng' | 'kam' | 'kop' | 'bosh';
}

const kunQosh = (sana: string, n: number) => {
  const d = new Date(`${sana}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const kunlarFarqi = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

function blokRangi(holat: 'Faol' | 'Rejada', r: number, f: number): Blok['rang'] {
  if (holat === 'Rejada') return 'rejada';
  if (!f) return 'bosh';
  return f === r ? 'teng' : f < r ? 'kam' : 'kop';
}

export async function darsJadvali(tx: Tx, q: z.infer<typeof jadvalSorovi>, hozir = new Date()) {
  const s = await talimSozlamasi(tx);
  const [b] = (await tx.execute(sql`select coalesce(timezone, 'Asia/Tashkent') as tz from business limit 1`)) as unknown as { tz: string }[];
  const tz = b?.tz || 'Asia/Tashkent';
  const bugun = bugungiSana(tz, hozir);
  const oy = q.oy ?? bugun.slice(0, 7);
  const oyBoshi = `${oy}-01`;
  const keyingiOy = (() => {
    const d = new Date(`${oyBoshi}T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + 1);
    return d.toISOString().slice(0, 10);
  })();

  const fil = await filiallar(tx);
  if (!fil.length) return { filiallar: [], filial: null, oy, bugun, slotlar: DARS_SLOTLARI.map((_, i) => slotNomi(i)), kunGuruhlari: KUN_GURUHLARI, bloklar: [], rejada: [], joylashmagan: [], jami: null };
  const filial = q.filial ? fil.find((x) => x.id === q.filial) : fil[0];
  if (!filial) throw new CrmXatosi('topilmadi', 'Filial topilmadi');

  // Variant matnlari (kurs, kunlar, vaqt)
  const fieldIdlar = [s.maydonlar.kurs, s.maydonlar.kunlar, s.maydonlar.vaqt].filter((x): x is string => Boolean(x));
  const maydonlar = fieldIdlar.length
    ? await tx.select({ id: crmField.id, options: crmField.options }).from(crmField).where(inArray(crmField.id, fieldIdlar))
    : [];
  const variant = (fieldId: string | undefined, id: string | null) =>
    !fieldId || !id ? null : (((maydonlar.find((m) => m.id === fieldId)?.options as { id: string; label: string }[]) ?? []).find((o) => o.id === id)?.label ?? null);

  const guruhlar = await tx.execute(sql`
    select g.id, g.name, g.course, g.days, g.time, g.room, g.start_date::text as start_date, g.capacity, g.status,
      g.audience, g.dars, g.probniy, g.closed_at, s.display_name as ustoz,
      (select count(*)::int from deal d join crm_stage st on st.id = d.stage_id
        where d.group_id = g.id and d.deleted_at is null and st.kind = 'won') as fakt
    from crm_group g
    left join seat s on s.id = g.teacher_seat_id
    where g.branch_id = ${filial.id} and g.archived_at is null
    order by g.start_date nulls first, g.created_at`) as unknown as {
    id: string;
    name: string;
    course: string | null;
    days: string | null;
    time: string | null;
    room: number | null;
    start_date: string | null;
    capacity: number;
    status: string;
    audience: string | null;
    dars: string | null;
    probniy: string | null;
    closed_at: string | Date | null;
    ustoz: string | null;
    fakt: number;
  }[];

  const bloklar: Blok[] = [];
  const joylashmagan: { groupId: string; nomi: string; sabab: string }[] = [];
  const rejada: { groupId: string; sana: string; qoldi: number; kun: string; vaqt: string; xona: number | null; kurs: string | null; kimga: string | null; ustoz: string | null }[] = [];
  const band = new Set<string>();

  for (const g of guruhlar) {
    const yopiq = (YOPIQ_HOLATLAR as readonly string[]).includes(g.status);
    const yopilgan = g.closed_at ? new Date(g.closed_at).toISOString().slice(0, 10) : null;
    const holat: 'Faol' | 'Rejada' = g.start_date && g.start_date > bugun ? 'Rejada' : 'Faol';
    const kun = kunGuruhi(variant(s.maydonlar.kunlar, g.days));
    const slot = slotIndeksi(variant(s.maydonlar.vaqt, g.time));
    const kurs = variant(s.maydonlar.kurs, g.course) ?? g.course;

    // "Rejadagi guruhlar" paneli — oydan qat'i nazar, ochiq va sanasi kelmaganlar
    if (!yopiq && holat === 'Rejada' && g.start_date) {
      rejada.push({
        groupId: g.id,
        sana: g.start_date,
        qoldi: kunlarFarqi(bugun, g.start_date),
        kun: kun ? KUN_GURUHLARI.find((x) => x.kod === kun)!.nomi : (variant(s.maydonlar.kunlar, g.days) ?? '—'),
        vaqt: slot !== null ? slotNomi(slot) : (variant(s.maydonlar.vaqt, g.time) ?? '—'),
        xona: g.room,
        kurs,
        kimga: g.audience,
        ustoz: g.ustoz,
      });
    }

    // Tanlangan oyda faolmi: sanasi oy oxirigacha va oy boshigacha yopilmagan
    const oydaBor = (!g.start_date || g.start_date < keyingiOy) && (!yopilgan || yopilgan >= oyBoshi) && !(yopiq && !yopilgan);
    if (!oydaBor) continue;
    // Joriy oy va keyingilarida yopilgan guruh blokni egallamaydi
    if (yopiq && oy >= bugun.slice(0, 7)) continue;
    if (kun === null || slot === null || !g.room) {
      joylashmagan.push({
        groupId: g.id,
        nomi: g.name,
        sabab: !g.room ? 'Xona tanlanmagan' : kun === null ? 'Kunlar tanlanmagan (Dush/Chor/Jum yoki Sesh/Pay/Shan)' : 'Vaqt jadval slotiga mos emas',
      });
      continue;
    }
    if (g.room > filial.rooms) {
      joylashmagan.push({ groupId: g.id, nomi: g.name, sabab: `Filialda ${filial.rooms} ta xona bor` });
      continue;
    }
    const kalit = `${kun}|${slot}|${g.room}`;
    if (band.has(kalit)) {
      joylashmagan.push({ groupId: g.id, nomi: g.name, sabab: 'Blok boshqa guruh bilan band' });
      continue;
    }
    band.add(kalit);
    const r = Number(g.capacity) || 0;
    const f = Number(g.fakt) || 0;
    bloklar.push({
      groupId: g.id,
      nomi: g.name,
      kun,
      slot,
      xona: g.room,
      holat,
      sana: g.start_date,
      kurs,
      ustoz: g.ustoz,
      kimga: g.audience,
      dars: g.dars,
      probniy: g.probniy,
      r,
      f,
      rang: blokRangi(holat, r, f),
    });
  }
  rejada.sort((a, b) => a.sana.localeCompare(b.sana));

  // Yig'indilar: kun guruhi × xona, xona bo'yicha jami va umumiy (F/R %)
  const xonalar = Array.from({ length: filial.rooms }, (_, i) => i + 1);
  const yigindi = (kun?: KunGuruhi, xona?: number) =>
    bloklar
      .filter((x) => (!kun || x.kun === kun) && (!xona || x.xona === xona))
      .reduce((a, x) => ({ r: a.r + x.r, f: a.f + x.f }), { r: 0, f: 0 });
  const foiz = (v: { r: number; f: number }) => (v.r ? Math.round((v.f / v.r) * 1000) / 10 : null);
  const jami = {
    kunlar: Object.fromEntries(KUN_GURUHLARI.map((k) => [k.kod, Object.fromEntries(xonalar.map((x) => [x, yigindi(k.kod, x)]))])) as Record<KunGuruhi, Record<number, { r: number; f: number }>>,
    xonalar: Object.fromEntries(xonalar.map((x) => [x, { ...yigindi(undefined, x), foiz: foiz(yigindi(undefined, x)) }])) as Record<number, { r: number; f: number; foiz: number | null }>,
    umumiy: { ...yigindi(), foiz: foiz(yigindi()) },
  };

  return {
    filiallar: fil,
    filial,
    oy,
    bugun,
    slotlar: DARS_SLOTLARI.map((_, i) => slotNomi(i)),
    kunGuruhlari: KUN_GURUHLARI,
    bloklar,
    rejada,
    joylashmagan,
    jami,
    /** Guruh oynasi uchun: oldindan tanlash (bo'sh blok bosilganda). */
    maydonlar: { kunlar: s.maydonlar.kunlar ?? null, vaqt: s.maydonlar.vaqt ?? null, kurs: s.maydonlar.kurs ?? null },
  };
}

/** Guruh kartasi: ma'lumotlari, jadvaldagi joyi va o'quvchilari (lidlar). */
export async function guruhKartasi(tx: Tx, id: string) {
  const [g] = await tx.select().from(crmGroup).where(eq(crmGroup.id, id)).limit(1);
  if (!g) throw new CrmXatosi('topilmadi', 'Guruh topilmadi');
  const lidlar = await tx
    .select({
      id: deal.id,
      name: deal.name,
      stageId: deal.stageId,
      stageKind: crmStage.kind,
      stageName: crmStage.name,
      amount: deal.amount,
      contactName: contact.name,
      contactPhone: contact.phone,
      createdAt: deal.createdAt,
    })
    .from(deal)
    .innerJoin(crmStage, eq(crmStage.id, deal.stageId))
    .leftJoin(contact, eq(contact.id, deal.contactId))
    .where(and(eq(deal.groupId, id), isNull(deal.deletedAt)))
    .orderBy(asc(deal.name));
  return {
    guruh: { ...g, startDate: g.startDate },
    lidlar: lidlar.map((l) => ({ ...l, amount: l.amount === null ? null : Number(l.amount) })),
    fakt: lidlar.filter((l) => l.stageKind === 'won').length,
  };
}
