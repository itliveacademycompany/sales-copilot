/**
 * ═══════════════════════════════════════════════════════════════════════════
 * O'QUV MARKAZI — o'zgarmas belgilar (rollar, bosqich belgilari, shablon)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Jarayon (Ravshan, 2026-12-04):
 *   1. lid tushadi;
 *   2. call operator bog'lanadi va TASHRIFNI sotadi (1-mas'ul);
 *   3. sotuvchi taqdimot qilib PROBNIYNI sotadi (2-mas'ul);
 *   4. probniy ustoz 20 daqiqa individual shug'ullanib 1-DARSNI sotadi;
 *   5. asosiy ustoz KURSNI sotadi;
 *   6. to'lov.
 * Oraliqda qaytishlar: ko'tarmadi, keyinroq/o'ylab ko'radi (qayta aloqa),
 * sifatsiz lid, rad.
 *
 * Hisobotlar bosqich NOMIGA emas, `milestone` belgisiga tayanadi: rahbar
 * bosqichni qayta nomlasa ham raqamlar to'g'ri qoladi.
 */

export const ROLLAR = ['operator', 'sotuvchi', 'probniy_ustoz', 'asosiy_ustoz'] as const;
export type Rol = (typeof ROLLAR)[number];

/** Xodim (seat) vazifalari — `seat.crm_roles`. Ustoz probniy ham, asosiy ham bo'lishi mumkin. */
export const XODIM_ROLLARI = ['operator', 'sotuvchi', 'ustoz'] as const;
export type XodimRoli = (typeof XODIM_ROLLARI)[number];

export const BELGILAR = [
  'yangi',
  'qongiroq',
  'kotarmadi',
  'qayta_aloqa',
  'probniy_eslatish',
  'probniy_kelishi',
  'dars_eslatish',
  'dars_kelishi',
  'tolov_kutilmoqda',
  'tolov',
  'rad',
  'sifatsiz',
] as const;
export type Belgi = (typeof BELGILAR)[number];

/**
 * Voronka tartibi ("shu bosqichga yoki undan keyingisiga yetdi"). Ko'tarmadi
 * va qayta aloqa — qo'ng'iroq bosqichi darajasida (yon yo'l); rad va sifatsiz —
 * tartibdan tashqarida (yakuniy salbiy).
 */
export const TARTIB: Record<Belgi, number | null> = {
  yangi: 1,
  qongiroq: 2,
  kotarmadi: 2,
  qayta_aloqa: 2,
  probniy_eslatish: 3,
  probniy_kelishi: 4,
  dars_eslatish: 5,
  dars_kelishi: 6,
  tolov_kutilmoqda: 7,
  tolov: 8,
  rad: null,
  sifatsiz: null,
};

export interface ShablonBosqich {
  name: string;
  kind: 'open' | 'won' | 'lost';
  role: Rol | null;
  milestone: Belgi;
  color: string;
}

/** "O'quv markazi" voronkasi — vazifadagi holatlar + jarayon qaytishlari. */
export const TALIM_BOSQICHLARI: ShablonBosqich[] = [
  { name: 'Yangi lid', kind: 'open', role: 'operator', milestone: 'yangi', color: '#8ab4f8' },
  { name: 'Telefon qilish kerak', kind: 'open', role: 'operator', milestone: 'qongiroq', color: '#9fc5e8' },
  { name: "Ko'tarmadi", kind: 'open', role: 'operator', milestone: 'kotarmadi', color: '#f6c28b' },
  { name: 'Qayta aloqa', kind: 'open', role: 'operator', milestone: 'qayta_aloqa', color: '#ffd59e' },
  { name: 'Probniyni eslatish kerak', kind: 'open', role: 'operator', milestone: 'probniy_eslatish', color: '#b4a7d6' },
  { name: 'Probniyga kelishi kerak', kind: 'open', role: 'operator', milestone: 'probniy_kelishi', color: '#a4c2f4' },
  { name: 'Darsni eslatish kerak', kind: 'open', role: 'sotuvchi', milestone: 'dars_eslatish', color: '#a2d9ce' },
  { name: 'Darsga kelishi kerak', kind: 'open', role: 'sotuvchi', milestone: 'dars_kelishi', color: '#b6d7a8' },
  { name: "To'lov qilishi kerak", kind: 'open', role: 'sotuvchi', milestone: 'tolov_kutilmoqda', color: '#d9ead3' },
  { name: "To'lov qildi", kind: 'won', role: null, milestone: 'tolov', color: '#b7e4c7' },
  { name: 'Rad qildi', kind: 'lost', role: null, milestone: 'rad', color: '#ffadad' },
  { name: 'Sifatsiz lid', kind: 'lost', role: null, milestone: 'sifatsiz', color: '#e6b8af' },
];

/** O'qish vaqtlari: 08:00–20:00, 30 daqiqalik qadam. */
export const OQISH_VAQTLARI: string[] = (() => {
  const r: string[] = [];
  for (let m = 8 * 60; m <= 20 * 60; m += 30) r.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  return r;
})();

/**
 * Hisobot maydonlari. `code` — CRM maydon kodi (`crm_field.code`): mavjud
 * bo'lsa qayta ishlatiladi (variantlari to'ldiriladi), yo'q bo'lsa yaratiladi.
 * `kalit` — hisobotdagi nomi; maydon ID si sozlamada shu kalit bilan saqlanadi.
 */
export const TALIM_MAYDONLARI = [
  { kalit: 'yosh', code: 'yosh', label: 'Yosh', type: 'number', options: [] as string[] },
  {
    kalit: 'kasb',
    code: 'kasb',
    label: 'Kasbi',
    type: 'select',
    options: ["O'quvchi", 'Talaba', 'Ishchi', 'Bekorchi', 'Tadbirkor', 'Boshqa'],
  },
  {
    kalit: 'hudud',
    code: 'hudud',
    label: 'Yashash joyi',
    type: 'select',
    options: ['Sirdaryo', 'Guliston', 'Jizzax', 'Boyovut', 'Boshqa'],
  },
  {
    kalit: 'manba',
    code: 'source',
    label: 'Qayerdan bildi',
    type: 'select',
    options: [
      'Call-Center',
      'Banner',
      'Ijtimoiy tarmoq',
      'Tavsiya',
      "Eski o'quvchi",
      'Flayer',
      'Target',
      'Telegram',
      'Instagram',
      "Do'st taklifi",
    ],
  },
  {
    kalit: 'kurs',
    code: 'kurs',
    label: 'Kurs',
    type: 'select',
    options: [
      'Dasturlash',
      'Kiberxavfsizlik',
      'IT kids junior (6–8)',
      'IT kids middle (9–11)',
      'Kompyuter savodxonligi',
      "Sun'iy intellekt",
      'Vibe coding',
    ],
  },
  { kalit: 'kunlar', code: 'oqish_kunlari', label: "O'qish kunlari", type: 'select', options: ['Dush / Chor / Jum', 'Sesh / Pay / Shan'] },
  { kalit: 'vaqt', code: 'oqish_vaqti', label: "O'qish vaqti", type: 'select', options: OQISH_VAQTLARI },
  {
    kalit: 'etiroz',
    code: 'etiroz',
    label: "E'tiroz sababi",
    type: 'select',
    options: ['Qimmat', 'Masofa uzoq', 'Internet sekin', 'Eplash qiyin', 'Dars yoqmadi', 'Keyinroq o‘qiyman'],
  },
] as const;

export type MaydonKaliti = (typeof TALIM_MAYDONLARI)[number]['kalit'];
export const MAYDON_GURUHI = "O'quv markazi";

/** Probniy / 1-dars natijalari. */
export const PROBNIY_NATIJALARI = ['dars_sotildi', 'oylab_koradi', 'rad'] as const;
export const DARS_NATIJALARI = ['kurs_sotildi', 'oylab_koradi', 'rad'] as const;

/**
 * Guruh holati: qo'lda qo'yiladiganlar; "Kam qoldi"/"To'ldi" — avtomatik.
 * `yopildi` va `bekor` — guruh tugagan: dars jadvalida blok bo'shaydi.
 */
export const GURUH_HOLATLARI = ['rejada', 'qabul_ochiq', 'boshlandi', 'yopildi', 'bekor'] as const;
export type GuruhHolati = (typeof GURUH_HOLATLARI)[number] | 'kam_qoldi' | 'toldi';
export const YOPIQ_HOLATLAR = ['yopildi', 'bekor'] as const;

/**
 * Samarali holat: yopilgan/bekor qilingan va boshlangan o'zgarmaydi; ochilish
 * sanasi yetib kelgan guruh — "Boshlandi"; aks holda sig'im to'lsa — "To'ldi",
 * bo'sh o'rin ≤ 2 bo'lsa — "Kam qoldi".
 */
export function samaraliHolat(status: string, sigim: number, yozilgan: number, sanaYetdi = false): GuruhHolati {
  if (status === 'boshlandi' || status === 'bekor' || status === 'yopildi') return status;
  if (sanaYetdi) return 'boshlandi';
  const bosh = sigim - yozilgan;
  if (bosh <= 0) return 'toldi';
  if (bosh <= 2) return 'kam_qoldi';
  return status === 'qabul_ochiq' ? 'qabul_ochiq' : 'rejada';
}

/** Yosh guruhlari (pivot uchun). */
export const YOSH_GURUHLARI: { kod: string; min: number; max: number }[] = [
  { kod: '6–8', min: 0, max: 8 },
  { kod: '9–11', min: 9, max: 11 },
  { kod: '12–15', min: 12, max: 15 },
  { kod: '16–18', min: 16, max: 18 },
  { kod: '19–24', min: 19, max: 24 },
  { kod: '25–34', min: 25, max: 34 },
  { kod: '35+', min: 35, max: 200 },
];

// ─── Dars jadvali ────────────────────────────────────────────────────────────

/** Dars jadvalidagi 6 ta vaqt sloti (boshlanishi "O'qish vaqti" variantiga mos). */
export const DARS_SLOTLARI = [
  { boshi: '08:30', oxiri: '10:00' },
  { boshi: '10:00', oxiri: '11:30' },
  { boshi: '14:00', oxiri: '15:30' },
  { boshi: '15:30', oxiri: '17:00' },
  { boshi: '17:00', oxiri: '18:30' },
  { boshi: '18:30', oxiri: '20:00' },
] as const;
export const slotNomi = (i: number): string => `${DARS_SLOTLARI[i]!.boshi} - ${DARS_SLOTLARI[i]!.oxiri}`;

/** Kun guruhlari: Dush/Chor/Jum (toq) va Sesh/Pay/Shan (juft). */
export const KUN_GURUHLARI = [
  { kod: 'dcj', nomi: 'Dush / Chor / Jum' },
  { kod: 'spsh', nomi: 'Sesh / Pay / Shan' },
] as const;
export type KunGuruhi = (typeof KUN_GURUHLARI)[number]['kod'];

/** "O'qish kunlari" varianti matnidan kun guruhi (eski "Toq"/"Juft" ham taniladi). */
export function kunGuruhi(label: string | null | undefined): KunGuruhi | null {
  if (!label) return null;
  const l = label.toLowerCase();
  if (/dush|chor|jum|\btoq\b/.test(l)) return 'dcj';
  if (/sesh|pay|shan|\bjuft\b/.test(l)) return 'spsh';
  return null;
}

/** "O'qish vaqti" varianti ("17:00") → slot indeksi (0…5) yoki null. */
export function slotIndeksi(label: string | null | undefined): number | null {
  if (!label) return null;
  const m = label.match(/(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const vaqt = `${m[1]!.padStart(2, '0')}:${m[2]}`;
  const i = DARS_SLOTLARI.findIndex((s) => s.boshi === vaqt);
  return i < 0 ? null : i;
}

// ─── Mijoz yo'li (CJM) ───────────────────────────────────────────────────────

/**
 * Mijoz yo'li qadamlari (voronka tartibi 1…8). `egasi` — shu qadamda lid
 * kimning qo'lida bo'lishi kerak (jarayon bo'yicha).
 */
export const CJM_QADAMLARI = [
  { tartib: 1, nomi: 'Lid tushdi', egasi: 'operator' },
  { tartib: 2, nomi: "Bog'lanish (qo'ng'iroq)", egasi: 'operator' },
  { tartib: 3, nomi: 'Tashrif / probniyga yozildi', egasi: 'operator' },
  { tartib: 4, nomi: 'Probniyga kelishi kerak', egasi: 'operator' },
  { tartib: 5, nomi: '1-dars sotildi', egasi: 'sotuvchi' },
  { tartib: 6, nomi: '1-darsga kelishi kerak', egasi: 'sotuvchi' },
  { tartib: 7, nomi: "Kurs sotildi — to'lov kutilmoqda", egasi: 'asosiy_ustoz' },
  { tartib: 8, nomi: "To'lov qildi", egasi: null },
] as const;
