import { and, asc, eq, isNull, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '../../db/index.js';
import { crmBranch, crmField, crmGroup, deal, seat } from '../../db/schema/index.js';
import { CrmXatosi } from '../xato.js';
import { GURUH_HOLATLARI, KUN_GURUHLARI, kunGuruhi, slotIndeksi, slotNomi, YOPIQ_HOLATLAR } from './belgilar.js';
import { talimSozlamasi } from './sozlama.js';

/**
 * Ochilayotgan guruhlar — yaratish va tahrirlash FAQAT rahbarda
 * (marshrut `business:write` bilan himoyalangan). Ro'yxat, yozilganlar,
 * qiziqqan lidlar va samarali holat — `hisobot.ts` → `guruhlarHisoboti`;
 * dars jadvalidagi joyi (filial × kunlar × vaqt × xona) — `jadval.ts`.
 */

export const guruhKirish = z.object({
  name: z.string().trim().min(1, 'Guruh nomini kiriting').max(120),
  course: z.string().trim().max(60).nullable().optional(),
  teacherSeatId: z.string().uuid().nullable().optional(),
  /** "O'qish kunlari" maydonining variant ID si (Dush/Chor/Jum yoki Sesh/Pay/Shan). */
  days: z.string().trim().max(60).nullable().optional(),
  /** "O'qish vaqti" maydonining variant ID si (kurs va kunlar kabi — lid bilan aynan solishtiriladi). */
  time: z.string().trim().max(60).nullable().optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  /** Reja o'quvchi soni (R). */
  capacity: z.coerce.number().int().min(1).max(500),
  status: z.enum(GURUH_HOLATLARI).default('rejada'),
  responsibleSeatId: z.string().uuid().nullable().optional(),
  note: z.string().trim().max(2000).nullable().optional(),
  branchId: z.string().uuid().nullable().optional(),
  room: z.coerce.number().int().min(1).max(50).nullable().optional(),
  audience: z.string().trim().max(120).nullable().optional(),
  dars: z.string().trim().max(40).nullable().optional(),
  probniy: z.string().trim().max(40).nullable().optional(),
});

async function seatTekshir(tx: Tx, id: string | null | undefined): Promise<void> {
  if (!id) return;
  const [s] = await tx.select({ id: seat.id }).from(seat).where(eq(seat.id, id)).limit(1);
  if (!s) throw new CrmXatosi('yaroqsiz', 'Xodim topilmadi');
}

async function filialTekshir(tx: Tx, branchId: string | null | undefined, room: number | null | undefined): Promise<void> {
  if (!branchId) {
    if (room) throw new CrmXatosi('yaroqsiz', 'Xona uchun filialni tanlang');
    return;
  }
  const [b] = await tx.select({ rooms: crmBranch.rooms }).from(crmBranch).where(and(eq(crmBranch.id, branchId), isNull(crmBranch.archivedAt))).limit(1);
  if (!b) throw new CrmXatosi('yaroqsiz', 'Filial topilmadi');
  if (room && room > b.rooms) throw new CrmXatosi('yaroqsiz', `Bu filialda ${b.rooms} ta xona bor`);
}

/** Variant matni (maydon ID si va variant ID si bo'yicha). */
async function variantMatni(tx: Tx, fieldId: string | undefined, optionId: string | null | undefined): Promise<string | null> {
  if (!fieldId || !optionId) return null;
  const [f] = await tx.select({ options: crmField.options }).from(crmField).where(eq(crmField.id, fieldId)).limit(1);
  return ((f?.options as { id: string; label: string }[] | undefined) ?? []).find((o) => o.id === optionId)?.label ?? null;
}

/**
 * Dars jadvalidagi blok (filial × kun guruhi × slot × xona) bandmi. Band
 * bo'lsa — aniq xabar bilan ziddiyat: "3-xona, Dush / Chor / Jum 17:00 - 18:30
 * band — Biologiya, Aziz B.". Yopilgan, bekor qilingan va arxivlangan
 * guruhlar blokni egallamaydi.
 */
export async function blokniTekshir(
  tx: Tx,
  g: { id?: string; branchId: string | null; room: number | null; days: string | null; time: string | null; status: string },
): Promise<void> {
  if (!g.branchId || !g.room || !g.days || !g.time || (YOPIQ_HOLATLAR as readonly string[]).includes(g.status)) return;
  const s = await talimSozlamasi(tx);
  const kunlarId = s.maydonlar.kunlar;
  const vaqtId = s.maydonlar.vaqt;
  const kun = kunGuruhi(await variantMatni(tx, kunlarId, g.days));
  const slot = slotIndeksi(await variantMatni(tx, vaqtId, g.time));
  if (kun === null || slot === null) return; // jadvalga tushmaydi — band bo'lishi mumkin emas
  const boshqalar = await tx
    .select({ id: crmGroup.id, name: crmGroup.name, course: crmGroup.course, days: crmGroup.days, time: crmGroup.time, teacher: seat.displayName })
    .from(crmGroup)
    .leftJoin(seat, eq(seat.id, crmGroup.teacherSeatId))
    .where(
      and(
        eq(crmGroup.branchId, g.branchId),
        eq(crmGroup.room, g.room),
        isNull(crmGroup.archivedAt),
        sql`${crmGroup.status} not in ('yopildi', 'bekor')`,
        g.id ? ne(crmGroup.id, g.id) : undefined,
      ),
    );
  if (!boshqalar.length) return;
  const [kf, vf] = await Promise.all([
    kunlarId ? tx.select({ options: crmField.options }).from(crmField).where(eq(crmField.id, kunlarId)) : Promise.resolve([]),
    vaqtId ? tx.select({ options: crmField.options }).from(crmField).where(eq(crmField.id, vaqtId)) : Promise.resolve([]),
  ]);
  const kunV = ((kf[0]?.options as { id: string; label: string }[] | undefined) ?? []);
  const vaqtV = ((vf[0]?.options as { id: string; label: string }[] | undefined) ?? []);
  const band = boshqalar.find(
    (b) => kunGuruhi(kunV.find((o) => o.id === b.days)?.label) === kun && slotIndeksi(vaqtV.find((o) => o.id === b.time)?.label) === slot,
  );
  if (!band) return;
  const kurs = (await variantMatni(tx, s.maydonlar.kurs, band.course)) ?? band.name;
  const kunNomi = KUN_GURUHLARI.find((x) => x.kod === kun)!.nomi;
  throw new CrmXatosi('ziddiyat', `${g.room}-xona, ${kunNomi} ${slotNomi(slot)} band — ${kurs}${band.teacher ? `, ${band.teacher}` : ''}`);
}

export async function guruhYarat(tx: Tx, p: { businessId: string; userId: string; kirish: z.infer<typeof guruhKirish> }): Promise<string> {
  const k = p.kirish;
  await seatTekshir(tx, k.teacherSeatId);
  await seatTekshir(tx, k.responsibleSeatId);
  await filialTekshir(tx, k.branchId, k.room);
  await blokniTekshir(tx, { branchId: k.branchId ?? null, room: k.room ?? null, days: k.days ?? null, time: k.time ?? null, status: k.status });
  const yopiq = (YOPIQ_HOLATLAR as readonly string[]).includes(k.status);
  const [g] = await tx
    .insert(crmGroup)
    .values({
      businessId: p.businessId,
      name: k.name,
      course: k.course ?? null,
      teacherSeatId: k.teacherSeatId ?? null,
      days: k.days ?? null,
      time: k.time ?? null,
      startDate: k.startDate ?? null,
      capacity: k.capacity,
      status: k.status,
      responsibleSeatId: k.responsibleSeatId ?? null,
      note: k.note ?? null,
      branchId: k.branchId ?? null,
      room: k.room ?? null,
      audience: k.audience || null,
      dars: k.dars || null,
      probniy: k.probniy || null,
      closedAt: yopiq ? new Date() : null,
      createdBy: p.userId,
    })
    .returning({ id: crmGroup.id });
  return g!.id;
}

export async function guruhniYangila(tx: Tx, p: { id: string; kirish: Partial<z.infer<typeof guruhKirish>> & { archived?: boolean } }): Promise<void> {
  const k = p.kirish;
  const [g] = await tx.select().from(crmGroup).where(eq(crmGroup.id, p.id)).limit(1);
  if (!g) throw new CrmXatosi('topilmadi', 'Guruh topilmadi');
  await seatTekshir(tx, k.teacherSeatId);
  await seatTekshir(tx, k.responsibleSeatId);
  const yangi = {
    branchId: k.branchId !== undefined ? k.branchId : g.branchId,
    room: k.room !== undefined ? k.room : g.room,
    days: k.days !== undefined ? k.days : g.days,
    time: k.time !== undefined ? k.time : g.time,
    status: k.status ?? g.status,
  };
  await filialTekshir(tx, yangi.branchId, yangi.room);
  if (!k.archived) await blokniTekshir(tx, { id: g.id, ...yangi });

  const ozgarish: Partial<typeof crmGroup.$inferInsert> = {};
  for (const kalit of ['name', 'course', 'teacherSeatId', 'days', 'time', 'startDate', 'capacity', 'status', 'responsibleSeatId', 'note', 'branchId', 'room'] as const) {
    if (k[kalit] !== undefined) (ozgarish as Record<string, unknown>)[kalit] = k[kalit];
  }
  for (const kalit of ['audience', 'dars', 'probniy'] as const) {
    if (k[kalit] !== undefined) ozgarish[kalit] = k[kalit] || null;
  }
  if (k.status !== undefined && k.status !== g.status) {
    const yopiq = (YOPIQ_HOLATLAR as readonly string[]).includes(k.status);
    ozgarish.closedAt = yopiq ? (g.closedAt ?? new Date()) : null;
  }
  if (k.archived !== undefined) ozgarish.archivedAt = k.archived ? new Date() : null;
  await tx.update(crmGroup).set({ ...ozgarish, updatedAt: new Date() }).where(eq(crmGroup.id, g.id));
  // Ustoz almashsa — guruhdagi lidlarning asosiy ustozi ham
  if (k.teacherSeatId !== undefined && k.teacherSeatId !== g.teacherSeatId) {
    await tx
      .update(deal)
      .set({ asosiyUstozSeatId: k.teacherSeatId, updatedAt: new Date() })
      .where(and(eq(deal.groupId, g.id), isNull(deal.deletedAt)));
  }
}

/** Tanlash ro'yxatlari uchun (bitim kartochkasi) — arxivlanmaganlar. */
export async function guruhlarQisqa(tx: Tx) {
  return tx
    .select({
      id: crmGroup.id,
      name: crmGroup.name,
      course: crmGroup.course,
      days: crmGroup.days,
      time: crmGroup.time,
      startDate: crmGroup.startDate,
      status: crmGroup.status,
      teacherSeatId: crmGroup.teacherSeatId,
      branchId: crmGroup.branchId,
      room: crmGroup.room,
    })
    .from(crmGroup)
    .where(isNull(crmGroup.archivedAt));
}

// ─── Filiallar ───────────────────────────────────────────────────────────────

export const filialKirish = z.object({
  name: z.string().trim().min(1, 'Filial nomini kiriting').max(120),
  shortName: z.string().trim().min(1, 'Qisqa nomini kiriting').max(40),
  rooms: z.coerce.number().int().min(1).max(50).default(7),
  sort: z.coerce.number().int().min(0).max(1000).optional(),
});

export async function filiallar(tx: Tx) {
  return tx
    .select({ id: crmBranch.id, name: crmBranch.name, shortName: crmBranch.shortName, rooms: crmBranch.rooms, sort: crmBranch.sort })
    .from(crmBranch)
    .where(isNull(crmBranch.archivedAt))
    .orderBy(asc(crmBranch.sort), asc(crmBranch.createdAt));
}

export async function filialYarat(tx: Tx, businessId: string, k: z.infer<typeof filialKirish>): Promise<string> {
  const [r] = await tx
    .insert(crmBranch)
    .values({ businessId, name: k.name, shortName: k.shortName, rooms: k.rooms, sort: k.sort ?? 0 })
    .returning({ id: crmBranch.id });
  return r!.id;
}

export async function filialniYangila(tx: Tx, id: string, k: Partial<z.infer<typeof filialKirish>> & { archived?: boolean }): Promise<void> {
  const [b] = await tx.select({ id: crmBranch.id }).from(crmBranch).where(eq(crmBranch.id, id)).limit(1);
  if (!b) throw new CrmXatosi('topilmadi', 'Filial topilmadi');
  if (k.rooms !== undefined) {
    const [band] = (await tx.execute(
      sql`select max(room) as m from crm_group where branch_id = ${id} and archived_at is null and status not in ('yopildi', 'bekor')`,
    )) as unknown as { m: number | null }[];
    if (band?.m && band.m > k.rooms) throw new CrmXatosi('ziddiyat', `${band.m}-xonada ochiq guruh bor — xonalar sonini kamaytirib bo'lmaydi`);
  }
  await tx
    .update(crmBranch)
    .set({
      ...(k.name ? { name: k.name } : {}),
      ...(k.shortName ? { shortName: k.shortName } : {}),
      ...(k.rooms !== undefined ? { rooms: k.rooms } : {}),
      ...(k.sort !== undefined ? { sort: k.sort } : {}),
      ...(k.archived !== undefined ? { archivedAt: k.archived ? new Date() : null } : {}),
      updatedAt: new Date(),
    })
    .where(eq(crmBranch.id, id));
}
