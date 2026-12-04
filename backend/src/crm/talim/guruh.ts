import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '../../db/index.js';
import { crmGroup, deal, seat } from '../../db/schema/index.js';
import { CrmXatosi } from '../xato.js';
import { GURUH_HOLATLARI } from './belgilar.js';

/**
 * Ochilayotgan guruhlar — yaratish va tahrirlash FAQAT rahbarda
 * (marshrut `business:write` bilan himoyalangan). Ro'yxat, yozilganlar,
 * qiziqqan lidlar va samarali holat — `hisobot.ts` → `guruhlarHisoboti`.
 */

export const guruhKirish = z.object({
  name: z.string().trim().min(1, 'Guruh nomini kiriting').max(120),
  course: z.string().trim().max(60).nullable().optional(),
  teacherSeatId: z.string().uuid().nullable().optional(),
  days: z.string().trim().max(60).nullable().optional(),
  /** "O'qish vaqti" maydonining variant ID si (kurs va kunlar kabi — lid bilan aynan solishtiriladi). */
  time: z.string().trim().max(60).nullable().optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  capacity: z.coerce.number().int().min(1).max(500),
  status: z.enum(GURUH_HOLATLARI).default('rejada'),
  responsibleSeatId: z.string().uuid().nullable().optional(),
  note: z.string().trim().max(2000).nullable().optional(),
});

async function seatTekshir(tx: Tx, id: string | null | undefined): Promise<void> {
  if (!id) return;
  const [s] = await tx.select({ id: seat.id }).from(seat).where(eq(seat.id, id)).limit(1);
  if (!s) throw new CrmXatosi('yaroqsiz', 'Xodim topilmadi');
}

export async function guruhYarat(tx: Tx, p: { businessId: string; userId: string; kirish: z.infer<typeof guruhKirish> }): Promise<string> {
  const k = p.kirish;
  await seatTekshir(tx, k.teacherSeatId);
  await seatTekshir(tx, k.responsibleSeatId);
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
      createdBy: p.userId,
    })
    .returning({ id: crmGroup.id });
  return g!.id;
}

export async function guruhniYangila(tx: Tx, p: { id: string; kirish: Partial<z.infer<typeof guruhKirish>> & { archived?: boolean } }): Promise<void> {
  const k = p.kirish;
  const [g] = await tx.select({ id: crmGroup.id, teacher: crmGroup.teacherSeatId }).from(crmGroup).where(eq(crmGroup.id, p.id)).limit(1);
  if (!g) throw new CrmXatosi('topilmadi', 'Guruh topilmadi');
  await seatTekshir(tx, k.teacherSeatId);
  await seatTekshir(tx, k.responsibleSeatId);
  const ozgarish: Partial<typeof crmGroup.$inferInsert> = {};
  for (const kalit of ['name', 'course', 'teacherSeatId', 'days', 'time', 'startDate', 'capacity', 'status', 'responsibleSeatId', 'note'] as const) {
    if (k[kalit] !== undefined) (ozgarish as Record<string, unknown>)[kalit] = k[kalit];
  }
  if (k.archived !== undefined) ozgarish.archivedAt = k.archived ? new Date() : null;
  await tx.update(crmGroup).set({ ...ozgarish, updatedAt: new Date() }).where(eq(crmGroup.id, g.id));
  // Ustoz almashsa — guruhdagi lidlarning asosiy ustozi ham (o'zi alohida tanlanmaganlar emas, hammasi shu guruhniki)
  if (k.teacherSeatId !== undefined && k.teacherSeatId !== g.teacher) {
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
    })
    .from(crmGroup)
    .where(isNull(crmGroup.archivedAt));
}
