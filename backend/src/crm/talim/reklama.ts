import { randomUUID } from 'node:crypto';
import { and, asc, eq, gte, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { withoutTenantIsolation, withTenant, type Tx } from '../../db/index.js';
import { crmAdSpend } from '../../db/schema/index.js';
import { decryptSecret, encryptSecret, maskSecret } from '../../crypto/secrets.js';
import { grafBase } from '../metaLeadAds/graph.js';
import { grafVersiyasi } from '../metaLeadAds/sozlama.js';
import { CrmXatosi } from '../xato.js';
import { talimSozlamasi, talimSozlamasiniYoz } from './sozlama.js';

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * REKLAMA SARFI — CPL va CAC uchun
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Ikki yo'l:
 *   1. Meta Marketing API (avtomatik, kunlik): `act_<id>/insights` —
 *      level=ad, time_increment=1. Token (`ads_read` ruxsatli — odatda
 *      Business Settings → System users) shifrlangan holda saqlanadi va
 *      hech qachon javobda qaytmaydi (faqat niqob).
 *   2. Qo'lda: kun × kampaniya/adset/ad × summa.
 *
 * Takrorlanmaslik: (biznes, kun, level_key). Meta qatori qayta olinganda
 * yangilanadi; qo'lda kiritilgan qatorga tegilmaydi.
 */

export const sarfKirish = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  campaignName: z.string().trim().min(1, 'Kampaniya nomini kiriting').max(300),
  adsetName: z.string().trim().max(300).nullable().optional(),
  adName: z.string().trim().max(300).nullable().optional(),
  spend: z.coerce.number().min(0).max(100_000_000),
});

export async function sarflar(tx: Tx, p: { dan: string; gacha: string }) {
  const r = await tx
    .select()
    .from(crmAdSpend)
    .where(and(gte(crmAdSpend.day, p.dan), lt(crmAdSpend.day, p.gacha)))
    .orderBy(asc(crmAdSpend.day), asc(crmAdSpend.campaignName));
  return r.map((x) => ({ ...x, spend: Number(x.spend) }));
}

export async function sarfQosh(tx: Tx, p: { businessId: string; userId: string; kirish: z.infer<typeof sarfKirish> }): Promise<string> {
  const k = p.kirish;
  const s = await talimSozlamasi(tx);
  const [r] = await tx
    .insert(crmAdSpend)
    .values({
      businessId: p.businessId,
      day: k.day,
      levelKey: `qolda:${randomUUID()}`,
      campaignName: k.campaignName,
      adsetName: k.adsetName ?? null,
      adName: k.adName ?? null,
      spend: k.spend.toFixed(2),
      currency: s.valyuta,
      source: 'qolda',
      createdBy: p.userId,
    })
    .returning({ id: crmAdSpend.id });
  return r!.id;
}

export async function sarfniYangila(tx: Tx, p: { id: string; kirish: Partial<z.infer<typeof sarfKirish>> }): Promise<void> {
  const [x] = await tx.select({ source: crmAdSpend.source }).from(crmAdSpend).where(eq(crmAdSpend.id, p.id)).limit(1);
  if (!x) throw new CrmXatosi('topilmadi', 'Yozuv topilmadi');
  if (x.source !== 'qolda') throw new CrmXatosi('ziddiyat', "Meta'dan olingan sarf qo'lda o'zgartirilmaydi — u keyingi sinxronda qayta yoziladi");
  const k = p.kirish;
  await tx
    .update(crmAdSpend)
    .set({
      ...(k.day ? { day: k.day } : {}),
      ...(k.campaignName ? { campaignName: k.campaignName } : {}),
      ...(k.adsetName !== undefined ? { adsetName: k.adsetName } : {}),
      ...(k.adName !== undefined ? { adName: k.adName } : {}),
      ...(k.spend !== undefined ? { spend: k.spend.toFixed(2) } : {}),
      updatedAt: new Date(),
    })
    .where(eq(crmAdSpend.id, p.id));
}

export async function sarfniOchir(tx: Tx, id: string): Promise<void> {
  const [x] = await tx.select({ source: crmAdSpend.source }).from(crmAdSpend).where(eq(crmAdSpend.id, id)).limit(1);
  if (!x) throw new CrmXatosi('topilmadi', 'Yozuv topilmadi');
  if (x.source !== 'qolda') throw new CrmXatosi('ziddiyat', "Meta'dan olingan sarf o'chirilmaydi");
  await tx.delete(crmAdSpend).where(eq(crmAdSpend.id, id));
}

// ─── Meta token ──────────────────────────────────────────────────────────────

/** Token `crm_setting.data.talimMeta` da: shifrlangan (base64) + niqob. Javobda faqat niqob. */
async function metaTokenOl(tx: Tx): Promise<{ token: string | null; niqob: string | null }> {
  const [r] = (await tx.execute(sql`select data->'talimMeta' as m from crm_setting limit 1`)) as unknown as { m: { shifr?: string; niqob?: string } | null }[];
  const m = r?.m;
  if (!m?.shifr) return { token: null, niqob: null };
  try {
    return { token: decryptSecret(Buffer.from(m.shifr, 'base64')), niqob: m.niqob ?? null };
  } catch {
    return { token: null, niqob: m.niqob ?? null };
  }
}

export async function metaTokenNiqobi(tx: Tx): Promise<string | null> {
  return (await metaTokenOl(tx)).niqob;
}

export async function metaTokenniSaqla(tx: Tx, businessId: string, token: string | null): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`crm-sozlama:${businessId}`}))`);
  const qiymat = token ? { shifr: encryptSecret(token).toString('base64'), niqob: maskSecret(token) } : null;
  await tx.execute(sql`
    insert into crm_setting (business_id, data) values (${businessId}, jsonb_build_object('talimMeta', ${JSON.stringify(qiymat)}::jsonb))
    on conflict (business_id) do update set data = jsonb_set(coalesce(crm_setting.data, '{}'::jsonb), '{talimMeta}', ${JSON.stringify(qiymat)}::jsonb, true), updated_at = now()`);
}

// ─── Meta Marketing API sinxroni ─────────────────────────────────────────────

interface InsightQator {
  date_start: string;
  campaign_id?: string;
  campaign_name?: string;
  adset_id?: string;
  adset_name?: string;
  ad_id?: string;
  ad_name?: string;
  spend?: string;
  account_currency?: string;
}

function tozala(m: string): string {
  return m.replace(/EAA[A-Za-z0-9]{10,}/g, '[token]').replace(/access_token=[^&\s]+/g, 'access_token=[…]').slice(0, 300);
}

/**
 * Bitta biznes: oxirgi `kun` kunning sarfini Meta'dan olib, yozadi.
 * Xato bo'lsa — sozlamaga yoziladi (interfeysda ko'rinadi), otilmaydi.
 */
export async function metaSarfiniSinxronla(businessId: string, kun = 3): Promise<{ qatorlar: number; xato: string | null }> {
  const { s, token } = await withTenant(businessId, async (tx) => ({ s: await talimSozlamasi(tx), token: (await metaTokenOl(tx)).token }));
  if (!s.meta.adAccountId || !token) return { qatorlar: 0, xato: "Reklama hisobi ID si yoki token kiritilmagan" };
  const akt = s.meta.adAccountId.startsWith('act_') ? s.meta.adAccountId : `act_${s.meta.adAccountId}`;
  const bugun = new Date();
  const dan = new Date(bugun.getTime() - (kun - 1) * 86_400_000).toISOString().slice(0, 10);
  const gacha = bugun.toISOString().slice(0, 10);
  const params = new URLSearchParams({
    level: 'ad',
    time_increment: '1',
    time_range: JSON.stringify({ since: dan, until: gacha }),
    fields: 'campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,spend,account_currency',
    limit: '500',
    access_token: token,
  });
  let url: string | null = `${grafBase()}/${grafVersiyasi()}/${akt}/insights?${params.toString()}`;
  const qatorlar: InsightQator[] = [];
  let xato: string | null = null;
  for (let sahifa = 0; url && sahifa < 40; sahifa++) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 20_000);
      const res = await fetch(url, { signal: ctrl.signal }).finally(() => clearTimeout(t));
      const j = (await res.json().catch(() => ({}))) as { data?: InsightQator[]; paging?: { next?: string }; error?: { message?: string; code?: number } };
      if (!res.ok || j.error) {
        const kod = j.error?.code;
        xato =
          kod === 190
            ? "Token yaroqsiz yoki muddati o'tgan — yangisini kiriting"
            : kod === 10 || kod === 200 || kod === 294
              ? "Tokenda ads_read ruxsati yo'q yoki reklama hisobiga kirish berilmagan"
              : tozala(j.error?.message ?? `HTTP ${res.status}`);
        break;
      }
      qatorlar.push(...(j.data ?? []));
      url = j.paging?.next ?? null;
    } catch (e) {
      xato = e instanceof Error && e.name === 'AbortError' ? 'Meta javob bermadi (vaqt tugadi)' : tozala(e instanceof Error ? e.message : String(e));
      break;
    }
  }

  await withTenant(businessId, async (tx) => {
    if (!xato) {
      for (const q of qatorlar) {
        const kalit = q.ad_id ?? q.adset_id ?? q.campaign_id;
        if (!kalit || !q.date_start) continue;
        await tx
          .insert(crmAdSpend)
          .values({
            businessId,
            day: q.date_start,
            levelKey: kalit,
            campaignId: q.campaign_id ?? null,
            campaignName: q.campaign_name ?? null,
            adsetId: q.adset_id ?? null,
            adsetName: q.adset_name ?? null,
            adId: q.ad_id ?? null,
            adName: q.ad_name ?? null,
            spend: Number(q.spend ?? 0).toFixed(2),
            currency: q.account_currency ?? s.valyuta,
            source: 'meta',
          })
          .onConflictDoUpdate({
            target: [crmAdSpend.businessId, crmAdSpend.day, crmAdSpend.levelKey],
            set: {
              campaignId: q.campaign_id ?? null,
              campaignName: q.campaign_name ?? null,
              adsetId: q.adset_id ?? null,
              adsetName: q.adset_name ?? null,
              adId: q.ad_id ?? null,
              adName: q.ad_name ?? null,
              spend: Number(q.spend ?? 0).toFixed(2),
              currency: q.account_currency ?? s.valyuta,
              updatedAt: new Date(),
            },
          });
      }
    }
    const yangi = await talimSozlamasi(tx);
    yangi.meta = { ...yangi.meta, oxirgiSinxron: new Date().toISOString(), xato };
    if (!xato && qatorlar[0]?.account_currency) yangi.valyuta = qatorlar[0].account_currency;
    await talimSozlamasiniYoz(tx, businessId, yangi);
  });
  return { qatorlar: xato ? 0 : qatorlar.length, xato };
}

/**
 * Fon ishi: reklama hisobi ulangan bizneslar — har 6 soatda oxirgi 3 kun
 * (Meta kechagi sarfni keyinroq aniqlashtiradi). Bitta biznes xatosi
 * boshqalarni to'xtatmaydi.
 */
export async function metaSarfTiki(): Promise<{ businessId: string; qatorlar: number; xato: string | null }[]> {
  const bizlar = (await withoutTenantIsolation("talim: Meta reklama sarfi ulangan bizneslar ro'yxati", (tx) =>
    tx.execute(sql`
      select business_id from crm_setting
      where coalesce(data #>> '{talim,meta,adAccountId}', '') <> ''
        and data ? 'talimMeta' and data->'talimMeta' <> 'null'::jsonb
        and (data #>> '{talim,meta,oxirgiSinxron}' is null
             or (data #>> '{talim,meta,oxirgiSinxron}')::timestamptz < now() - interval '6 hours')`),
  )) as unknown as { business_id: string }[];
  const natija: { businessId: string; qatorlar: number; xato: string | null }[] = [];
  for (const b of bizlar) {
    try {
      natija.push({ businessId: b.business_id, ...(await metaSarfiniSinxronla(b.business_id)) });
    } catch (e) {
      natija.push({ businessId: b.business_id, qatorlar: 0, xato: e instanceof Error ? e.message : String(e) });
    }
  }
  return natija;
}
