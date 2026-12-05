import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '../../db/index.js';
import { CrmXatosi } from '../xato.js';
import type { CrmDoira } from '../xizmat.js';
import { YOSH_GURUHLARI } from './belgilar.js';
import { maydonId, talimSozlamasi, type TalimSozlama } from './sozlama.js';

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * LID HISOBOTLARI DVIGATELI — bitta haqiqat manbai
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Har bir lid uchun bitta "fakt" qatori yig'iladi (`faktCte`): yaratilgan
 * vaqti, jarayon bosqichlariga BIRINCHI yetgan vaqtlari (bosqich tarixi +
 * probniy yozuvlari + qo'ng'iroqlardan), joriy holati va kesimlari (kurs,
 * manba, operator, reklama…). KPI, voronka, jadvallar, pivot va drill-down
 * — HAMMASI shu qatorlar ustida bir xil `metrikShart` bilan hisoblanadi.
 * Shuning uchun istalgan raqam bosilganda ochiladigan ro'yxat uzunligi
 * o'sha raqamga aynan teng (qabul qilish mezoni).
 *
 * Ta'riflar (TZ 5-bo'lim):
 *   • Lid→to'lov = davrda yaratilganlardan "To'lov qildi"ga yetganlar / davrda yaratilganlar (kohort).
 *   • Probniy→to'lov = probniyga kelganlardan to'lov qilganlar / probniyga kelganlar.
 *   • CPL = reklama sarfi / shu reklamadan kelgan lidlar; CAC = sarf / shu reklamadan to'lov qilganlar.
 *   • Birinchi javob = lid yaratilgandan birinchi qo'ng'iroq yoki birinchi bosqich o'zgarishigacha.
 *   • Muddati o'tgan follow-up = keyingi aloqa vaqti o'tgan va lid yakuniy holatda emas.
 *
 * Sana rejimi:
 *   • kohort  — davrda YARATILGAN lidlar va ularning (istalgan vaqtdagi) natijasi;
 *   • faollik — hodisa (yozildi, keldi, to'lov…) aynan DAVR ICHIDA bo'lganlar.
 * Vaqt zonasi — biznesniki (standart Asia/Tashkent).
 */

// ─── Filtrlar va davr ────────────────────────────────────────────────────────

const SANA = /^\d{4}-\d{2}-\d{2}$/;

export const filtrSxemasi = z.object({
  davr: z.enum(['bugun', 'kecha', 'hafta', 'oy', 'otgan_oy', 'ixtiyoriy']).default('oy'),
  dan: z.string().regex(SANA).optional(),
  gacha: z.string().regex(SANA).optional(),
  rejim: z.enum(['kohort', 'faollik']).default('kohort'),
  kurs: z.string().max(60).optional(),
  operator: z.string().uuid().optional(),
  sotuvchi: z.string().uuid().optional(),
  ustoz: z.string().uuid().optional(),
  manba: z.string().max(60).optional(),
  kampaniya: z.string().max(300).optional(),
  hudud: z.string().max(60).optional(),
  /** Mijoz yo'li (CJM): ochiq lid shu kundan ko'p bir joyda tursa — "qotib qolgan". */
  qotish: z.coerce.number().int().min(1).max(90).default(3),
});
export type Filtr = z.infer<typeof filtrSxemasi>;

/** Biznes vaqt zonasidagi bugungi sana (YYYY-MM-DD). */
export function bugungiSana(tz: string, hozir = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(hozir);
}

function kunQosh(sana: string, n: number): string {
  const d = new Date(`${sana}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function oyBoshi(sana: string, siljish = 0): string {
  const d = new Date(`${sana.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + siljish);
  return d.toISOString().slice(0, 10);
}

function kunlarFarqi(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

export interface Davr {
  /** Davr boshi (shu kun kiradi). */
  dan: string;
  /** Davr oxiri (shu kun KIRMAYDI) — `gacha` + 1 kun. */
  oxiri: string;
  oldinDan: string;
  oldinOxiri: string;
}

/**
 * Tanlangan davr va "oldingi davr" (taqqoslash uchun): bugun↔kecha, hafta↔o'tgan
 * hafta (shu kungacha), oy↔o'tgan oyning shu kunigacha, o'tgan oy↔undan oldingisi,
 * ixtiyoriy↔undan oldingi teng oraliq.
 */
export function davrniHisobla(f: Filtr, tz: string, hozir = new Date()): Davr {
  const bugun = bugungiSana(tz, hozir);
  switch (f.davr) {
    case 'bugun':
      return { dan: bugun, oxiri: kunQosh(bugun, 1), oldinDan: kunQosh(bugun, -1), oldinOxiri: bugun };
    case 'kecha': {
      const k = kunQosh(bugun, -1);
      return { dan: k, oxiri: bugun, oldinDan: kunQosh(k, -1), oldinOxiri: k };
    }
    case 'hafta': {
      const hk = (new Date(`${bugun}T00:00:00Z`).getUTCDay() + 6) % 7; // dushanba = 0
      const dan = kunQosh(bugun, -hk);
      return { dan, oxiri: kunQosh(bugun, 1), oldinDan: kunQosh(dan, -7), oldinOxiri: kunQosh(bugun, -6) };
    }
    case 'oy': {
      const dan = oyBoshi(bugun);
      const otganDan = oyBoshi(bugun, -1);
      const otganOxiri = oyBoshi(bugun);
      const uzunlik = kunlarFarqi(dan, kunQosh(bugun, 1));
      const oldinOxiri = kunlarFarqi(otganDan, otganOxiri) < uzunlik ? otganOxiri : kunQosh(otganDan, uzunlik);
      return { dan, oxiri: kunQosh(bugun, 1), oldinDan: otganDan, oldinOxiri };
    }
    case 'otgan_oy':
      return { dan: oyBoshi(bugun, -1), oxiri: oyBoshi(bugun), oldinDan: oyBoshi(bugun, -2), oldinOxiri: oyBoshi(bugun, -1) };
    case 'ixtiyoriy': {
      if (!f.dan || !f.gacha) throw new CrmXatosi('yaroqsiz', 'Davr boshini va oxirini tanlang');
      if (f.gacha < f.dan) throw new CrmXatosi('yaroqsiz', "Davr oxiri boshidan oldin bo'lishi mumkin emas");
      if (kunlarFarqi(f.dan, f.gacha) > 731) throw new CrmXatosi('yaroqsiz', 'Davr 2 yildan oshmasin');
      const oxiri = kunQosh(f.gacha, 1);
      const n = kunlarFarqi(f.dan, oxiri);
      return { dan: f.dan, oxiri, oldinDan: kunQosh(f.dan, -n), oldinOxiri: f.dan };
    }
  }
}

// ─── Kontekst ────────────────────────────────────────────────────────────────

export interface Kontekst {
  s: TalimSozlama;
  tz: string;
  filtr: Filtr;
  davr: Davr;
  doira: CrmDoira;
  /**
   * So'rov ichida fakt qatorlari BIR MARTA vaqtinchalik jadvalga yig'iladi
   * (`tayyorla`), hamma bloklar shundan o'qiydi — har blok uchun qayta
   * hisoblanmaydi (20 000 lidda 6–8 s → ~1 s).
   */
  temp?: Partial<Record<FaktTuri, string>>;
  tayyor?: Partial<Record<FaktTuri, Promise<void>>>;
  /** Bir so'rovda bir necha blokka kerak bo'ladigan natijalar keshi (masalan, guruhlar). */
  kesh?: Map<string, Promise<unknown>>;
}

/** Kontekst ichida bir marta hisoblash (bloklar bir-birining natijasini qayta hisoblamasin). */
export function birMarta<T>(k: Kontekst, kalit: string, fn: () => Promise<T>): Promise<T> {
  k.kesh ??= new Map();
  let p = k.kesh.get(kalit) as Promise<T> | undefined;
  if (!p) {
    p = fn();
    k.kesh.set(kalit, p);
  }
  return p;
}

/**
 * Qaysi bitimlar to'plami:
 *   • davr    — tanlangan davr uchun keraklilar (kohort: yaratilgan sana; faollik: davrda hodisasi borlar);
 *   • ochiq   — hozir ochiq bitimlar (bugungi ishlar, muddati o'tgan qayta aloqa);
 *   • hammasi — voronkadagi hamma (guruhga yozilganlar drill-down'i).
 */
export type FaktTuri = 'davr' | 'ochiq' | 'hammasi';

let tempRaqam = 0;

/** Fakt qatorlarini vaqtinchalik jadvalga yig'ish (tranzaksiya oxirida o'chadi). Bir necha marta chaqirilsa — bir marta. */
export async function tayyorla(tx: Tx, k: Kontekst, turlar: FaktTuri[]): Promise<void> {
  k.temp ??= {};
  k.tayyor ??= {};
  await Promise.all(
    turlar.map((tur) => {
      const bor = k.tayyor![tur];
      if (bor) return bor;
      const nom = `talim_fakt_${tur}_${process.pid}_${++tempRaqam}`;
      const p = (async () => {
        await tx.execute(sql`create temp table ${sql.raw(nom)} on commit drop as with ${faktCte(k, tur, true)} select * from fakt`);
        await tx.execute(sql`analyze ${sql.raw(nom)}`);
        k.temp![tur] = nom;
      })();
      k.tayyor![tur] = p;
      return p;
    }),
  );
}

export async function kontekstniOl(tx: Tx, p: { filtr: Filtr; doira: CrmDoira; hozir?: Date }): Promise<Kontekst> {
  const s = await talimSozlamasi(tx);
  if (!s.pipelineId) throw new CrmXatosi('yaroqsiz', "O'quv markazi moduli hali yoqilmagan");
  const [b] = (await tx.execute(sql`select coalesce(timezone, 'Asia/Tashkent') as tz from business limit 1`)) as unknown as { tz: string }[];
  const tz = b?.tz || 'Asia/Tashkent';
  return { s, tz, filtr: p.filtr, davr: davrniHisobla(p.filtr, tz, p.hozir), doira: p.doira };
}

/** Sana (YYYY-MM-DD) → biznes vaqt zonasidagi kun boshi (timestamptz). */
export function vaqt(k: Kontekst, sana: string): SQL {
  return sql`((${sana}::date)::timestamp at time zone ${k.tz})`;
}

const BOSH = '00000000-0000-0000-0000-000000000000';

/** Maydon qiymati (variant ID si) — maydon sozlanmagan bo'lsa NULL. */
function maydon(k: Kontekst, kalit: Parameters<typeof maydonId>[1]): SQL {
  const id = maydonId(k.s, kalit);
  return id ? sql`nullif(d.fields->>${id}, '')` : sql`null::text`;
}

/** Ko'rish doirasi + umumiy filtrlar — bitimlar to'plami (`d` alias). */
function asosShartlar(k: Kontekst): SQL {
  const q: SQL[] = [sql`d.deleted_at is null`, sql`d.pipeline_id = ${k.s.pipelineId}`];
  if (k.doira.korish === 'own') {
    const men = k.doira.seatId ?? BOSH;
    q.push(sql`(d.responsible_seat_id = ${men} or d.operator_seat_id = ${men} or d.sotuvchi_seat_id = ${men}
      or d.probniy_ustoz_seat_id = ${men} or d.asosiy_ustoz_seat_id = ${men}
      or exists (select 1 from crm_trial tt where tt.deal_id = d.id and tt.teacher_seat_id = ${men})
      or exists (select 1 from crm_group gg where gg.id = d.group_id and gg.teacher_seat_id = ${men}))`);
  }
  const f = k.filtr;
  if (f.operator) q.push(sql`d.operator_seat_id = ${f.operator}`);
  if (f.sotuvchi) q.push(sql`d.sotuvchi_seat_id = ${f.sotuvchi}`);
  if (f.ustoz) {
    q.push(sql`(d.probniy_ustoz_seat_id = ${f.ustoz} or d.asosiy_ustoz_seat_id = ${f.ustoz}
      or exists (select 1 from crm_trial tt where tt.deal_id = d.id and tt.teacher_seat_id = ${f.ustoz}))`);
  }
  if (f.kurs) q.push(sql`${maydon(k, 'kurs')} = ${f.kurs}`);
  if (f.manba) q.push(sql`${maydon(k, 'manba')} = ${f.manba}`);
  if (f.hudud) q.push(sql`${maydon(k, 'hudud')} = ${f.hudud}`);
  if (f.kampaniya) q.push(sql`coalesce(d.ad_campaign_name, d.ad_campaign_id) = ${f.kampaniya}`);
  return sql.join(q, sql` and `);
}

/** Bosqich belgisi → voronka tartibi (`belgilar.ts` → `TARTIB` bilan bir xil). */
const TARTIB_SQL = sql`case s.milestone
  when 'yangi' then 1 when 'qongiroq' then 2 when 'kotarmadi' then 2 when 'qayta_aloqa' then 2
  when 'probniy_eslatish' then 3 when 'probniy_kelishi' then 4 when 'dars_eslatish' then 5
  when 'dars_kelishi' then 6 when 'tolov_kutilmoqda' then 7 when 'tolov' then 8 end`;

/**
 * Fakt CTE (`d0` → `fakt`). Davrga bog'liq emas: davr faqat `metrikShart`da
 * qo'llanadi. Kohort rejimida ko'rib chiqiladigan bitimlar yaratilgan sanasi
 * bo'yicha oldindan toraytiriladi (tezlik uchun).
 */
export function faktCte(k: Kontekst, tur: FaktTuri = 'davr', majburiyHisob = false): SQL {
  const tayyorJadval = !majburiyHisob ? k.temp?.[tur] : undefined;
  if (tayyorJadval) return sql`fakt as (select * from ${sql.raw(tayyorJadval)})`;
  const boshi = vaqt(k, k.davr.oldinDan < k.davr.dan ? k.davr.oldinDan : k.davr.dan);
  const torayt =
    tur === 'ochiq'
      ? sql` and exists (select 1 from crm_stage so where so.id = d.stage_id and so.kind = 'open')`
      : tur === 'hammasi'
        ? sql``
        : k.filtr.rejim === 'kohort'
          ? sql` and d.created_at >= ${boshi} and d.created_at < ${vaqt(k, k.davr.oxiri)}`
          : // Faollik: davrda biror hodisasi (yaratilish, bosqich, probniy, qo'ng'iroq) bo'lgan bitimlar
            sql` and (d.created_at >= ${boshi}
              or exists (select 1 from crm_stage_history hh where hh.deal_id = d.id and hh.changed_at >= ${boshi})
              or exists (select 1 from crm_trial tt where tt.deal_id = d.id and (tt.created_at >= ${boshi} or tt.scheduled_at >= ${boshi} or tt.updated_at >= ${boshi}))
              or (d.contact_id is not null and exists (select 1 from conversation cc where cc.business_id = d.business_id and cc.contact_id = d.contact_id and cc.started_at >= ${boshi})))`;
  const yosh = maydonId(k.s, 'yosh');
  return sql`
    d0 as (
      select d.*,
        ${maydon(k, 'kurs')} as kurs, ${maydon(k, 'manba')} as manba, ${maydon(k, 'hudud')} as hudud,
        ${maydon(k, 'kasb')} as kasb, ${maydon(k, 'kunlar')} as kunlar, ${maydon(k, 'vaqt')} as vaqt,
        ${maydon(k, 'etiroz')} as etiroz,
        ${yosh ? sql`case when (d.fields->>${yosh}) ~ '^[0-9]+([.][0-9]+)?$' then (d.fields->>${yosh})::numeric end` : sql`null::numeric`} as yosh
      from deal d
      where ${asosShartlar(k)}${torayt}
    ),
    tar as (
      select h.deal_id,
        max(${TARTIB_SQL}) as max_tartib,
        min(h.changed_at) filter (where ${TARTIB_SQL} >= 3) as yozildi_h,
        min(h.changed_at) filter (where ${TARTIB_SQL} >= 5) as dars_yozildi_h,
        min(h.changed_at) filter (where ${TARTIB_SQL} >= 7) as dars_keldi_h,
        min(h.changed_at) filter (where s.milestone = 'tolov') as tolov_at,
        min(h.changed_at) filter (where s.milestone = 'kotarmadi') as kotarmadi_at,
        min(h.changed_at) filter (where h.from_stage_id is not null) as birinchi_ozgarish
      from crm_stage_history h
      join crm_stage s on s.id = h.to_stage_id
      where h.deal_id in (select id from d0)
      group by h.deal_id
    ),
    sin as (
      select t.deal_id,
        min(t.created_at) filter (where t.kind = 'probniy') as yozildi_t,
        min(t.scheduled_at) filter (where t.kind = 'probniy' and t.attended) as keldi_t,
        min(t.updated_at) filter (where t.kind = 'probniy' and t.result = 'dars_sotildi') as dars_yozildi_t,
        min(t.created_at) filter (where t.kind = 'birinchi_dars') as dars_band_t,
        min(t.scheduled_at) filter (where t.kind = 'birinchi_dars' and t.attended) as dars_keldi_t
      from crm_trial t
      where t.deal_id in (select id from d0)
      group by t.deal_id
    ),
    qng as (
      select d0.id as deal_id, min(c.started_at) as birinchi_qongiroq
      from d0
      join conversation c on c.business_id = d0.business_id and c.contact_id = d0.contact_id and c.started_at >= d0.created_at
      where d0.contact_id is not null
      group by d0.id
    ),
    yoq as (
      -- Yo'qotilgan lid: qaysi payt va KIMNING QO'LIDA (o'sha paytdagi mas'ul) rad/sifatsizga o'tdi
      select distinct on (h.deal_id) h.deal_id, h.responsible_seat_id as yoqotgan, h.changed_by as yoqotgan_user, h.changed_at as yoqotilgan_at
      from crm_stage_history h
      join crm_stage ts on ts.id = h.to_stage_id and ts.milestone in ('rad', 'sifatsiz')
      where h.deal_id in (select id from d0)
      order by h.deal_id, h.changed_at desc
    ),
    fakt as (
      select d0.id, d0.name, d0.created_at, d0.amount, d0.stage_id, d0.contact_id, d0.group_id,
        d0.stage_entered_at, d0.lost_reason_id, d0.lost_reason,
        case cs.milestone
          when 'yangi' then 1 when 'qongiroq' then 2 when 'kotarmadi' then 2 when 'qayta_aloqa' then 2
          when 'probniy_eslatish' then 3 when 'probniy_kelishi' then 4 when 'dars_eslatish' then 5
          when 'dars_kelishi' then 6 when 'tolov_kutilmoqda' then 7 when 'tolov' then 8 end as joriy_tartib,
        coalesce(yoq.yoqotgan, case when cs.milestone in ('rad', 'sifatsiz') then d0.responsible_seat_id end) as yoqotgan,
        yoq.yoqotgan_user, yoq.yoqotilgan_at,
        d0.responsible_seat_id as masul, d0.operator_seat_id as operator, d0.sotuvchi_seat_id as sotuvchi,
        d0.probniy_ustoz_seat_id as probniy_ustoz, d0.asosiy_ustoz_seat_id as asosiy_ustoz,
        d0.next_contact_at, d0.closed_at,
        d0.kurs, d0.manba, d0.hudud, d0.kasb, d0.kunlar, d0.vaqt, d0.etiroz, d0.yosh,
        coalesce(d0.ad_campaign_name, d0.ad_campaign_id) as kampaniya,
        coalesce(d0.ad_adset_name, d0.ad_adset_id) as adset,
        coalesce(d0.ad_name, d0.ad_id) as reklama,
        (d0.ad_campaign_id is not null or d0.ad_campaign_name is not null or d0.ad_id is not null or d0.ad_form_id is not null) as reklamali,
        cs.milestone as joriy, cs.kind as joriy_kind,
        coalesce(tar.max_tartib, 1) as max_tartib,
        least(tar.yozildi_h, sin.yozildi_t) as yozildi_at,
        least(sin.keldi_t, tar.dars_yozildi_h) as keldi_at,
        least(tar.dars_yozildi_h, sin.dars_yozildi_t, sin.dars_band_t) as dars_yozildi_at,
        least(sin.dars_keldi_t, tar.dars_keldi_h) as dars_keldi_at,
        tar.tolov_at,
        tar.kotarmadi_at,
        case when cs.milestone = 'rad' then coalesce(d0.closed_at, d0.updated_at) end as rad_at,
        case when cs.milestone = 'sifatsiz' then coalesce(d0.closed_at, d0.updated_at) end as sifatsiz_at,
        least(tar.birinchi_ozgarish, qng.birinchi_qongiroq) as javob_at
      from d0
      join crm_stage cs on cs.id = d0.stage_id
      left join tar on tar.deal_id = d0.id
      left join sin on sin.deal_id = d0.id
      left join qng on qng.deal_id = d0.id
      left join yoq on yoq.deal_id = d0.id
    )`;
}

// ─── Metrikalar ──────────────────────────────────────────────────────────────

/** Davrga bog'liq metrikalar: nomi → fakt ustuni (shu hodisa BIRINCHI bo'lgan vaqt). */
const HODISA_USTUNI = {
  lid: 'created_at',
  qongiroq: 'javob_at',
  kotarmadi: 'kotarmadi_at',
  yozildi: 'yozildi_at',
  keldi: 'keldi_at',
  dars_yozildi: 'dars_yozildi_at',
  dars_keldi: 'dars_keldi_at',
  tolov: 'tolov_at',
  rad: 'rad_at',
  sifatsiz: 'sifatsiz_at',
  reklamali_lid: 'created_at',
  reklamali_tolov: 'tolov_at',
  etirozli: 'created_at',
} as const;

/**
 * "Shu hodisa (istalgan vaqtda) bo'lganmi" — konversiya katagining surati
 * uchun (masalan, "kelganlardan to'lov qilganlar": keldi ∧ tolov).
 */
export function bolganmi(m: Metrika): SQL {
  if ((HOLAT_METRIKALARI as readonly string[]).includes(m)) return sql`true`;
  const kalit = m as keyof typeof HODISA_USTUNI;
  const qoshimcha = kalit.startsWith('reklamali') ? sql` and f.reklamali` : kalit === 'etirozli' ? sql` and f.etiroz is not null` : sql``;
  return sql`(${sql.raw(`f.${HODISA_USTUNI[kalit]}`)} is not null${qoshimcha})`;
}

/** Davrga bog'liq bo'lmagan (hozirgi holat) metrikalar. */
const HOLAT_METRIKALARI = ['kechikkan', 'ochiq', 'bugun_qongiroq', 'bugun_probniy', 'bugun_dars', 'probniy_eslatish', 'dars_eslatish'] as const;

export const METRIKALAR = [
  'lid',
  'qongiroq',
  'kotarmadi',
  'yozildi',
  'keldi',
  'dars_yozildi',
  'dars_keldi',
  'tolov',
  'rad',
  'sifatsiz',
  'reklamali_lid',
  'reklamali_tolov',
  'etirozli',
  ...HOLAT_METRIKALARI,
] as const satisfies readonly (keyof typeof HODISA_USTUNI | (typeof HOLAT_METRIKALARI)[number])[];
export type Metrika = (typeof METRIKALAR)[number];

/** Bugungi kun chegaralari (biznes vaqt zonasida). */
function bugunChegara(k: Kontekst): { boshi: SQL; oxiri: SQL } {
  const b = bugungiSana(k.tz);
  return { boshi: vaqt(k, b), oxiri: vaqt(k, kunQosh(b, 1)) };
}

/**
 * Metrika sharti (`fakt` qatori uchun). `oldingi` — taqqoslash davri.
 * BU FUNKSIYA — raqam va drill-down o'rtasidagi kelishuv: ikkalasi ham
 * aynan shu shartdan foydalanadi.
 */
export function metrikShart(k: Kontekst, m: Metrika, oldingi = false): SQL {
  const A = vaqt(k, oldingi ? k.davr.oldinDan : k.davr.dan);
  const B = vaqt(k, oldingi ? k.davr.oldinOxiri : k.davr.oxiri);
  if ((HOLAT_METRIKALARI as readonly string[]).includes(m)) {
    const { boshi, oxiri } = bugunChegara(k);
    switch (m as (typeof HOLAT_METRIKALARI)[number]) {
      case 'kechikkan':
        return sql`(f.joriy_kind = 'open' and f.next_contact_at is not null and f.next_contact_at < now())`;
      case 'ochiq':
        return sql`(f.joriy_kind = 'open')`;
      case 'bugun_qongiroq':
        return sql`(f.joriy_kind = 'open' and f.joriy in ('yangi', 'qongiroq', 'kotarmadi', 'qayta_aloqa')
          and (f.next_contact_at is null or f.next_contact_at < ${oxiri}))`;
      case 'probniy_eslatish':
        return sql`(f.joriy = 'probniy_eslatish')`;
      case 'bugun_probniy':
        return sql`(f.joriy_kind = 'open' and exists (select 1 from crm_trial t where t.deal_id = f.id and t.kind = 'probniy'
          and t.scheduled_at >= ${boshi} and t.scheduled_at < ${oxiri}))`;
      case 'dars_eslatish':
        return sql`(f.joriy = 'dars_eslatish')`;
      case 'bugun_dars':
        return sql`(f.joriy_kind = 'open' and (f.joriy = 'dars_kelishi' or exists (select 1 from crm_trial t where t.deal_id = f.id
          and t.kind = 'birinchi_dars' and t.scheduled_at >= ${boshi} and t.scheduled_at < ${oxiri})))`;
      default:
        break;
    }
  }
  const kalit = m as keyof typeof HODISA_USTUNI;
  const ustun = sql.raw(`f.${HODISA_USTUNI[kalit]}`);
  const qoshimcha = kalit.startsWith('reklamali') ? sql` and f.reklamali` : kalit === 'etirozli' ? sql` and f.etiroz is not null` : sql``;
  if (k.filtr.rejim === 'kohort' || kalit === 'lid' || kalit === 'reklamali_lid' || kalit === 'etirozli') {
    return sql`(f.created_at >= ${A} and f.created_at < ${B} and ${ustun} is not null${qoshimcha})`;
  }
  return sql`(${ustun} >= ${A} and ${ustun} < ${B}${qoshimcha})`;
}

/** `count(*) filter (where …)` — metrika soni. */
export function sana(k: Kontekst, m: Metrika, oldingi = false): SQL {
  return sql`count(*) filter (where ${metrikShart(k, m, oldingi)})::int`;
}

// ─── Kesimlar (jadval qatorlari, pivot o'qlari, drill-down) ──────────────────

export const KESIMLAR = [
  'operator',
  'sotuvchi',
  'probniy_ustoz',
  'asosiy_ustoz',
  'masul',
  'kurs',
  'manba',
  'holat',
  'hudud',
  'kasb',
  'yosh_guruhi',
  'kunlar',
  'vaqt',
  'etiroz',
  'kampaniya',
  'adset',
  'reklama',
  'guruh',
  'kun',
  'hafta',
  'oy',
] as const;
export type Kesim = (typeof KESIMLAR)[number];

export function kesimIfodasi(k: Kontekst, kesim: Kesim): SQL {
  switch (kesim) {
    case 'holat':
      return sql`f.stage_id::text`;
    case 'guruh':
      return sql`f.group_id::text`;
    case 'yosh_guruhi':
      return sql.raw(
        `case ${YOSH_GURUHLARI.map((g) => `when f.yosh between ${g.min} and ${g.max} + 0.999 then '${g.kod}'`).join(' ')} end`,
      );
    case 'kun':
      return sql`to_char(f.created_at at time zone ${k.tz}, 'YYYY-MM-DD')`;
    case 'hafta':
      return sql`to_char(date_trunc('week', f.created_at at time zone ${k.tz}), 'YYYY-MM-DD')`;
    case 'oy':
      return sql`to_char(f.created_at at time zone ${k.tz}, 'YYYY-MM')`;
    default:
      return sql.raw(`f.${kesim}::text`);
  }
}

/** Kesim qiymati sharti — drill-down uchun. `null` qiymat = "ko'rsatilmagan". */
export function kesimSharti(k: Kontekst, kesim: Kesim, qiymat: string | null): SQL {
  const e = kesimIfodasi(k, kesim);
  return qiymat === null ? sql`(${e}) is null` : sql`(${e}) = ${qiymat}`;
}

export type Qator = Record<string, unknown>;

export async function sorov<T = Qator>(tx: Tx, q: SQL): Promise<T[]> {
  return (await tx.execute(q)) as unknown as T[];
}
