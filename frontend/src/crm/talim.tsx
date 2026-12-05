import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { useCrm, type CrmHolat, type Maydon } from './malumot';

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * O'QUV MARKAZI MODULI — umumiy tiplar, so'rovlar va nom aniqlovchilar
 * ═══════════════════════════════════════════════════════════════════════════
 * Backend: `backend/src/crm/talim/*`, marshrutlar `routes/crm-talim.ts`.
 */

export type XodimRoli = 'operator' | 'sotuvchi' | 'ustoz';
export type Rol = 'operator' | 'sotuvchi' | 'probniy_ustoz' | 'asosiy_ustoz';
export type MaydonKaliti = 'yosh' | 'kasb' | 'hudud' | 'manba' | 'kurs' | 'kunlar' | 'vaqt' | 'etiroz';

export interface TalimXodim {
  id: string;
  name: string;
  roles: XodimRoli[];
  isActive: boolean;
}

export interface GuruhQisqa {
  id: string;
  name: string;
  course: string | null;
  days: string | null;
  time: string | null;
  startDate: string | null;
  status: string;
  teacherSeatId: string | null;
  branchId?: string | null;
  room?: number | null;
}

export interface Filial {
  id: string;
  name: string;
  shortName: string;
  rooms: number;
  sort: number;
}

export interface TalimHolat {
  yoqilgan: boolean;
  rahbar: boolean;
  seatId: string | null;
  sozlama: {
    pipelineId: string | null;
    maydonlar: Partial<Record<MaydonKaliti, string>>;
    kunlik: { yoqilgan: boolean; soat: string; oxirgi: string | null };
    valyuta: string;
    meta: { adAccountId: string | null; oxirgiSinxron: string | null; xato: string | null; tokenNiqobi: string | null } | null;
  };
  xodimlar: TalimXodim[];
  guruhlar: GuruhQisqa[];
  filiallar: Filial[];
}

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
  'kechikkan',
  'ochiq',
  'bugun_qongiroq',
  'bugun_probniy',
  'bugun_dars',
  'probniy_eslatish',
  'dars_eslatish',
] as const;
export type Metrika = (typeof METRIKALAR)[number];

export const METRIKA_NOMI: Record<Metrika, string> = {
  lid: 'Lidlar',
  qongiroq: "Qo'ng'iroq qilinganlar",
  kotarmadi: "Ko'tarmaganlar",
  yozildi: 'Probniyga yozilganlar',
  keldi: 'Probniyga kelganlar',
  dars_yozildi: '1-darsga yozilganlar',
  dars_keldi: '1-darsga kelganlar',
  tolov: "To'lov qilganlar",
  rad: 'Rad etganlar',
  sifatsiz: 'Sifatsiz lidlar',
  reklamali_lid: 'Reklamadan kelgan lidlar',
  reklamali_tolov: "Reklamadan kelib to'laganlar",
  etirozli: "E'tirozi bor lidlar",
  kechikkan: "Muddati o'tgan qayta aloqalar",
  ochiq: 'Ochiq lidlar',
  bugun_qongiroq: "Bugun qo'ng'iroq qilish kerak",
  bugun_probniy: 'Bugun probniyga keladi',
  bugun_dars: 'Darsga kelishi kerak',
  probniy_eslatish: 'Probniyni eslatish kerak',
  dars_eslatish: 'Darsni eslatish kerak',
};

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

export const KESIM_NOMI: Record<Kesim, string> = {
  operator: 'Operator',
  sotuvchi: 'Sotuvchi',
  probniy_ustoz: 'Probniy ustoz',
  asosiy_ustoz: 'Asosiy ustoz',
  masul: "Hozirgi mas'ul",
  kurs: 'Kurs',
  manba: 'Manba',
  holat: 'Holat',
  hudud: 'Hudud',
  kasb: 'Kasb',
  yosh_guruhi: 'Yosh guruhi',
  kunlar: "O'qish kunlari",
  vaqt: "O'qish vaqti",
  etiroz: "E'tiroz",
  kampaniya: 'Kampaniya',
  adset: 'Adset',
  reklama: 'Reklama (ad)',
  guruh: 'Guruh',
  kun: 'Kun',
  hafta: 'Hafta',
  oy: 'Oy',
};

const SEAT_KESIMLARI: Kesim[] = ['operator', 'sotuvchi', 'probniy_ustoz', 'asosiy_ustoz', 'masul'];
const MAYDON_KESIMLARI: Partial<Record<Kesim, MaydonKaliti>> = {
  kurs: 'kurs',
  manba: 'manba',
  hudud: 'hudud',
  kasb: 'kasb',
  kunlar: 'kunlar',
  vaqt: 'vaqt',
  etiroz: 'etiroz',
};

export interface Filtr {
  davr: 'bugun' | 'kecha' | 'hafta' | 'oy' | 'otgan_oy' | 'ixtiyoriy';
  dan?: string;
  gacha?: string;
  rejim: 'kohort' | 'faollik';
  kurs?: string;
  operator?: string;
  sotuvchi?: string;
  ustoz?: string;
  manba?: string;
  kampaniya?: string;
  hudud?: string;
  /** CJM: shu kundan ko'p bir joyda turgan ochiq lid — "qotgan". */
  qotish?: string;
}

export const FILTR_KALITLARI = ['davr', 'dan', 'gacha', 'rejim', 'kurs', 'operator', 'sotuvchi', 'ustoz', 'manba', 'kampaniya', 'hudud', 'qotish'] as const;

export function filtrQs(f: Filtr): string {
  const p = new URLSearchParams();
  for (const k of FILTR_KALITLARI) {
    const v = f[k];
    if (v) p.set(k, v);
  }
  return p.toString();
}

export interface Karta {
  qiymat: number | null;
  oldingi: number | null;
  ozgarish: number | null;
}

export interface Hisobot {
  davr: { dan: string; oxiri: string; oldinDan: string; oldinOxiri: string };
  rejim: 'kohort' | 'faollik';
  tz: string;
  kpi: {
    yangiLidlar: Karta;
    probniygaYozilgan: Karta;
    probniygaKelgan: Karta;
    tolovQilgan: Karta;
    lidTolov: Karta;
    probniyTolov: Karta;
    kechikkan: Karta;
    cpl: Karta;
    cac: Karta;
    boshOrinlar: Karta;
    sarf: { joriy: number; oldingi: number; valyuta: string } | null;
    drill: Record<string, Metrika>;
  };
  voronka: {
    asosiy: { stageId: string; nomi: string; rang: string; tartib: number; soni: number; konversiya: number | null; ortachaSoat: number | null; drill: DrillSorov }[];
    yon: { stageId: string; nomi: string; rang: string; milestone: string; soni: number; ortachaSoat: number | null }[];
    rejim: 'kohort' | 'faollik';
  };
  xodimlar: {
    operatorlar: {
      seatId: string | null;
      lid: number;
      qongiroq: number;
      kotarmadi: number;
      yozildi: number;
      keldi: number;
      tolov: number;
      konversiya: number | null;
      tashrifKonversiya: number | null;
      javobDaq: number | null;
      kechikkan: number;
      rad: number;
      radSof: number;
      sifatsiz: number;
      topEtiroz: string | null;
    }[];
    sotuvchilar: {
      seatId: string | null;
      keldi: number;
      darsYozildi: number;
      darsKeldi: number;
      tolov: number;
      konversiya: number | null;
      probniyKonversiya: number | null;
      rad: number;
      topEtiroz: string | null;
    }[];
  };
  ustozlar: {
    probniy: { seatId: string | null; yozildi: number; keldi: number; darsSotildi: number; tolov: number; tolovFoiz: number | null; darsYoqmadi: number }[];
    asosiy: { seatId: string | null; darsYozildi: number; darsKeldi: number; tolov: number; konversiya: number | null; guruhlar: number; oquvchilar: number; toldirish: number | null }[];
    darsYoqmadiVarianti: string | null;
  };
  manbalar: {
    manbalar: ManbaQator[];
    kampaniyalar: ManbaQator[];
    adsetlar: ManbaQator[];
    reklamalar: ManbaQator[];
    engSamarali: string | null;
    engSamarasiz: string | null;
    valyuta: string;
  };
  etirozlar: {
    jami: number;
    qatorlar: { kalit: string; soni: number; foiz: number | null }[];
    kursBoyicha: { kalit: string; kesim: string | null; soni: number }[];
    operatorBoyicha: { kalit: string; kesim: string | null; soni: number }[];
  };
  guruhlar: { qatorlar: GuruhQator[]; ochishKerak: { kurs: string | null; kunlar: string | null; soat: string | null; soni: number }[] };
  bugungi: { seatId: string | null; qongiroq: number; probniyEslatish: number; bugunProbniy: number; darsEslatish: number; bugunDars: number; kechikkan: number }[];
}

export interface ManbaQator {
  kalit: string | null;
  lid: number;
  yozildi: number;
  keldi: number;
  tolov: number;
  konversiya: number | null;
  sarf: number | null;
  cpl: number | null;
  cac: number | null;
}

export interface GuruhQator {
  id: string;
  nomi: string;
  course: string | null;
  teacherSeatId: string | null;
  days: string | null;
  time: string | null;
  startDate: string | null;
  capacity: number;
  yozilgan: number;
  qiziqqan: number;
  boshOrin: number;
  status: string;
  holat: 'rejada' | 'qabul_ochiq' | 'kam_qoldi' | 'toldi' | 'boshlandi' | 'yopildi' | 'bekor';
  responsibleSeatId: string | null;
  note: string | null;
  branchId: string | null;
  room: number | null;
  audience: string | null;
  dars: string | null;
  probniy: string | null;
  yettiKunda: boolean;
}

export const GURUH_HOLATI_NOMI: Record<GuruhQator['holat'], string> = {
  rejada: 'Rejada',
  qabul_ochiq: 'Qabul ochiq',
  kam_qoldi: 'Kam qoldi',
  toldi: "To'ldi",
  boshlandi: 'Boshlandi',
  yopildi: 'Yopildi',
  bekor: "Bekor / ko'chirildi",
};

export interface DrillSorov {
  metrika: Metrika;
  oldingi?: boolean;
  kesimlar?: Partial<Record<Kesim, string | null>>;
  tartib?: number;
  stageId?: string;
  vaShart?: Metrika;
  guruh?: { id: string; tur: 'yozilgan' | 'qiziqqan' };
  cjm?: { qadam: number; tur: CjmTuri; seat?: string | null; sabab?: string | null };
  limit?: number;
}

export interface DrillLid {
  id: string;
  name: string;
  createdAt: string;
  stageId: string;
  masul: string | null;
  operator: string | null;
  sotuvchi: string | null;
  probniyUstoz: string | null;
  asosiyUstoz: string | null;
  kurs: string | null;
  manba: string | null;
  etiroz: string | null;
  kampaniya: string | null;
  nextContactAt: string | null;
  tolovAt: string | null;
  amount: number | null;
  contactName: string | null;
  contactPhone: string | null;
}

export interface PivotSozlama {
  qator: Kesim;
  ustun?: Kesim | null;
  korsatkich: { tur: 'soni' | 'konversiya' | 'summa' | 'ortacha'; metrika: Metrika; maxraj?: Metrika; qiymat?: 'summa' | 'yosh' };
}

export interface PivotNatija {
  katak: { qator: string | null; ustun: string | null; qiymat: number | null; surat: number | null; maxraj: number | null }[];
  sozlama: PivotSozlama;
}

export const PROBNIY_NATIJA_NOMI: Record<string, string> = {
  dars_sotildi: '1-dars sotildi',
  kurs_sotildi: 'Kurs sotildi',
  oylab_koradi: "O'ylab ko'radi",
  rad: 'Rad etdi',
};

// ─── Holat (modul sozlamasi) ─────────────────────────────────────────────────

export function useTalimHolat() {
  const { base } = useCrm();
  const [holat, setHolat] = useState<TalimHolat | null>(null);
  const [xato, setXato] = useState<string | null>(null);
  const yukla = useCallback(async () => {
    try {
      setHolat(await api.get<TalimHolat>(`${base}/talim/holat`));
      setXato(null);
    } catch (e) {
      setXato(e instanceof ApiError ? e.message : String(e));
    }
  }, [base]);
  useEffect(() => {
    void yukla();
  }, [yukla]);
  return { holat, xato, yukla };
}

// ─── Nom aniqlovchilar ───────────────────────────────────────────────────────

export interface Nomlar {
  seat: (id: string | null | undefined) => string;
  variant: (kalit: MaydonKaliti, id: string | null | undefined) => string;
  bosqich: (id: string | null | undefined) => string;
  guruh: (id: string | null | undefined) => string;
  kesim: (k: Kesim, qiymat: string | null) => string;
  maydon: (kalit: MaydonKaliti) => Maydon | undefined;
}

export function nomlarYasa(crm: CrmHolat, seatlar: { id: string; displayName: string }[], th: TalimHolat | null, t: (s: string) => string): Nomlar {
  const seatMap = new Map(seatlar.map((s) => [s.id, s.displayName]));
  for (const x of th?.xodimlar ?? []) if (!seatMap.has(x.id)) seatMap.set(x.id, x.name);
  const maydon = (kalit: MaydonKaliti) => {
    const id = th?.sozlama.maydonlar[kalit];
    return id ? crm.fields.find((f) => f.id === id) : undefined;
  };
  const bosqichlar = new Map(crm.pipelines.flatMap((p) => p.stages.map((s) => [s.id, s.name] as const)));
  const guruhlar = new Map((th?.guruhlar ?? []).map((g) => [g.id, g.name]));
  const seat = (id: string | null | undefined) => (id ? (seatMap.get(id) ?? t("O'chirilgan xodim")) : t('Biriktirilmagan'));
  const variant = (kalit: MaydonKaliti, id: string | null | undefined) => {
    if (!id) return t("Ko'rsatilmagan");
    return maydon(kalit)?.options.find((o) => o.id === id)?.label ?? id;
  };
  return {
    seat,
    variant,
    maydon,
    bosqich: (id) => (id ? (bosqichlar.get(id) ?? '—') : '—'),
    guruh: (id) => (id ? (guruhlar.get(id) ?? '—') : t('Guruhsiz')),
    kesim: (k, q) => {
      if (SEAT_KESIMLARI.includes(k)) return seat(q);
      const mk = MAYDON_KESIMLARI[k];
      if (mk) return variant(mk, q);
      if (k === 'holat') return q ? (bosqichlar.get(q) ?? q) : '—';
      if (k === 'guruh') return q ? (guruhlar.get(q) ?? q) : t('Guruhsiz');
      return q ?? t("Ko'rsatilmagan");
    },
  };
}

// ─── Formatlash ──────────────────────────────────────────────────────────────

export function sonFmt(v: number | null | undefined, kasr = 0): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return v.toLocaleString('ru-RU', { maximumFractionDigits: kasr, minimumFractionDigits: 0 }).replace(/ /g, ' ');
}

export function foizFmt(v: number | null | undefined): string {
  return v === null || v === undefined ? '—' : `${sonFmt(v, 1)}%`;
}

export function pulFmt(v: number | null | undefined, valyuta: string): string {
  if (v === null || v === undefined) return '—';
  return `${sonFmt(v, 2)} ${valyuta}`;
}

/** Soatlarni o'qiladigan qilib: 0.5 → "30 daq", 26 → "1 kun 2 soat". */
export function davomiylik(soat: number | null | undefined, t: (s: string, q?: Record<string, string | number>) => string): string {
  if (soat === null || soat === undefined) return '—';
  if (soat < 1) return t('{n} daq', { n: Math.max(1, Math.round(soat * 60)) });
  if (soat < 48) return t('{n} soat', { n: Math.round(soat * 10) / 10 });
  return t('{n} kun', { n: Math.round((soat / 24) * 10) / 10 });
}

export function daqiqaFmt(daq: number | null | undefined, t: (s: string, q?: Record<string, string | number>) => string): string {
  if (daq === null || daq === undefined) return '—';
  return davomiylik(daq / 60, t);
}

/** `<input type="datetime-local">` qiymati ↔ ISO. */
export function mahalliyKiritma(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function isoDan(kiritma: string): string | null {
  if (!kiritma) return null;
  const d = new Date(kiritma);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

// ─── Dars jadvali (backend `belgilar.ts` bilan bir xil) ──────────────────────

export const DARS_SLOTLARI = [
  { boshi: '08:30', oxiri: '10:00' },
  { boshi: '10:00', oxiri: '11:30' },
  { boshi: '14:00', oxiri: '15:30' },
  { boshi: '15:30', oxiri: '17:00' },
  { boshi: '17:00', oxiri: '18:30' },
  { boshi: '18:30', oxiri: '20:00' },
] as const;
export const slotNomi = (i: number): string => `${DARS_SLOTLARI[i]!.boshi} - ${DARS_SLOTLARI[i]!.oxiri}`;

export type KunGuruhi = 'dcj' | 'spsh';
export const KUN_GURUHLARI: { kod: KunGuruhi; nomi: string }[] = [
  { kod: 'dcj', nomi: 'Dush / Chor / Jum' },
  { kod: 'spsh', nomi: 'Sesh / Pay / Shan' },
];

export function kunGuruhi(label: string | null | undefined): KunGuruhi | null {
  if (!label) return null;
  const l = label.toLowerCase();
  if (/dush|chor|jum|\btoq\b/.test(l)) return 'dcj';
  if (/sesh|pay|shan|\bjuft\b/.test(l)) return 'spsh';
  return null;
}

export function slotIndeksi(label: string | null | undefined): number | null {
  const m = label?.match(/(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const v = `${m[1]!.padStart(2, '0')}:${m[2]}`;
  const i = DARS_SLOTLARI.findIndex((x) => x.boshi === v);
  return i < 0 ? null : i;
}

export interface JadvalBlok {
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
  rang: 'rejada' | 'teng' | 'kam' | 'kop' | 'bosh';
}

export interface DarsJadvali {
  filiallar: Filial[];
  filial: Filial | null;
  oy: string;
  bugun: string;
  slotlar: string[];
  bloklar: JadvalBlok[];
  rejada: { groupId: string; sana: string; qoldi: number; kun: string; vaqt: string; xona: number | null; kurs: string | null; kimga: string | null; ustoz: string | null }[];
  joylashmagan: { groupId: string; nomi: string; sabab: string }[];
  jami: {
    kunlar: Record<KunGuruhi, Record<string, { r: number; f: number }>>;
    xonalar: Record<string, { r: number; f: number; foiz: number | null }>;
    umumiy: { r: number; f: number; foiz: number | null };
  } | null;
}

/** "2026-12-15" → "15.12.2026". */
export function sanaDMY(iso: string | null | undefined): string {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}.${m}.${y}`;
}

// ─── Mijoz yo'li (CJM) ───────────────────────────────────────────────────────

export const CJM_QADAMLARI: { tartib: number; nomi: string; egasi: string | null }[] = [
  { tartib: 1, nomi: 'Lid tushdi', egasi: 'Operator' },
  { tartib: 2, nomi: "Bog'lanish (qo'ng'iroq)", egasi: 'Operator' },
  { tartib: 3, nomi: 'Tashrif / probniyga yozildi', egasi: 'Operator' },
  { tartib: 4, nomi: 'Probniyga kelishi kerak', egasi: 'Operator' },
  { tartib: 5, nomi: '1-dars sotildi', egasi: 'Sotuvchi · probniy ustoz' },
  { tartib: 6, nomi: '1-darsga kelishi kerak', egasi: 'Sotuvchi' },
  { tartib: 7, nomi: "Kurs sotildi — to'lov kutilmoqda", egasi: 'Asosiy ustoz · sotuvchi' },
  { tartib: 8, nomi: "To'lov qildi", egasi: null },
];

export type CjmTuri = 'yetdi' | 'otdi' | 'turibdi' | 'qotgan' | 'yoqotildi' | 'rad' | 'sifatsiz' | 'yutdi';

export interface MijozYoli {
  qotishKun: number;
  qadamlar: {
    qadam: number;
    yetdi: number;
    otdi: number;
    otishFoizi: number | null;
    turibdi: number;
    qotgan: number;
    turibdiKun: number | null;
    yoqotildi: number;
    rad: number;
    sifatsiz: number;
    yutdi: number;
    yoqotishFoizi: number | null;
  }[];
  kim: { seatId: string | null; qadam: number; yoqotildi: number; rad: number; sifatsiz: number; turibdi: number; qotgan: number }[];
  sabablar: { qadam: number; sabab: string | null; soni: number }[];
  etirozlar: { qadam: number; etiroz: string; soni: number }[];
  engKopYoqotish: number | null;
  engKopQotgan: number | null;
}

export interface LidYoli {
  qadamlar: { sana: string; bosqich: string | null; tur: string | null; milestone: string | null; rang: string | null; masul: string | null; kim: string | null; turdiSoat: number | null; hozir: boolean }[];
  sinovlar: { kind: string; sana: string; keldi: boolean | null; natija: string | null; ustoz: string | null }[];
}
