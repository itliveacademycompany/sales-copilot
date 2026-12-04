import { and, asc, eq, or } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '../../db/index.js';
import { crmSavedReport } from '../../db/schema/index.js';
import { CrmXatosi } from '../xato.js';
import { filtrSxemasi } from './dvigatel.js';
import { pivotSxemasi } from './hisobot.js';

/**
 * Saqlangan pivot hisobotlar: nom + (pivot sozlamasi + filtrlar). O'zinikini
 * har kim ko'radi; rahbar "jamoaga" belgilasa — hamma ko'radi (o'zgartirmaydi).
 */
export const saqlanganKirish = z.object({
  name: z.string().trim().min(1, 'Hisobot nomini kiriting').max(120),
  config: z.object({ pivot: pivotSxemasi, filtr: filtrSxemasi.partial().optional() }),
  shared: z.boolean().optional(),
});

export async function saqlanganlar(tx: Tx, userId: string) {
  return tx
    .select({ id: crmSavedReport.id, name: crmSavedReport.name, config: crmSavedReport.config, shared: crmSavedReport.shared, mine: eq(crmSavedReport.userId, userId) })
    .from(crmSavedReport)
    .where(or(eq(crmSavedReport.userId, userId), eq(crmSavedReport.shared, true)))
    .orderBy(asc(crmSavedReport.name));
}

export async function saqlanganYarat(tx: Tx, p: { businessId: string; userId: string; rahbar: boolean; kirish: z.infer<typeof saqlanganKirish> }): Promise<string> {
  const [r] = await tx
    .insert(crmSavedReport)
    .values({ businessId: p.businessId, userId: p.userId, name: p.kirish.name, config: p.kirish.config, shared: p.rahbar && Boolean(p.kirish.shared) })
    .returning({ id: crmSavedReport.id });
  return r!.id;
}

export async function saqlanganniYangila(tx: Tx, p: { id: string; userId: string; rahbar: boolean; kirish: Partial<z.infer<typeof saqlanganKirish>> }): Promise<void> {
  const r = await tx
    .update(crmSavedReport)
    .set({
      ...(p.kirish.name ? { name: p.kirish.name } : {}),
      ...(p.kirish.config ? { config: p.kirish.config } : {}),
      ...(p.kirish.shared !== undefined ? { shared: p.rahbar && p.kirish.shared } : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(crmSavedReport.id, p.id), eq(crmSavedReport.userId, p.userId)))
    .returning({ id: crmSavedReport.id });
  if (!r.length) throw new CrmXatosi('topilmadi', 'Hisobot topilmadi');
}

export async function saqlanganniOchir(tx: Tx, p: { id: string; userId: string }): Promise<void> {
  const r = await tx
    .delete(crmSavedReport)
    .where(and(eq(crmSavedReport.id, p.id), eq(crmSavedReport.userId, p.userId)))
    .returning({ id: crmSavedReport.id });
  if (!r.length) throw new CrmXatosi('topilmadi', 'Hisobot topilmadi');
}
