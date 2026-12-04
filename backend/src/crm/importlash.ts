import { z } from 'zod';
import type { Tx } from '../db/index.js';
import { and, eq, isNull } from 'drizzle-orm';
import { crmStageHistory, deal, dealEvent, seat } from '../db/schema/index.js';
import { CrmXatosi } from './xato.js';
import { bitimYarat, maydonlarniTekshir, tuzilma, type CrmDoira, type MaydonTavsifi } from './xizmat.js';

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * ICHKI CRM — CSV import va eksport (LEAD-11)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Import: brauzer faylni o'qiydi va ustunlarni maqsadga moslaydi (preview +
 * mapping), server har qatorni alohida tekshiradi va yaratadi — bitta xato
 * qator butun importni to'xtatmaydi; natija qatorma-qator qaytadi.
 * Kontakt telefon bo'yicha qayta ishlatiladi (dubl yaratilmaydi).
 */

/**
 * O'quv markazi ustunlari (ixtiyoriy) — eski lidlarni hisobotga to'g'ri
 * tushirish uchun: `createdAt` (lid kelgan sana), `stageAt` (joriy holatga
 * o'tgan sana), `operator`, `sotuvchi`, `probniyUstoz`, `asosiyUstoz`
 * (xodim ismi), `nextContactAt`, `campaign`, `adset`, `ad`, `utm_*`.
 */
export const importSxemasi = z.object({
  pipelineId: z.string().uuid(),
  rows: z.array(z.record(z.string().max(60), z.string().max(5000))).min(1).max(2000),
});

const BOSH = (s: string | undefined) => (s ?? '').trim();

/** Maydon qiymatini matndan turiga moslash (select — label bo'yicha). */
function qiymatniMosla(m: MaydonTavsifi, s: string): unknown {
  if (!s) return null;
  switch (m.type) {
    case 'number':
    case 'money':
      return Number(s.replace(/\s/g, '').replace(',', '.'));
    case 'checkbox':
      return /^(1|ha|yes|true|да|x|\+)$/i.test(s);
    case 'select':
      return m.options.find((o) => o.label.toLowerCase() === s.toLowerCase())?.id ?? s;
    case 'multiselect':
      return s
        .split(/[;,]/)
        .map((x) => x.trim())
        .filter(Boolean)
        .map((x) => m.options.find((o) => o.label.toLowerCase() === x.toLowerCase())?.id ?? x);
    case 'date': {
      const r = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
      return r ? `${r[3]}-${r[2]!.padStart(2, '0')}-${r[1]!.padStart(2, '0')}` : s;
    }
    case 'datetime': {
      const d = new Date(s);
      return Number.isNaN(d.getTime()) ? s : d.toISOString();
    }
    default:
      return s;
  }
}

export async function bitimlarniImportla(
  tx: Tx,
  p: { businessId: string; userId: string; doira: CrmDoira; kirish: z.infer<typeof importSxemasi> },
): Promise<{ row: number; ok: boolean; dealId?: string; xato?: string }[]> {
  const t = await tuzilma(tx);
  const voronka = t.pipelines.find((v) => v.id === p.kirish.pipelineId);
  if (!voronka) throw new CrmXatosi('yaroqsiz', 'Voronka topilmadi');
  const birinchi = voronka.stages.find((s) => s.kind === 'open') ?? voronka.stages[0]!;
  const seatlar = await tx.select({ id: seat.id, name: seat.displayName }).from(seat);
  const natija: { row: number; ok: boolean; dealId?: string; xato?: string }[] = [];

  for (const [i, r] of p.kirish.rows.entries()) {
    try {
      const bosqichNomi = BOSH(r.stage).toLowerCase();
      const bosqich = bosqichNomi ? voronka.stages.find((s) => s.name.toLowerCase() === bosqichNomi) : birinchi;
      if (!bosqich) throw new CrmXatosi('yaroqsiz', `Bosqich topilmadi: ${r.stage}`);
      const masulNomi = BOSH(r.responsible).toLowerCase();
      const masul = masulNomi ? seatlar.find((s) => s.name.toLowerCase() === masulNomi) : null;
      if (masulNomi && !masul) throw new CrmXatosi('yaroqsiz', `Mas'ul topilmadi: ${r.responsible}`);
      const fields: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(r)) {
        if (!k.startsWith('field:') || !BOSH(v)) continue;
        const m = t.fields.find((f) => f.id === k.slice(6));
        if (m) fields[m.id] = qiymatniMosla(m, BOSH(v));
      }
      maydonlarniTekshir(fields, t.fields);
      const summa = BOSH(r.amount) ? Number(BOSH(r.amount).replace(/\s/g, '').replace(',', '.')) : null;
      if (summa !== null && !Number.isFinite(summa)) throw new CrmXatosi('yaroqsiz', `Summa noto'g'ri: ${r.amount}`);
      const nom = BOSH(r.name) || BOSH(r.contactName) || BOSH(r.phone);
      if (!nom) throw new CrmXatosi('yaroqsiz', 'Bitim nomi, ism yoki telefon kerak');
      // Har qator alohida savepoint — xato qator boshqalarini buzmaydi
      const dealId = await tx.transaction(async (ichki) => {
        const id = await bitimYarat(ichki, {
          businessId: p.businessId,
          userId: p.userId,
          doira: p.doira,
          kirish: {
            name: nom.slice(0, 250),
            pipelineId: voronka.id,
            stageId: bosqich.id,
            amount: summa,
            responsibleSeatId: masul?.id ?? null,
            contact: BOSH(r.contactName) || BOSH(r.phone) || BOSH(r.email) ? { name: BOSH(r.contactName) || null, phone: BOSH(r.phone) || null, email: BOSH(r.email) || null } : undefined,
            fields,
            source: BOSH(r.source) || 'Import',
            tags: BOSH(r.tags) ? BOSH(r.tags).split(/[;,]/) : undefined,
          },
        });
        // Bitta savepoint: o'quv markazi ustunida xato bo'lsa, bitim ham saqlanmaydi
        await talimUstunlari(ichki, { dealId: id, r, seatlar, birinchiStageId: birinchi.id, stageId: bosqich.id });
        return id;
      });
      natija.push({ row: i + 1, ok: true, dealId });
    } catch (e) {
      natija.push({ row: i + 1, ok: false, xato: e instanceof CrmXatosi ? e.message : 'Saqlab bo‘lmadi' });
    }
  }
  return natija;
}

/** "12.10.2026", "12.10.2026 14:30", "2026-10-12", "2026-10-12T14:30" → Date (Toshkent vaqti). */
export function sananiOqi(s: string): Date | null {
  const t = s.trim();
  if (!t) return null;
  let m = t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?:[ T](\d{1,2}):(\d{2}))?$/);
  if (m) {
    const iso = `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}T${(m[4] ?? '00').padStart(2, '0')}:${m[5] ?? '00'}:00+05:00`;
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (m) {
    const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${(m[4] ?? '00').padStart(2, '0')}:${m[5] ?? '00'}:00+05:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  // Excel seriya raqami (1900 tizimi)
  if (/^\d{5}(\.\d+)?$/.test(t)) {
    const d = new Date(Math.round((Number(t) - 25569) * 86_400_000) - 5 * 3_600_000);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/**
 * Import qatorining o'quv markazi ustunlari: haqiqiy yaratilgan sana (tarix
 * ham shu sanadan boshlanadi), holat sanasi, jarayon mas'ullari, keyingi
 * aloqa va reklama manbasi. Noto'g'ri qiymat — aniq xato (qator saqlanmaydi).
 */
async function talimUstunlari(
  tx: Tx,
  p: { dealId: string; r: Record<string, string>; seatlar: { id: string; name: string }[]; birinchiStageId: string; stageId: string },
): Promise<void> {
  const r = p.r;
  const xodim = (kalit: string, nomi: string): string | null | undefined => {
    const v = BOSH(r[kalit]).toLowerCase();
    if (!v) return undefined;
    const s = p.seatlar.find((x) => x.name.toLowerCase() === v);
    if (!s) throw new CrmXatosi('yaroqsiz', `${nomi} topilmadi: ${r[kalit]}`);
    return s.id;
  };
  const sanasi = (kalit: string, nomi: string): Date | undefined => {
    const v = BOSH(r[kalit]);
    if (!v) return undefined;
    const d = sananiOqi(v);
    if (!d) throw new CrmXatosi('yaroqsiz', `${nomi} noto'g'ri: ${v}`);
    return d;
  };
  const yaratilgan = sanasi('createdAt', 'Yaratilgan sana');
  const holatSanasi = sanasi('stageAt', 'Holat sanasi');
  const keyingi = sanasi('nextContactAt', 'Keyingi aloqa sanasi');
  const ozgarish: Partial<typeof deal.$inferInsert> = {};
  const op = xodim('operator', 'Operator');
  const sot = xodim('sotuvchi', 'Sotuvchi');
  const pu = xodim('probniyUstoz', 'Probniy ustoz');
  const au = xodim('asosiyUstoz', 'Asosiy ustoz');
  if (op) ozgarish.operatorSeatId = op;
  if (sot) ozgarish.sotuvchiSeatId = sot;
  if (pu) ozgarish.probniyUstozSeatId = pu;
  if (au) ozgarish.asosiyUstozSeatId = au;
  if (keyingi) ozgarish.nextContactAt = keyingi;
  if (BOSH(r.campaign)) ozgarish.adCampaignName = BOSH(r.campaign).slice(0, 300);
  if (BOSH(r.adset)) ozgarish.adAdsetName = BOSH(r.adset).slice(0, 300);
  if (BOSH(r.ad)) ozgarish.adName = BOSH(r.ad).slice(0, 300);
  const utm: Record<string, string> = {};
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) if (BOSH(r[k])) utm[k] = BOSH(r[k]).slice(0, 300);
  if (Object.keys(utm).length) ozgarish.utm = utm;
  if (yaratilgan) {
    if (yaratilgan.getTime() > Date.now() + 86_400_000) throw new CrmXatosi('yaroqsiz', 'Yaratilgan sana kelajakda');
    ozgarish.createdAt = yaratilgan;
    ozgarish.stageEnteredAt = holatSanasi ?? yaratilgan;
  }
  if (!Object.keys(ozgarish).length && !holatSanasi) return;
  if (Object.keys(ozgarish).length) await tx.update(deal).set(ozgarish).where(eq(deal.id, p.dealId));

  // Bosqich tarixi: lid birinchi bosqichda yaratilgan sanadan, joriy holatga — holat sanasidan
  const boshi = yaratilgan ?? null;
  if (boshi || holatSanasi) {
    const ikkiQadam = Boolean(holatSanasi) && p.stageId !== p.birinchiStageId;
    await tx
      .update(crmStageHistory)
      .set({
        ...(boshi ? { changedAt: boshi } : {}),
        ...(ikkiQadam ? { toStageId: p.birinchiStageId } : {}),
      })
      .where(and(eq(crmStageHistory.dealId, p.dealId), isNull(crmStageHistory.fromStageId)));
    if (ikkiQadam) {
      const [d] = await tx.select({ businessId: deal.businessId, pipelineId: deal.pipelineId, masul: deal.responsibleSeatId }).from(deal).where(eq(deal.id, p.dealId));
      await tx.insert(crmStageHistory).values({
        businessId: d!.businessId,
        dealId: p.dealId,
        pipelineId: d!.pipelineId,
        fromStageId: p.birinchiStageId,
        toStageId: p.stageId,
        responsibleSeatId: d!.masul,
        changedAt: holatSanasi!,
      });
    }
    if (boshi) await tx.update(dealEvent).set({ createdAt: boshi }).where(and(eq(dealEvent.dealId, p.dealId), eq(dealEvent.type, 'created')));
  }
}

/** CSV katak: formula injection'dan himoya (=, +, -, @ bilan boshlansa — apostrof). */
export function csvKatak(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function csvYasa(sarlavha: string[], qatorlar: unknown[][]): string {
  // BOM — Excel kirill/o'zbek harflarini to'g'ri ochadi
  return '﻿' + [sarlavha, ...qatorlar].map((q) => q.map(csvKatak).join(',')).join('\r\n');
}
