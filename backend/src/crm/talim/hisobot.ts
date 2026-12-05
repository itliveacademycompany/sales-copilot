import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '../../db/index.js';
import { CrmXatosi } from '../xato.js';
import { samaraliHolat, TARTIB, type Belgi } from './belgilar.js';
import {
  birMarta,
  bolganmi,
  faktCte,
  KESIMLAR,
  kesimIfodasi,
  kesimSharti,
  metrikShart,
  METRIKALAR,
  sana,
  sorov,
  vaqt,
  tayyorla,
  type FaktTuri,
  type Kesim,
  type Kontekst,
  type Metrika,
} from './dvigatel.js';

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * LID HISOBOTLARI — sahifa bloklari (TZ 2.1–2.8), drill-down va pivot
 * ═══════════════════════════════════════════════════════════════════════════
 * Hamma raqamlar `dvigatel.ts` dagi fakt qatorlari va `metrikShart` dan.
 */

const n = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
const nN = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const foiz = (a: number, b: number): number | null => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

/**
 * Bitimlar to'plami (fakt) + oxirgi SELECT. `tur`: `davr` (standart), `ochiq`
 * (hozirgi holat bloklari) yoki `hammasi`; `true` — `ochiq`. Jadval oldindan
 * `tayyorla` bilan yig'ilgan bo'lsa — undan o'qiladi.
 */
function q(k: Kontekst, select: SQL, tur: FaktTuri | boolean = 'davr'): SQL {
  const t: FaktTuri = tur === true ? 'ochiq' : tur === false ? 'davr' : tur;
  return sql`with ${faktCte(k, t)} ${select}`;
}

// ─── Reklama sarfi ───────────────────────────────────────────────────────────

/** Davrdagi sarf (kampaniya filtri bilan). `kesim` berilsa — shu daraja nomi bo'yicha. */
async function sarf(tx: Tx, k: Kontekst, oldingi: boolean, kesim?: 'kampaniya' | 'adset' | 'reklama'): Promise<Map<string | null, number>> {
  const dan = oldingi ? k.davr.oldinDan : k.davr.dan;
  const oxiri = oldingi ? k.davr.oldinOxiri : k.davr.oxiri;
  const ifoda = !kesim
    ? sql`null::text`
    : kesim === 'kampaniya'
      ? sql`coalesce(campaign_name, campaign_id)`
      : kesim === 'adset'
        ? sql`coalesce(adset_name, adset_id)`
        : sql`coalesce(ad_name, ad_id)`;
  const r = await sorov<{ k: string | null; s: string }>(
    tx,
    sql`select ${ifoda} as k, sum(spend) as s from crm_ad_spend
        where day >= ${dan}::date and day < ${oxiri}::date
        ${k.filtr.kampaniya ? sql`and coalesce(campaign_name, campaign_id) = ${k.filtr.kampaniya}` : sql``}
        group by 1`,
  );
  return new Map(r.map((x) => [x.k, Number(x.s)]));
}

// ─── 2.1 KPI kartalari ───────────────────────────────────────────────────────

const KPI_METRIKALARI = ['lid', 'yozildi', 'keldi', 'tolov', 'reklamali_lid', 'reklamali_tolov'] as const;

export async function kpi(tx: Tx, k: Kontekst) {
  await tayyorla(tx, k, ['davr', 'ochiq']);
  const ustunlar = KPI_METRIKALARI.flatMap((m) => [sql`${sana(k, m)} as ${sql.raw(m)}`, sql`${sana(k, m, true)} as ${sql.raw(`${m}_old`)}`]);
  const [r] = await sorov(
    tx,
    q(
      k,
      sql`select ${sql.join(ustunlar, sql`, `)},
        count(*) filter (where ${metrikShart(k, 'keldi')} and f.tolov_at is not null)::int as keldi_tolov,
        count(*) filter (where ${metrikShart(k, 'keldi', true)} and f.tolov_at is not null)::int as keldi_tolov_old
      from fakt f`,
    ),
  );
  // Muddati o'tgan qayta aloqa — hozirgi holat (davrdan qat'i nazar)
  const [h] = await sorov(tx, q(k, sql`select ${sana(k, 'kechikkan')} as kechikkan from fakt f`, true));
  const [s, so] = await Promise.all([sarf(tx, k, false), sarf(tx, k, true)]);
  const sarfi = s.get(null) ?? 0;
  const sarfiOld = so.get(null) ?? 0;
  const g = await guruhlarHisoboti(tx, k);
  const x = r ?? {};
  const kartа = (joriy: number | null, oldin: number | null) => ({
    qiymat: joriy,
    oldingi: oldin,
    ozgarish: joriy !== null && oldin !== null && oldin !== 0 ? Math.round(((joriy - oldin) / oldin) * 1000) / 10 : null,
  });
  return {
    yangiLidlar: kartа(n(x.lid), n(x.lid_old)),
    probniygaYozilgan: kartа(n(x.yozildi), n(x.yozildi_old)),
    probniygaKelgan: kartа(n(x.keldi), n(x.keldi_old)),
    tolovQilgan: kartа(n(x.tolov), n(x.tolov_old)),
    lidTolov: kartа(foiz(n(x.tolov), n(x.lid)), foiz(n(x.tolov_old), n(x.lid_old))),
    probniyTolov: kartа(foiz(n(x.keldi_tolov), n(x.keldi)), foiz(n(x.keldi_tolov_old), n(x.keldi_old))),
    kechikkan: { qiymat: n(h?.kechikkan), oldingi: null, ozgarish: null },
    cpl: kartа(n(x.reklamali_lid) ? Math.round((sarfi / n(x.reklamali_lid)) * 100) / 100 : null, n(x.reklamali_lid_old) ? Math.round((sarfiOld / n(x.reklamali_lid_old)) * 100) / 100 : null),
    cac: kartа(n(x.reklamali_tolov) ? Math.round((sarfi / n(x.reklamali_tolov)) * 100) / 100 : null, n(x.reklamali_tolov_old) ? Math.round((sarfiOld / n(x.reklamali_tolov_old)) * 100) / 100 : null),
    boshOrinlar: { qiymat: g.qatorlar.filter((x) => !['boshlandi', 'bekor', 'yopildi'].includes(x.holat)).reduce((a, x) => a + Math.max(0, x.boshOrin), 0), oldingi: null, ozgarish: null },
    sarf: { joriy: sarfi, oldingi: sarfiOld, valyuta: k.s.valyuta },
    /** Kartani bosganda qaysi metrika ro'yxati ochiladi. */
    drill: {
      yangiLidlar: 'lid',
      probniygaYozilgan: 'yozildi',
      probniygaKelgan: 'keldi',
      tolovQilgan: 'tolov',
      lidTolov: 'tolov',
      probniyTolov: 'tolov',
      kechikkan: 'kechikkan',
      cpl: 'reklamali_lid',
      cac: 'reklamali_tolov',
    } satisfies Record<string, Metrika>,
  };
}

// ─── 2.2 Voronka ─────────────────────────────────────────────────────────────

export async function voronka(tx: Tx, k: Kontekst) {
  await tayyorla(tx, k, ['davr']);
  const bosqichlar = await sorov<{ id: string; name: string; milestone: Belgi | null; kind: string; sort: number; color: string }>(
    tx,
    sql`select id, name, milestone, kind, sort, color from crm_stage where pipeline_id = ${k.s.pipelineId} order by sort`,
  );
  const A = vaqt(k, k.davr.dan);
  const B = vaqt(k, k.davr.oxiri);
  // Har bir bosqich uchun: unga yetganlar (kohort: max_tartib ≥ tartib; faollik: davrda aynan shu bosqichga kirganlar)
  // va bosqichda o'rtacha turgan vaqt (soat) — tarixdan.
  const r = await sorov<{ stage_id: string; kirdi: number; ortacha_soat: string | null }>(
    tx,
    q(
      k,
      sql`, kirish as (
          select h.deal_id, h.to_stage_id, h.changed_at,
            lead(h.changed_at) over (partition by h.deal_id order by h.changed_at) as chiqdi
          from crm_stage_history h
          where h.deal_id in (select id from fakt)
        )
        select ki.to_stage_id as stage_id,
          count(distinct ki.deal_id) filter (where ${k.filtr.rejim === 'faollik' ? sql`ki.changed_at >= ${A} and ki.changed_at < ${B}` : sql`f.created_at >= ${A} and f.created_at < ${B}`})::int as kirdi,
          avg(extract(epoch from (coalesce(ki.chiqdi, now()) - ki.changed_at)) / 3600)
            filter (where ${k.filtr.rejim === 'faollik' ? sql`ki.changed_at >= ${A} and ki.changed_at < ${B}` : sql`f.created_at >= ${A} and f.created_at < ${B}`}) as ortacha_soat
        from kirish ki join fakt f on f.id = ki.deal_id
        group by ki.to_stage_id`,
    ),
  );
  const tarixi = new Map(r.map((x) => [x.stage_id, x]));

  // Kohort: "shu bosqichga yoki undan keyingisiga yetdi" — bitim-bitim
  const yetdi = await sorov<{ t: number; soni: number }>(
    tx,
    q(k, sql`select g.t, count(*) filter (where f.max_tartib >= g.t and ${metrikShart(k, 'lid')})::int as soni
      from fakt f cross join generate_series(1, 8) g(t) group by g.t`),
  );
  const yetdiMap = new Map(yetdi.map((x) => [Number(x.t), Number(x.soni)]));

  const asosiy: { stageId: string; nomi: string; rang: string; tartib: number; soni: number; konversiya: number | null; ortachaSoat: number | null; drill: { metrika: Metrika; tartib?: number; stageId?: string } }[] = [];
  const yon: { stageId: string; nomi: string; rang: string; milestone: string; soni: number; ortachaSoat: number | null }[] = [];
  let oldingi: number | null = null;
  for (const b of bosqichlar) {
    const tartib = b.milestone ? TARTIB[b.milestone] : null;
    const t = tarixi.get(b.id);
    // Yakuniy bosqichda (to'lov, rad) "turish vaqti" cheksiz o'sadi — ma'nosiz, ko'rsatilmaydi
    const ortacha = b.kind !== 'open' || t?.ortacha_soat === null || t?.ortacha_soat === undefined ? null : Math.round(Number(t.ortacha_soat) * 10) / 10;
    const yonYol = !b.milestone || b.milestone === 'kotarmadi' || b.milestone === 'qayta_aloqa' || tartib === null;
    if (yonYol) {
      yon.push({ stageId: b.id, nomi: b.name, rang: b.color, milestone: b.milestone ?? '', soni: n(t?.kirdi), ortachaSoat: ortacha });
      continue;
    }
    const soni = k.filtr.rejim === 'kohort' ? (yetdiMap.get(tartib!) ?? 0) : n(t?.kirdi);
    asosiy.push({
      stageId: b.id,
      nomi: b.name,
      rang: b.color,
      tartib: tartib!,
      soni,
      konversiya: oldingi === null ? null : foiz(soni, oldingi),
      ortachaSoat: ortacha,
      drill: k.filtr.rejim === 'kohort' ? { metrika: 'lid', tartib: tartib! } : { metrika: 'lid', stageId: b.id },
    });
    oldingi = soni;
  }
  return { asosiy, yon, rejim: k.filtr.rejim };
}

// ─── Kesim bo'yicha jadval (operatorlar, sotuvchilar, manbalar…) ────────────

async function jadval(
  tx: Tx,
  k: Kontekst,
  kesim: Kesim,
  metrikalar: readonly Metrika[],
  qoshimcha: SQL[] = [],
): Promise<Qator[]> {
  const e = kesimIfodasi(k, kesim);
  const ustunlar = metrikalar.map((m) => sql`${sana(k, m)} as ${sql.raw(m)}`);
  const r = await sorov(
    tx,
    q(
      k,
      sql`select ${e} as kalit, ${sql.join([...ustunlar, ...qoshimcha], sql`, `)}
        from fakt f
        group by 1
        having ${sql.join(metrikalar.map((m) => sql`${sana(k, m)} > 0`), sql` or `)}
        order by 2 desc`,
    ),
  );
  return r;
}

type Qator = Record<string, unknown>;

// ─── 2.3 Xodimlar: operatorlar va sotuvchilar ────────────────────────────────

const OPERATOR_METRIKALARI = ['lid', 'qongiroq', 'kotarmadi', 'yozildi', 'keldi', 'tolov', 'rad', 'sifatsiz', 'etirozli'] as const;
const SOTUVCHI_METRIKALARI = ['keldi', 'dars_yozildi', 'dars_keldi', 'tolov', 'rad', 'etirozli'] as const;

export async function xodimlar(tx: Tx, k: Kontekst) {
  await tayyorla(tx, k, ['davr', 'ochiq']);
  const javob = sql`round(avg(extract(epoch from (f.javob_at - f.created_at)) / 60) filter (where ${metrikShart(k, 'qongiroq')})::numeric, 1) as javob_daq`;
  const kechikkanOp = sql`count(*) filter (where ${metrikShart(k, 'kechikkan')})::int as kechikkan`;
  const [op, sot] = await Promise.all([
    jadval(tx, k, 'operator', OPERATOR_METRIKALARI, [javob]),
    jadval(tx, k, 'sotuvchi', SOTUVCHI_METRIKALARI),
  ]);
  // Muddati o'tgan follow-up va eng ko'p e'tiroz — hozirgi holat / kesim ichida
  const [kech, etOp, etSot] = await Promise.all([
    sorov<{ kalit: string | null; kechikkan: number }>(tx, q(k, sql`select f.operator::text as kalit, ${kechikkanOp} from fakt f group by 1`, true)),
    sorov<{ kalit: string | null; etiroz: string; soni: number }>(
      tx,
      q(k, sql`select distinct on (f.operator) f.operator::text as kalit, f.etiroz, count(*)::int as soni
        from fakt f where ${metrikShart(k, 'etirozli')} group by f.operator, f.etiroz order by f.operator, count(*) desc`),
    ),
    sorov<{ kalit: string | null; etiroz: string; soni: number }>(
      tx,
      q(k, sql`select distinct on (f.sotuvchi) f.sotuvchi::text as kalit, f.etiroz, count(*)::int as soni
        from fakt f where ${metrikShart(k, 'etirozli')} group by f.sotuvchi, f.etiroz order by f.sotuvchi, count(*) desc`),
    ),
  ]);
  const kechMap = new Map(kech.map((x) => [x.kalit, n(x.kechikkan)]));
  const etOpMap = new Map(etOp.map((x) => [x.kalit, x.etiroz]));
  const etSotMap = new Map(etSot.map((x) => [x.kalit, x.etiroz]));
  return {
    operatorlar: op.map((r) => ({
      seatId: (r.kalit as string | null) ?? null,
      lid: n(r.lid),
      qongiroq: n(r.qongiroq),
      kotarmadi: n(r.kotarmadi),
      yozildi: n(r.yozildi),
      keldi: n(r.keldi),
      tolov: n(r.tolov),
      konversiya: foiz(n(r.tolov), n(r.lid)),
      tashrifKonversiya: foiz(n(r.keldi), n(r.lid)),
      javobDaq: nN(r.javob_daq),
      kechikkan: kechMap.get((r.kalit as string | null) ?? null) ?? 0,
      rad: n(r.rad) + n(r.sifatsiz),
      radSof: n(r.rad),
      sifatsiz: n(r.sifatsiz),
      topEtiroz: etOpMap.get((r.kalit as string | null) ?? null) ?? null,
    })),
    sotuvchilar: sot.map((r) => ({
      seatId: (r.kalit as string | null) ?? null,
      keldi: n(r.keldi),
      darsYozildi: n(r.dars_yozildi),
      darsKeldi: n(r.dars_keldi),
      tolov: n(r.tolov),
      konversiya: foiz(n(r.tolov), n(r.keldi)),
      probniyKonversiya: foiz(n(r.dars_yozildi), n(r.keldi)),
      rad: n(r.rad),
      topEtiroz: etSotMap.get((r.kalit as string | null) ?? null) ?? null,
    })),
  };
}

// ─── 2.4 Ustozlar ────────────────────────────────────────────────────────────

export async function ustozlar(tx: Tx, k: Kontekst) {
  await tayyorla(tx, k, ['davr']);
  const darsYoqmadi = await darsYoqmadiVarianti(tx, k);
  const yoqmadi = darsYoqmadi
    ? sql`count(*) filter (where ${metrikShart(k, 'keldi')} and f.etiroz = ${darsYoqmadi})::int as dars_yoqmadi`
    : sql`0 as dars_yoqmadi`;
  const tolovKelgandan = sql`count(*) filter (where ${metrikShart(k, 'keldi')} and f.tolov_at is not null)::int as keldi_tolov`;
  const [probniy, asosiy] = await Promise.all([
    jadval(tx, k, 'probniy_ustoz', ['yozildi', 'keldi', 'dars_yozildi'] as const, [yoqmadi, tolovKelgandan]),
    jadval(tx, k, 'asosiy_ustoz', ['dars_yozildi', 'dars_keldi', 'tolov'] as const),
  ]);
  const g = await guruhlarHisoboti(tx, k);
  const guruhBoyicha = new Map<string | null, { guruh: number; oquvchi: number; sigim: number }>();
  for (const x of g.qatorlar) {
    if (x.holat === 'bekor' || x.holat === 'yopildi') continue;
    const v = guruhBoyicha.get(x.teacherSeatId) ?? { guruh: 0, oquvchi: 0, sigim: 0 };
    v.guruh += 1;
    v.oquvchi += x.yozilgan;
    v.sigim += x.capacity;
    guruhBoyicha.set(x.teacherSeatId, v);
  }
  const asosiyQatorlar = asosiy.map((r) => {
    const gv = guruhBoyicha.get((r.kalit as string | null) ?? null);
    guruhBoyicha.delete((r.kalit as string | null) ?? null);
    return {
      seatId: (r.kalit as string | null) ?? null,
      darsYozildi: n(r.dars_yozildi),
      darsKeldi: n(r.dars_keldi),
      tolov: n(r.tolov),
      konversiya: foiz(n(r.tolov), n(r.dars_keldi)),
      guruhlar: gv?.guruh ?? 0,
      oquvchilar: gv?.oquvchi ?? 0,
      toldirish: gv ? foiz(gv.oquvchi, gv.sigim) : null,
    };
  });
  // Lidi yo'q, lekin guruhi bor ustozlar ham ko'rinsin
  for (const [seatId, gv] of guruhBoyicha) {
    asosiyQatorlar.push({ seatId, darsYozildi: 0, darsKeldi: 0, tolov: 0, konversiya: null, guruhlar: gv.guruh, oquvchilar: gv.oquvchi, toldirish: foiz(gv.oquvchi, gv.sigim) });
  }
  return {
    probniy: probniy.map((r) => ({
      seatId: (r.kalit as string | null) ?? null,
      yozildi: n(r.yozildi),
      keldi: n(r.keldi),
      darsSotildi: n(r.dars_yozildi),
      tolov: n(r.keldi_tolov),
      tolovFoiz: foiz(n(r.keldi_tolov), n(r.keldi)),
      darsYoqmadi: n(r.dars_yoqmadi),
    })),
    asosiy: asosiyQatorlar,
    darsYoqmadiVarianti: darsYoqmadi,
  };
}

/** "Dars yoqmadi" e'tirozining variant ID si (label bo'yicha). */
async function darsYoqmadiVarianti(tx: Tx, k: Kontekst): Promise<string | null> {
  const id = k.s.maydonlar.etiroz;
  if (!id) return null;
  const [r] = await sorov<{ v: string | null }>(
    tx,
    sql`select o->>'id' as v from crm_field f, jsonb_array_elements(f.options) o
        where f.id = ${id} and lower(o->>'label') like 'dars yoqmadi%' limit 1`,
  );
  return r?.v ?? null;
}

// ─── 2.5 Manba va reklama ────────────────────────────────────────────────────

export async function manbalar(tx: Tx, k: Kontekst) {
  await tayyorla(tx, k, ['davr']);
  const M = ['lid', 'yozildi', 'keldi', 'tolov'] as const;
  const [manba, kampaniya, adset, reklama, sK, sA, sR] = await Promise.all([
    jadval(tx, k, 'manba', M),
    jadval(tx, k, 'kampaniya', M),
    jadval(tx, k, 'adset', M),
    jadval(tx, k, 'reklama', M),
    sarf(tx, k, false, 'kampaniya'),
    sarf(tx, k, false, 'adset'),
    sarf(tx, k, false, 'reklama'),
  ]);
  const qator = (r: Qator, s?: Map<string | null, number>) => {
    const kalit = (r.kalit as string | null) ?? null;
    const sarfi = s ? (s.get(kalit) ?? 0) : null;
    if (s) s.delete(kalit);
    return {
      kalit,
      lid: n(r.lid),
      yozildi: n(r.yozildi),
      keldi: n(r.keldi),
      tolov: n(r.tolov),
      konversiya: foiz(n(r.tolov), n(r.lid)),
      sarf: sarfi,
      cpl: sarfi !== null && n(r.lid) > 0 ? Math.round((sarfi / n(r.lid)) * 100) / 100 : null,
      cac: sarfi !== null && n(r.tolov) > 0 ? Math.round((sarfi / n(r.tolov)) * 100) / 100 : null,
    };
  };
  const reklamaQatorlari = (rows: Qator[], s: Map<string | null, number>) => {
    const r = rows.filter((x) => x.kalit !== null).map((x) => qator(x, s));
    // Sarfi bor, lekin lid kelmagan reklama ham ko'rinsin (eng samarasiz)
    for (const [kalit, sarfi] of s) if (kalit !== null && sarfi > 0) r.push({ kalit, lid: 0, yozildi: 0, keldi: 0, tolov: 0, konversiya: null, sarf: sarfi, cpl: null, cac: null });
    return r;
  };
  const kampaniyalar = reklamaQatorlari(kampaniya, sK);
  const reklamalar = reklamaQatorlari(reklama, sR);
  const cacBor = reklamalar.filter((x) => x.cac !== null);
  return {
    manbalar: manba.map((r) => qator(r)),
    kampaniyalar,
    adsetlar: reklamaQatorlari(adset, sA),
    reklamalar,
    /** Eng arzon o'quvchi olib kelgan va eng qimmat/natijasiz reklama. */
    engSamarali: cacBor.sort((a, b) => a.cac! - b.cac!)[0]?.kalit ?? null,
    engSamarasiz:
      reklamalar.filter((x) => (x.sarf ?? 0) > 0 && x.tolov === 0).sort((a, b) => (b.sarf ?? 0) - (a.sarf ?? 0))[0]?.kalit ??
      cacBor.sort((a, b) => b.cac! - a.cac!)[0]?.kalit ??
      null,
    valyuta: k.s.valyuta,
  };
}

// ─── 2.6 E'tirozlar ──────────────────────────────────────────────────────────

export async function etirozlar(tx: Tx, k: Kontekst) {
  await tayyorla(tx, k, ['davr']);
  const shart = metrikShart(k, 'etirozli');
  const [jami, kurs, operator] = await Promise.all([
    sorov<{ kalit: string; soni: number }>(tx, q(k, sql`select f.etiroz as kalit, count(*)::int as soni from fakt f where ${shart} group by 1 order by 2 desc`)),
    sorov<{ kalit: string; kesim: string | null; soni: number }>(
      tx,
      q(k, sql`select f.etiroz as kalit, f.kurs as kesim, count(*)::int as soni from fakt f where ${shart} group by 1, 2`),
    ),
    sorov<{ kalit: string; kesim: string | null; soni: number }>(
      tx,
      q(k, sql`select f.etiroz as kalit, f.operator::text as kesim, count(*)::int as soni from fakt f where ${shart} group by 1, 2`),
    ),
  ]);
  const umumiy = jami.reduce((a, x) => a + n(x.soni), 0);
  return {
    jami: umumiy,
    qatorlar: jami.map((x) => ({ kalit: x.kalit, soni: n(x.soni), foiz: foiz(n(x.soni), umumiy) })),
    kursBoyicha: kurs.map((x) => ({ kalit: x.kalit, kesim: x.kesim, soni: n(x.soni) })),
    operatorBoyicha: operator.map((x) => ({ kalit: x.kalit, kesim: x.kesim, soni: n(x.soni) })),
  };
}

// ─── 2.7 Ochilayotgan guruhlar ───────────────────────────────────────────────

export function guruhlarHisoboti(tx: Tx, k: Kontekst) {
  return birMarta(k, 'guruhlar', () => guruhlarniHisobla(tx, k));
}

async function guruhlarniHisobla(tx: Tx, k: Kontekst) {
  const ustozDoira = k.doira.korish === 'own' ? sql`and (g.teacher_seat_id = ${k.doira.seatId} or g.responsible_seat_id = ${k.doira.seatId})` : sql``;
  const kurs = k.s.maydonlar.kurs;
  const kunlar = k.s.maydonlar.kunlar;
  const soat = k.s.maydonlar.vaqt;
  const fieldOf = (id: string | undefined) => (id ? sql`nullif(d.fields->>${id}, '')` : sql`null::text`);
  const rows = await sorov<{
    id: string;
    name: string;
    course: string | null;
    teacher_seat_id: string | null;
    days: string | null;
    time: string | null;
    start_date: string | null;
    capacity: number;
    status: string;
    responsible_seat_id: string | null;
    note: string | null;
    branch_id: string | null;
    room: number | null;
    audience: string | null;
    dars: string | null;
    probniy: string | null;
    yozilgan: number;
    qiziqqan: number;
    yetti_kunda: boolean;
    boshlandi: boolean;
  }>(
    tx,
    sql`with tolagan as (
          select d.group_id, count(*)::int as soni
          from deal d join crm_stage s on s.id = d.stage_id
          where d.deleted_at is null and d.group_id is not null and s.kind = 'won'
          group by d.group_id
        ),
        qiziq as (
          select ${fieldOf(kurs)} as kurs, ${fieldOf(kunlar)} as kunlar, ${fieldOf(soat)} as soat, count(*)::int as soni
          from deal d join crm_stage s on s.id = d.stage_id
          where d.deleted_at is null and d.pipeline_id = ${k.s.pipelineId} and s.kind = 'open'
          group by 1, 2, 3
        )
        select g.id, g.name, g.course, g.teacher_seat_id, g.days, g.time, g.start_date::text, g.capacity, g.status,
          g.responsible_seat_id, g.note, g.branch_id, g.room, g.audience, g.dars, g.probniy,
          coalesce(t.soni, 0) as yozilgan,
          coalesce((select sum(q.soni) from qiziq q
            where q.kurs is not distinct from g.course
              and (g.days is null or q.kunlar = g.days)
              and (g.time is null or q.soat = g.time)), 0)::int as qiziqqan,
          (g.start_date is not null and g.start_date >= (now() at time zone ${k.tz})::date
            and g.start_date < (now() at time zone ${k.tz})::date + 7) as yetti_kunda,
          (g.start_date is not null and g.start_date <= (now() at time zone ${k.tz})::date) as boshlandi
        from crm_group g
        left join tolagan t on t.group_id = g.id
        where g.archived_at is null ${ustozDoira}
        order by g.start_date nulls last, g.name`,
  );
  const qatorlar = rows.map((r) => {
    const yozilgan = n(r.yozilgan);
    return {
      id: r.id,
      nomi: r.name,
      course: r.course,
      teacherSeatId: r.teacher_seat_id,
      days: r.days,
      time: r.time,
      startDate: r.start_date,
      capacity: n(r.capacity),
      yozilgan,
      qiziqqan: n(r.qiziqqan),
      boshOrin: n(r.capacity) - yozilgan,
      status: r.status,
      holat: samaraliHolat(r.status, n(r.capacity), yozilgan, Boolean(r.start_date && r.boshlandi)),
      responsibleSeatId: r.responsible_seat_id,
      note: r.note,
      branchId: r.branch_id,
      room: r.room,
      audience: r.audience,
      dars: r.dars,
      probniy: r.probniy,
      yettiKunda: Boolean(r.yetti_kunda),
    };
  });

  // "Qaysi guruhni ochish kerak": qiziqqanlar ko'p, lekin mos ochiq guruh yo'q
  const ochish = await sorov<{ kurs: string | null; kunlar: string | null; soat: string | null; soni: number }>(
    tx,
    sql`select ${fieldOf(kurs)} as kurs, ${fieldOf(kunlar)} as kunlar, ${fieldOf(soat)} as soat, count(*)::int as soni
        from deal d join crm_stage s on s.id = d.stage_id
        where d.deleted_at is null and d.pipeline_id = ${k.s.pipelineId} and s.kind = 'open'
          and ${fieldOf(kurs)} is not null
          and not exists (
            select 1 from crm_group g
            where g.archived_at is null and g.status in ('rejada', 'qabul_ochiq')
              and g.course = ${fieldOf(kurs)}
              and (g.days is null or g.days = ${fieldOf(kunlar)})
              and (g.time is null or g.time = ${fieldOf(soat)})
          )
        group by 1, 2, 3
        order by 4 desc
        limit 15`,
  );
  return {
    qatorlar,
    ochishKerak: ochish.map((x) => ({ kurs: x.kurs, kunlar: x.kunlar, soat: x.soat, soni: n(x.soni) })),
  };
}

// ─── 2.8 Bugungi ishlar ──────────────────────────────────────────────────────

const BUGUN_METRIKALARI = ['bugun_qongiroq', 'probniy_eslatish', 'bugun_probniy', 'dars_eslatish', 'bugun_dars', 'kechikkan'] as const;

export async function bugungiIshlar(tx: Tx, k: Kontekst) {
  await tayyorla(tx, k, ['ochiq']);
  const ustunlar = BUGUN_METRIKALARI.map((m) => sql`${sana(k, m)} as ${sql.raw(m)}`);
  const r = await sorov(
    tx,
    q(
      k,
      sql`select f.masul::text as kalit, ${sql.join(ustunlar, sql`, `)}
        from fakt f where f.joriy_kind = 'open'
        group by 1
        having ${sql.join(BUGUN_METRIKALARI.map((m) => sql`${sana(k, m)} > 0`), sql` or `)}
        order by 2 desc`,
      true,
    ),
  );
  return r.map((x) => ({
    seatId: (x.kalit as string | null) ?? null,
    qongiroq: n(x.bugun_qongiroq),
    probniyEslatish: n(x.probniy_eslatish),
    bugunProbniy: n(x.bugun_probniy),
    darsEslatish: n(x.dars_eslatish),
    bugunDars: n(x.bugun_dars),
    kechikkan: n(x.kechikkan),
  }));
}

// ─── Mijoz yo'li (CJM): qayerda qotyapti, qayerda va kim yo'qotyapti ─────────

/**
 * Har bir lid uchun "eng uzoq yetgan qadam" (`max_tartib`). Shu qadamda lid
 * yo hali OCHIQ turibdi, yo YO'QOTILGAN (rad/sifatsiz), yo TO'LAGAN — shuning
 * uchun har qadamda: yetdi = keyingisiga o'tdi + turibdi + yo'qotildi + to'ladi.
 * "Kim yo'qotdi" — yo'qotilgan paytdagi mas'ul (tarixdan), qotganlarda — hozirgi mas'ul.
 * Kohort: davrda tushgan lidlar yo'li.
 */
export const CJM_TURLARI = ['yetdi', 'otdi', 'turibdi', 'qotgan', 'yoqotildi', 'rad', 'sifatsiz', 'yutdi'] as const;
export type CjmTuri = (typeof CJM_TURLARI)[number];

function qotganSharti(k: Kontekst): SQL {
  return sql`(f.stage_entered_at < now() - (${k.filtr.qotish} * interval '1 day') or (f.next_contact_at is not null and f.next_contact_at < now()))`;
}

/** CJM katagi sharti (`f` — fakt qatori, `g` — qadam). Hisob va drill-down bir xil. */
export function cjmSharti(k: Kontekst, qadam: SQL | number, tur: CjmTuri): SQL {
  const t = typeof qadam === 'number' ? sql`${qadam}::int` : qadam;
  switch (tur) {
    case 'yetdi':
      return sql`f.max_tartib >= ${t}`;
    case 'otdi':
      return sql`f.max_tartib >= ${t} + 1`;
    case 'turibdi':
      return sql`(f.max_tartib = ${t} and f.joriy_kind = 'open')`;
    case 'qotgan':
      return sql`(f.max_tartib = ${t} and f.joriy_kind = 'open' and ${qotganSharti(k)})`;
    case 'yoqotildi':
      return sql`(f.max_tartib = ${t} and f.joriy_kind = 'lost')`;
    case 'rad':
      return sql`(f.max_tartib = ${t} and f.joriy = 'rad')`;
    case 'sifatsiz':
      return sql`(f.max_tartib = ${t} and f.joriy = 'sifatsiz')`;
    case 'yutdi':
      return sql`(f.max_tartib = ${t} and f.joriy_kind = 'won')`;
  }
}

/** Kim: yo'qotishlarda — o'sha paytdagi mas'ul, qolganlarda — hozirgi mas'ul. */
function cjmKimi(tur: CjmTuri): SQL {
  return tur === 'yoqotildi' || tur === 'rad' || tur === 'sifatsiz' ? sql`f.yoqotgan` : sql`f.masul`;
}

export async function mijozYoli(tx: Tx, k: Kontekst) {
  await tayyorla(tx, k, ['davr']);
  const lid = metrikShart(k, 'lid');
  const g = sql`g.t`;
  const ustun = (tur: CjmTuri) => sql`count(*) filter (where ${cjmSharti(k, g, tur)})::int as ${sql.raw(tur)}`;
  const [qadamlar, kim, sabablar, etirozlar] = await Promise.all([
    sorov<Record<string, number>>(
      tx,
      q(
        k,
        sql`select g.t as qadam, ${sql.join(CJM_TURLARI.map(ustun), sql`, `)},
            round(avg(extract(epoch from (now() - f.stage_entered_at)) / 86400) filter (where ${cjmSharti(k, g, 'turibdi')})::numeric, 1) as turibdi_kun
          from fakt f cross join generate_series(1, 8) g(t)
          where ${lid}
          group by g.t order by g.t`,
      ),
    ),
    sorov<{ seat: string | null; qadam: number; yoqotildi: number; rad: number; sifatsiz: number; turibdi: number; qotgan: number }>(
      tx,
      q(
        k,
        sql`select x.seat::text as seat, x.qadam, sum(x.yoqotildi)::int as yoqotildi, sum(x.rad)::int as rad, sum(x.sifatsiz)::int as sifatsiz,
              sum(x.turibdi)::int as turibdi, sum(x.qotgan)::int as qotgan
            from (
              select f.yoqotgan as seat, f.max_tartib as qadam,
                (f.joriy_kind = 'lost')::int as yoqotildi, (f.joriy = 'rad')::int as rad, (f.joriy = 'sifatsiz')::int as sifatsiz, 0 as turibdi, 0 as qotgan
              from fakt f where ${lid} and f.joriy_kind = 'lost'
              union all
              select f.masul, f.max_tartib, 0, 0, 0, 1, (${qotganSharti(k)})::int
              from fakt f where ${lid} and f.joriy_kind = 'open'
            ) x
            group by 1, 2`,
      ),
    ),
    sorov<{ qadam: number; sabab: string | null; soni: number }>(
      tx,
      q(
        k,
        sql`select f.max_tartib as qadam, coalesce(lr.name, nullif(trim(f.lost_reason), '')) as sabab, count(*)::int as soni
            from fakt f left join crm_loss_reason lr on lr.id = f.lost_reason_id
            where ${lid} and f.joriy_kind = 'lost'
            group by 1, 2 order by 1, 3 desc`,
      ),
    ),
    sorov<{ qadam: number; etiroz: string; soni: number }>(
      tx,
      q(
        k,
        sql`select f.max_tartib as qadam, f.etiroz, count(*)::int as soni
            from fakt f where ${lid} and f.etiroz is not null and f.joriy_kind <> 'won'
            group by 1, 2 order by 1, 3 desc`,
      ),
    ),
  ]);
  const qatorlar = qadamlar.map((r) => {
    const yetdi = n(r.yetdi);
    const otdi = n(r.qadam) === 8 ? 0 : n(r.otdi);
    return {
      qadam: n(r.qadam),
      yetdi,
      otdi,
      otishFoizi: n(r.qadam) === 8 ? null : foiz(otdi, yetdi),
      turibdi: n(r.turibdi),
      qotgan: n(r.qotgan),
      turibdiKun: nN(r.turibdi_kun),
      yoqotildi: n(r.yoqotildi),
      rad: n(r.rad),
      sifatsiz: n(r.sifatsiz),
      yutdi: n(r.yutdi),
      yoqotishFoizi: foiz(n(r.yoqotildi), yetdi),
    };
  });
  // Eng katta "teshik": eng ko'p lid yo'qotilgan va eng ko'p qotgan qadam
  const engKopYoqotish = [...qatorlar].sort((a, b) => b.yoqotildi - a.yoqotildi)[0];
  const engKopQotgan = [...qatorlar].sort((a, b) => b.qotgan - a.qotgan)[0];
  return {
    qotishKun: k.filtr.qotish,
    qadamlar: qatorlar,
    kim: kim.map((x) => ({ seatId: x.seat, qadam: n(x.qadam), yoqotildi: n(x.yoqotildi), rad: n(x.rad), sifatsiz: n(x.sifatsiz), turibdi: n(x.turibdi), qotgan: n(x.qotgan) })),
    sabablar: sabablar.map((x) => ({ qadam: n(x.qadam), sabab: x.sabab, soni: n(x.soni) })),
    etirozlar: etirozlar.map((x) => ({ qadam: n(x.qadam), etiroz: x.etiroz, soni: n(x.soni) })),
    engKopYoqotish: engKopYoqotish && engKopYoqotish.yoqotildi > 0 ? engKopYoqotish.qadam : null,
    engKopQotgan: engKopQotgan && engKopQotgan.qotgan > 0 ? engKopQotgan.qadam : null,
  };
}

// ─── Drill-down ──────────────────────────────────────────────────────────────

const HOLAT_DRILL = new Set<Metrika>(['kechikkan', 'ochiq', 'bugun_qongiroq', 'bugun_probniy', 'bugun_dars', 'probniy_eslatish', 'dars_eslatish']);

export const drillSxemasi = z.object({
  metrika: z.enum(METRIKALAR),
  oldingi: z.coerce.boolean().optional(),
  /** Kesim qiymatlari: `{ operator: "<seatId>", kurs: "<variantId>" }`; `null` — ko'rsatilmagan. */
  kesimlar: z.record(z.enum(KESIMLAR), z.string().max(300).nullable()).optional(),
  /** Voronka: max tartib ≥ shu (kohort) yoki shu bosqichga davrda kirganlar (faollik). */
  tartib: z.coerce.number().int().min(1).max(8).optional(),
  stageId: z.string().uuid().optional(),
  /** Ikkinchi shart (konversiya katagi: "kelganlardan to'lov qilganlar"). */
  vaShart: z.enum(METRIKALAR).optional(),
  /** Guruh bloki: yozilganlar yoki qiziqqanlar. */
  guruh: z.object({ id: z.string().uuid(), tur: z.enum(['yozilgan', 'qiziqqan']) }).optional(),
  /** Mijoz yo'li katagi: qadam × tur (× kim). `seat: null` — mas'ulsiz. */
  cjm: z
    .object({
      qadam: z.coerce.number().int().min(1).max(8),
      tur: z.enum(CJM_TURLARI),
      seat: z.string().uuid().nullable().optional(),
      sabab: z.string().max(300).nullable().optional(),
    })
    .optional(),
  limit: z.coerce.number().int().min(1).max(5000).default(500),
});

export async function drill(tx: Tx, k: Kontekst, d: z.infer<typeof drillSxemasi>) {
  const shartlar: SQL[] = [];
  let holat: FaktTuri = HOLAT_DRILL.has(d.metrika) ? 'ochiq' : 'davr';
  if (d.guruh) {
    holat = d.guruh.tur === 'yozilgan' ? 'hammasi' : 'ochiq';
    const [g] = await sorov<{ course: string | null; days: string | null; time: string | null }>(tx, sql`select course, days, time from crm_group where id = ${d.guruh.id}`);
    if (!g) throw new CrmXatosi('topilmadi', 'Guruh topilmadi');
    if (d.guruh.tur === 'yozilgan') shartlar.push(sql`f.group_id = ${d.guruh.id} and f.joriy_kind = 'won'`);
    else {
      shartlar.push(sql`f.joriy_kind = 'open' and f.kurs is not distinct from ${g.course}`);
      if (g.days) shartlar.push(sql`f.kunlar = ${g.days}`);
      if (g.time) shartlar.push(sql`f.vaqt = ${g.time}`);
    }
  } else if (d.cjm) {
    shartlar.push(metrikShart(k, 'lid'));
    shartlar.push(cjmSharti(k, d.cjm.qadam, d.cjm.tur));
    if (d.cjm.seat !== undefined) {
      const kim = cjmKimi(d.cjm.tur);
      shartlar.push(d.cjm.seat === null ? sql`${kim} is null` : sql`${kim} = ${d.cjm.seat}`);
    }
    if (d.cjm.sabab !== undefined) {
      const ifoda = sql`coalesce((select lr.name from crm_loss_reason lr where lr.id = f.lost_reason_id), nullif(trim(f.lost_reason), ''))`;
      shartlar.push(d.cjm.sabab === null ? sql`${ifoda} is null` : sql`${ifoda} = ${d.cjm.sabab}`);
    }
  } else if (d.stageId && k.filtr.rejim === 'faollik') {
    const A = vaqt(k, k.davr.dan);
    const B = vaqt(k, k.davr.oxiri);
    shartlar.push(sql`exists (select 1 from crm_stage_history h where h.deal_id = f.id and h.to_stage_id = ${d.stageId}
      and h.changed_at >= ${A} and h.changed_at < ${B})`);
  } else if (d.stageId) {
    // Voronka yon bosqichi (ko'tarmadi, qayta aloqa…) — kohortda shu bosqichga kirganlar
    shartlar.push(metrikShart(k, 'lid', d.oldingi));
    shartlar.push(sql`exists (select 1 from crm_stage_history h where h.deal_id = f.id and h.to_stage_id = ${d.stageId})`);
  } else {
    shartlar.push(metrikShart(k, d.metrika, d.oldingi));
    if (d.tartib) shartlar.push(sql`f.max_tartib >= ${d.tartib}`);
    if (d.vaShart) shartlar.push(bolganmi(d.vaShart));
  }
  for (const [kesim, qiymat] of Object.entries(d.kesimlar ?? {}) as [Kesim, string | null][]) {
    shartlar.push(kesimSharti(k, kesim, qiymat));
  }
  const where = sql.join(shartlar, sql` and `);
  const [soni] = await sorov<{ n: number }>(tx, q(k, sql`select count(*)::int as n from fakt f where ${where}`, holat));
  const lidlar = await sorov(
    tx,
    q(
      k,
      sql`select f.id, f.name, f.created_at, f.stage_id, f.masul, f.operator, f.sotuvchi, f.probniy_ustoz, f.asosiy_ustoz,
          f.kurs, f.manba, f.etiroz, f.kampaniya, f.next_contact_at, f.tolov_at, f.amount,
          c.name as contact_name, c.phone as contact_phone
        from fakt f left join contact c on c.id = f.contact_id
        where ${where}
        order by f.created_at desc
        limit ${d.limit}`,
      holat,
    ),
  );
  return {
    jami: n(soni?.n),
    lidlar: lidlar.map((r) => ({
      id: r.id as string,
      name: r.name as string,
      createdAt: r.created_at,
      stageId: r.stage_id as string,
      masul: r.masul,
      operator: r.operator,
      sotuvchi: r.sotuvchi,
      probniyUstoz: r.probniy_ustoz,
      asosiyUstoz: r.asosiy_ustoz,
      kurs: r.kurs,
      manba: r.manba,
      etiroz: r.etiroz,
      kampaniya: r.kampaniya,
      nextContactAt: r.next_contact_at,
      tolovAt: r.tolov_at,
      amount: r.amount === null ? null : Number(r.amount),
      contactName: r.contact_name,
      contactPhone: r.contact_phone,
    })),
  };
}

// ─── 3. Pivot quruvchi ───────────────────────────────────────────────────────

export const pivotSxemasi = z.object({
  qator: z.enum(KESIMLAR),
  ustun: z.enum(KESIMLAR).nullable().optional(),
  korsatkich: z.object({
    tur: z.enum(['soni', 'konversiya', 'summa', 'ortacha']),
    /** soni/summa/o'rtacha — qaysi lidlar; konversiya — surat. */
    metrika: z.enum(METRIKALAR).default('lid'),
    /** konversiya — maxraj. */
    maxraj: z.enum(METRIKALAR).optional(),
    /** summa/o'rtacha — nimaning: bitim summasi yoki yosh. */
    qiymat: z.enum(['summa', 'yosh']).default('summa'),
  }),
});
export type PivotSozlama = z.infer<typeof pivotSxemasi>;

export async function pivot(tx: Tx, k: Kontekst, p: PivotSozlama) {
  const qe = kesimIfodasi(k, p.qator);
  const ue = p.ustun ? kesimIfodasi(k, p.ustun) : sql`null::text`;
  const kk = p.korsatkich;
  const qiymat = kk.qiymat === 'yosh' ? sql`f.yosh` : sql`f.amount`;
  const holat: FaktTuri = HOLAT_DRILL.has(kk.metrika) || (kk.maxraj ? HOLAT_DRILL.has(kk.maxraj) : false) ? 'ochiq' : 'davr';
  const ifoda =
    kk.tur === 'soni'
      ? sql`${sana(k, kk.metrika)} as surat, null::int as maxraj`
      : kk.tur === 'konversiya'
        ? sql`count(*) filter (where ${metrikShart(k, kk.maxraj ?? 'lid')} and ${bolganmi(kk.metrika)})::int as surat,
              ${sana(k, kk.maxraj ?? 'lid')} as maxraj`
        : kk.tur === 'summa'
          ? sql`coalesce(sum(${qiymat}) filter (where ${metrikShart(k, kk.metrika)}), 0)::float as surat, null::int as maxraj`
          : sql`avg(${qiymat}) filter (where ${metrikShart(k, kk.metrika)})::float as surat, ${sana(k, kk.metrika)} as maxraj`;
  const r = await sorov<{ q: string | null; u: string | null; surat: number | null; maxraj: number | null }>(
    tx,
    q(k, sql`select ${qe} as q, ${ue} as u, ${ifoda} from fakt f group by 1, 2`, holat),
  );
  const katak = r
    .map((x) => {
      const surat = x.surat === null ? null : Number(x.surat);
      const maxraj = x.maxraj === null ? null : Number(x.maxraj);
      const qiymati =
        kk.tur === 'konversiya' ? (maxraj ? Math.round(((surat ?? 0) / maxraj) * 1000) / 10 : null) : surat === null ? null : Math.round(surat * 100) / 100;
      return { qator: x.q, ustun: x.u, qiymat: qiymati, surat, maxraj };
    })
    .filter((x) => (kk.tur === 'konversiya' ? (x.maxraj ?? 0) > 0 : kk.tur === 'ortacha' ? (x.maxraj ?? 0) > 0 : (x.qiymat ?? 0) !== 0));
  return { katak, sozlama: p };
}

/** Bitta bosishda: sahifaning hamma bloklari (bitta so'rovda). */
export async function hammasi(tx: Tx, k: Kontekst) {
  await tayyorla(tx, k, ['davr', 'ochiq']);
  const [kp, vor, xod, ust, man, et, gur, bug] = await Promise.all([
    kpi(tx, k),
    voronka(tx, k),
    xodimlar(tx, k),
    ustozlar(tx, k),
    manbalar(tx, k),
    etirozlar(tx, k),
    guruhlarHisoboti(tx, k),
    bugungiIshlar(tx, k),
  ]);
  return { davr: k.davr, rejim: k.filtr.rejim, tz: k.tz, kpi: kp, voronka: vor, xodimlar: xod, ustozlar: ust, manbalar: man, etirozlar: et, guruhlar: gur, bugungi: bug };
}
