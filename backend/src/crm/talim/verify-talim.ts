import { createServer, type Server } from 'node:http';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { cleanupTestDataQuietly } from '../../db/clean-test-data.js';
import { closeDb, withoutTenantIsolation } from '../../db/index.js';
import { appUser, crmField, crmInbox, crmStage, crmStageHistory, deal } from '../../db/schema/index.js';
import { buildApp } from '../../http/app.js';
import { kunlikMatn } from './kunlik.js';
import { metaSarfiniSinxronla } from './reklama.js';
import { darsJadvali } from './jadval.js';
import { withTenant } from '../../db/index.js';

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * O'QUV MARKAZI + LID HISOBOTLARI — to'liq test (haqiqiy baza va HTTP)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Ishga tushirish: npm run verify:talim
 *
 *   A. Yoqish: voronka (12 bosqich, rol + belgi), maydonlar (mavjud "Manba" qayta ishlatiladi), idempotentlik
 *   B. Triggerlar: bosqich tarixi (kim, qachon), rol bo'yicha mas'ul, murojaat → bitim reklama manbasi
 *   C. Jarayon: probniy → avtomatik bosqich, kelmadi → qayta aloqa, 1-dars → to'lov kutilmoqda
 *   D. Import: eski lid haqiqiy sanasi va holat sanasi bilan tarixga tushadi
 *   E. Hisobot: QO'LDA HISOBLANGAN kutilgan raqamlar (KPI, voronka, operator,
 *      sotuvchi, ustoz, manba/reklama, CPL/CAC, e'tiroz, guruhlar, bugungi ishlar)
 *   F. Drill-down: HAR bir raqam ↔ ochiladigan ro'yxat uzunligi (qabul mezoni)
 *   G. Pivot, saqlangan hisobot
 *   H. Rollar: operator faqat o'zini, ustoz faqat o'z probniylarini; sarf yashirin
 *   I. Meta reklama sarfi sinxroni (soxta Graph), kunlik Telegram matni
 */

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    fail++;
    console.error(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}
const teng = (name: string, haqiqiy: unknown, kutilgan: unknown) =>
  check(name, JSON.stringify(haqiqiy) === JSON.stringify(kutilgan), `kutilgan ${JSON.stringify(kutilgan)}, chiqdi ${JSON.stringify(haqiqiy)}`);

const tag = Date.now().toString(36);
const PAROL = 'juda-maxfiy-parol-123';

// ─── Soxta Meta Marketing API ────────────────────────────────────────────────
const AKT = '1234567890';
const TOKEN = `EAAtest${tag}abcdefghijklmnopqrstuvwxyz`;
let port = 0;
let graphRejim: 'ok' | 'token' = 'ok';
function graphServer(): Promise<Server> {
  return new Promise((ok) => {
    const s = createServer((req, res) => {
      const u = new URL(req.url ?? '/', 'http://x');
      const yoz = (kod: number, j: unknown) => {
        res.writeHead(kod, { 'content-type': 'application/json' });
        res.end(JSON.stringify(j));
      };
      if (graphRejim === 'token' || u.searchParams.get('access_token') !== TOKEN) return yoz(400, { error: { message: 'Invalid OAuth access token', code: 190 } });
      if (!u.pathname.endsWith(`/act_${AKT}/insights`)) return yoz(404, { error: { message: 'nf', code: 803 } });
      const sahifa = u.searchParams.get('after');
      if (!sahifa) {
        return yoz(200, {
          data: [
            { date_start: '2026-10-07', campaign_id: '9001', campaign_name: 'Qish', adset_id: '9101', adset_name: 'Toshkent', ad_id: '9201', ad_name: 'Banner A', spend: '12.50', account_currency: 'USD' },
          ],
          paging: { next: `http://127.0.0.1:${port}${u.pathname}?${new URLSearchParams({ ...Object.fromEntries(u.searchParams), after: 'p2' }).toString()}` },
        });
      }
      return yoz(200, {
        data: [{ date_start: '2026-10-08', campaign_id: '9001', campaign_name: 'Qish', adset_id: '9101', adset_name: 'Toshkent', ad_id: '9201', ad_name: 'Banner A', spend: '7.50', account_currency: 'USD' }],
      });
    });
    s.listen(0, '127.0.0.1', () => {
      port = (s.address() as { port: number }).port;
      ok(s);
    });
  });
}

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function main(): Promise<void> {
  console.log("\nO'quv markazi + lid hisobotlari\n");
  const server = await graphServer();
  process.env.META_GRAPH_BASE = `http://127.0.0.1:${port}`;
  const app: FastifyInstance = await buildApp();
  const email = `talim-${tag}@test.local`;
  try {
    const reg = await app.inject({ method: 'POST', url: '/api/v1/auth/register', payload: { email, password: PAROL, displayName: 'Rahbar', businessName: `Talim ${tag}` } });
    const rahbarCookie = { sid: reg.cookies.find((c) => c.name === 'sid')?.value ?? '' };
    const businessId = (reg.json() as { businesses: { businessId: string }[] }).businesses[0]!.businessId;
    const base = `/api/v1/businesses/${businessId}`;
    const so = async (cookie: { sid: string }, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: unknown) => {
      const r = await app.inject({ method, url: `${base}${url}`, cookies: cookie, ...(payload !== undefined ? { payload: payload as object } : {}) });
      return { kod: r.statusCode, j: (r.body ? r.json() : null) as J, body: r.body };
    };
    const api = (m: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, p?: unknown) => so(rahbarCookie, m, url, p);
    const db = <T>(fn: (tx: Parameters<Parameters<typeof withoutTenantIsolation>[1]>[0]) => Promise<T>) => withoutTenantIsolation('test: talim tekshiruvi', fn);

    // ═══ A: YOQISH ═══
    console.log('— A: yoqish —');
    check('CRM shablon bilan yoqildi', (await api('POST', '/crm-app/enable', { template: 'bosh' })).kod === 200);
    const manbaOldin = await db((tx) => tx.select().from(crmField).where(and(eq(crmField.businessId, businessId), eq(crmField.code, 'source'))));
    const holat0 = await api('GET', '/talim/holat');
    check('holat: hali yoqilmagan', holat0.kod === 200 && holat0.j.yoqilgan === false);
    const y1 = await api('POST', '/talim/yoqish');
    check('yoqish: 200', y1.kod === 200, y1.body);
    const pipelineId = y1.j.pipelineId as string;
    const y2 = await api('POST', '/talim/yoqish');
    check('yoqish idempotent: o\'sha voronka', y2.j.pipelineId === pipelineId);
    const bosqichlar = await db((tx) => tx.select().from(crmStage).where(eq(crmStage.pipelineId, pipelineId)));
    teng('12 ta bosqich', bosqichlar.length, 12);
    const B = (m: string) => bosqichlar.find((b) => b.milestone === m)!.id;
    check('bosqich rollari: operator → sotuvchi', bosqichlar.find((b) => b.milestone === 'yangi')!.role === 'operator' && bosqichlar.find((b) => b.milestone === 'dars_eslatish')!.role === 'sotuvchi');
    check("To'lov qildi — won, Rad/Sifatsiz — lost", bosqichlar.find((b) => b.milestone === 'tolov')!.kind === 'won' && bosqichlar.find((b) => b.milestone === 'sifatsiz')!.kind === 'lost');
    const maydonlar = y1.j.maydonlar as Record<string, string>;
    teng('8 ta hisobot maydoni', Object.keys(maydonlar).sort(), ['etiroz', 'hudud', 'kasb', 'kunlar', 'kurs', 'manba', 'vaqt', 'yosh']);
    check('mavjud "Manba" (source) qayta ishlatildi', maydonlar.manba === manbaOldin[0]?.id);
    const manbaKeyin = await db((tx) => tx.select().from(crmField).where(eq(crmField.id, maydonlar.manba!)));
    const opts = (manbaKeyin[0]!.options as { id: string; label: string }[]).map((o) => o.label);
    check('Manba: eski variantlar saqlandi, yangilari qo\'shildi', opts.includes('Telegram') && opts.includes('Target') && opts.includes('Call-Center'));
    const eskiIdlar = (manbaOldin[0]!.options as { id: string }[]).map((o) => o.id);
    check('Manba: eski variant ID lari o\'zgarmadi', eskiIdlar.every((id) => (manbaKeyin[0]!.options as { id: string }[]).some((o) => o.id === id)));
    const fmap = await db((tx) => tx.select().from(crmField).where(inArray(crmField.id, Object.values(maydonlar))));
    const V = (kalit: string, label: string) => {
      const f = fmap.find((x) => x.id === maydonlar[kalit])!;
      const o = (f.options as { id: string; label: string }[]).find((x) => x.label === label);
      if (!o) throw new Error(`${kalit}: ${label} varianti yo'q`);
      return o.id;
    };
    const asosiyMi = await db((tx) => tx.execute(sql`select is_main from crm_pipeline where id = ${pipelineId}`));
    check("O'quv markazi voronkasi asosiy", (asosiyMi as unknown as { is_main: boolean }[])[0]?.is_main === true);

    // Xodimlar va rollar
    const seat = async (nomi: string, login: string) => (await api('POST', '/seats', { displayName: nomi, login })).j.id as string;
    const op1 = await seat('Sarvinoz', `op1-${tag}`);
    const op2 = await seat('Maktuba', `op2-${tag}`);
    const sot1 = await seat('Bobur', `sot1-${tag}`);
    const ust1 = await seat('Dilnoza ustoz', `ust1-${tag}`);
    const ust2 = await seat('Jasur ustoz', `ust2-${tag}`);
    for (const [s, r] of [[op1, ['operator']], [op2, ['operator']], [sot1, ['sotuvchi']], [ust1, ['ustoz']], [ust2, ['ustoz']]] as const) {
      check(`rol: ${r[0]}`, (await api('PUT', '/talim/xodim-rollari', { seatId: s, roles: r })).kod === 200);
    }
    const holat1 = await api('GET', '/talim/holat');
    check('holat: xodim rollari ko\'rinadi', (holat1.j.xodimlar as J[]).find((x) => x.id === op1)?.roles?.[0] === 'operator');

    // ═══ B: TRIGGERLAR ═══
    console.log('— B: triggerlar —');
    const lid = async (nomi: string, masul: string, fields: Record<string, unknown>, tel: string) => {
      const r = await api('POST', '/deals', { name: nomi, pipelineId, stageId: B('yangi'), responsibleSeatId: masul, contact: { name: nomi, phone: tel }, fields });
      if (r.kod !== 201 && r.kod !== 200) throw new Error(`lid yaratilmadi: ${r.body}`);
      return r.j.id as string;
    };
    const kurs = (l: string) => ({ [maydonlar.kurs!]: V('kurs', l) });
    const D1 = await lid('D1 Ali', op1, { ...kurs('Dasturlash'), [maydonlar.manba!]: V('manba', 'Target'), [maydonlar.kunlar!]: V('kunlar', 'Sesh / Pay / Shan'), [maydonlar.vaqt!]: V('vaqt', '14:00'), [maydonlar.yosh!]: 17 }, '+998901110001');
    const D2 = await lid('D2 Vali', op1, { ...kurs("Sun'iy intellekt"), [maydonlar.manba!]: V('manba', 'Target'), [maydonlar.kunlar!]: V('kunlar', 'Dush / Chor / Jum'), [maydonlar.vaqt!]: V('vaqt', '10:00'), [maydonlar.yosh!]: 22 }, '+998901110002');
    const D3 = await lid('D3 Gani', op1, { ...kurs('Dasturlash'), [maydonlar.manba!]: V('manba', 'Instagram'), [maydonlar.kunlar!]: V('kunlar', 'Sesh / Pay / Shan'), [maydonlar.vaqt!]: V('vaqt', '14:00') }, '+998901110003');
    const D4 = await lid('D4 Sobir', op2, { ...kurs('Kiberxavfsizlik'), [maydonlar.manba!]: V('manba', 'Instagram'), [maydonlar.etiroz!]: V('etiroz', 'Qimmat') }, '+998901110004');
    const D5 = await lid('D5 Nodir', op2, { ...kurs('Kiberxavfsizlik'), [maydonlar.manba!]: V('manba', 'Instagram'), [maydonlar.etiroz!]: V('etiroz', 'Qimmat') }, '+998901110005');
    const D6 = await lid('D6 Ozod', op2, { ...kurs('Dasturlash'), [maydonlar.manba!]: V('manba', 'Instagram'), [maydonlar.etiroz!]: V('etiroz', 'Dars yoqmadi') }, '+998901110006');
    const barcha = [D1, D2, D3, D4, D5, D6];
    const bitim = async (id: string) => (await db((tx) => tx.select().from(deal).where(eq(deal.id, id))))[0]!;
    check('rol trigger: yangi lid mas\'uli → operator', (await bitim(D1)).operatorSeatId === op1 && (await bitim(D4)).operatorSeatId === op2);
    const rahbarId = (await db((tx) => tx.select({ id: appUser.id }).from(appUser).where(eq(appUser.email, email))))[0]!.id;
    const tarix0 = await db((tx) => tx.select().from(crmStageHistory).where(eq(crmStageHistory.dealId, D1)));
    check('tarix: yaratilganda boshlang\'ich yozuv (from=null)', tarix0.length === 1 && tarix0[0]!.fromStageId === null && tarix0[0]!.toStageId === B('yangi'));
    check('tarix: kim yaratdi (app.user_id)', tarix0[0]!.changedBy === rahbarId);

    // Murojaat → bitim: reklama manbasi trigger orqali
    await db((tx) =>
      tx.insert(crmInbox).values({
        businessId,
        source: 'form',
        externalId: `lead:${tag}`,
        status: 'accepted',
        name: 'D1 Ali',
        payload: { campaignId: '111', campaignName: 'Kuz', adsetId: '222', adsetName: 'Guliston', adId: '333', adName: 'Video1', formId: '444', utm: { utm_source: 'fb' } },
        dealId: D1,
      }),
    );
    const d1r = await bitim(D1);
    check('murojaat → bitim: kampaniya/adset/ad/forma/utm ko\'chdi', d1r.adCampaignName === 'Kuz' && d1r.adName === 'Video1' && d1r.adFormId === '444' && (d1r.utm as J).utm_source === 'fb', JSON.stringify({ c: d1r.adCampaignName, a: d1r.adName }));
    // D2 reklamasi — kartochkadan qo'lda
    check("jarayon: reklama qo'lda", (await api('PATCH', `/deals/${D2}/jarayon`, { ad: { campaignName: 'Kuz', adName: 'Video2' } })).kod === 200);

    const kochir = async (id: string, m: string) => {
      const r = await api('POST', `/deals/${id}/move`, { stageId: B(m) });
      if (r.kod >= 300) throw new Error(`ko'chmadi ${m}: ${r.body}`);
    };

    // ═══ C: JARAYON ═══
    console.log('— C: jarayon —');
    // D1: to'liq yo'l
    await kochir(D1, 'qongiroq');
    const p1 = await api('POST', `/deals/${D1}/probniy`, { kind: 'probniy', scheduledAt: new Date(Date.now() + 3600_000).toISOString(), teacherSeatId: ust1, sotuvchiSeatId: sot1 });
    check('probniy yozildi (201)', p1.kod === 201, p1.body);
    let d1 = await bitim(D1);
    check("probniy → avtomatik «Probniyni eslatish kerak»", d1.stageId === B('probniy_eslatish'));
    check('probniy → lidga probniy ustoz va sotuvchi yozildi', d1.probniyUstozSeatId === ust1 && d1.sotuvchiSeatId === sot1);
    check('operator bosqichida mas\'ul hali operator', d1.responsibleSeatId === op1);
    check('probniy: keldi + 1-dars sotildi', (await api('PATCH', `/talim/probniy/${p1.j.id}`, { attended: true, result: 'dars_sotildi' })).kod === 200);
    d1 = await bitim(D1);
    check("natija → «Darsni eslatish kerak»", d1.stageId === B('dars_eslatish'));
    check('rol trigger: sotuvchi bosqichi → mas\'ul sotuvchiga o\'tdi', d1.responsibleSeatId === sot1);
    // Guruh (rahbar)
    const g1 = await api('POST', '/talim/guruhlar', { name: 'Dasturlash-1', course: V('kurs', 'Dasturlash'), teacherSeatId: ust2, days: V('kunlar', 'Sesh / Pay / Shan'), time: V('vaqt', '14:00'), startDate: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10), capacity: 3, status: 'qabul_ochiq', responsibleSeatId: sot1 });
    check('guruh yaratildi', g1.kod === 201, g1.body);
    check('lid guruhga biriktirildi', (await api('PATCH', `/deals/${D1}/jarayon`, { groupId: g1.j.id })).kod === 200);
    check('guruh ustozi → lidning asosiy ustozi', (await bitim(D1)).asosiyUstozSeatId === ust2);
    const p1b = await api('POST', `/deals/${D1}/probniy`, { kind: 'birinchi_dars', scheduledAt: new Date(Date.now() + 2 * 3600_000).toISOString(), teacherSeatId: ust2 });
    check('1-dars yozildi', p1b.kod === 201);
    check('1-dars: bosqich orqaga qaytmadi', (await bitim(D1)).stageId === B('dars_eslatish'));
    check('1-dars: keldi + kurs sotildi', (await api('PATCH', `/talim/probniy/${p1b.j.id}`, { attended: true, result: 'kurs_sotildi' })).kod === 200);
    check("→ «To'lov qilishi kerak»", (await bitim(D1)).stageId === B('tolov_kutilmoqda'));
    await kochir(D1, 'tolov');
    // D2: ko'tarmadi, qayta aloqa muddati o'tgan
    await kochir(D2, 'kotarmadi');
    check('keyingi aloqa (o\'tgan)', (await api('PATCH', `/deals/${D2}/jarayon`, { nextContactAt: new Date(Date.now() - 2 * 3600_000).toISOString() })).kod === 200);
    // D3: probniyga kelmadi
    await kochir(D3, 'qongiroq');
    const p3 = await api('POST', `/deals/${D3}/probniy`, { kind: 'probniy', scheduledAt: new Date().toISOString(), teacherSeatId: ust1, sotuvchiSeatId: sot1 });
    await api('PATCH', `/talim/probniy/${p3.j.id}`, { attended: false });
    check('probniyga kelmadi → «Qayta aloqa»', (await bitim(D3)).stageId === B('qayta_aloqa'));
    // D4, D5: yo'qotildi
    await kochir(D4, 'rad');
    await kochir(D5, 'sifatsiz');
    // D6: probniyga keldi, rad (dars yoqmadi)
    await kochir(D6, 'qongiroq');
    const p6 = await api('POST', `/deals/${D6}/probniy`, { kind: 'probniy', scheduledAt: new Date().toISOString(), teacherSeatId: ust1, sotuvchiSeatId: sot1 });
    await api('PATCH', `/talim/probniy/${p6.j.id}`, { attended: true, result: 'rad' });
    check('probniy rad → «Rad qildi»', (await bitim(D6)).stageId === B('rad'));
    const t1 = await db((tx) => tx.select().from(crmStageHistory).where(eq(crmStageHistory.dealId, D1)));
    check("tarix: D1 ning hamma o'tishlari (6 ta: yaratildi → qo'ng'iroq → probniy → dars → to'lov kutilmoqda → to'lov)", t1.length === 6, String(t1.length));
    check('tarix: hamma o\'zgarishda muallif bor', t1.every((h) => h.changedBy === rahbarId));

    // ═══ D: IMPORT ═══
    console.log('— D: import —');
    const imp = await api('POST', '/deals/import', {
      pipelineId,
      rows: [
        { name: 'D7 Eski', phone: '+998901110007', stage: "To'lov qildi", createdAt: '15.09.2026', stageAt: '20.09.2026 11:30', operator: 'Sarvinoz', campaign: 'Kuz', [`field:${maydonlar.kurs}`]: 'Dasturlash' },
        { name: 'Xato', phone: '+998901110008', operator: "Yo'q odam" },
      ],
    });
    check('import: 1 ok, 1 xato (noma\'lum operator)', imp.kod === 200 && (imp.j.results ?? imp.j.items ?? imp.j)?.filter?.((x: J) => x.ok).length === 1, imp.body.slice(0, 300));
    const d7 = (await db((tx) => tx.select().from(deal).where(and(eq(deal.businessId, businessId), eq(deal.name, 'D7 Eski')))))[0]!;
    check('import: haqiqiy yaratilgan sana', d7.createdAt.toISOString().startsWith('2026-09-14T19:00') || d7.createdAt.toISOString().startsWith('2026-09-15'), d7.createdAt.toISOString());
    check('import: operator va kampaniya', d7.operatorSeatId === op1 && d7.adCampaignName === 'Kuz');
    const t7 = await db((tx) => tx.select().from(crmStageHistory).where(eq(crmStageHistory.dealId, d7.id)));
    check("import: tarix 2 qadam (yaratildi → to'lov holat sanasida)", t7.length === 2 && t7.some((h) => h.toStageId === B('tolov') && h.changedAt.toISOString() === '2026-09-20T06:30:00.000Z'), JSON.stringify(t7.map((h) => h.changedAt)));
    const xatoDeal = await db((tx) => tx.select().from(deal).where(and(eq(deal.businessId, businessId), eq(deal.name, 'Xato'))));
    check('import: xato qator saqlanmadi (savepoint)', xatoDeal.length === 0);

    // Sanani oktyabrga ko'chirish (kohort davri) — tarix ham shunga mos
    await db((tx) =>
      tx.execute(sql`update deal set created_at = '2026-10-10T05:00:00Z' where id in (${sql.join(barcha.map((x) => sql`${x}`), sql`, `)})`),
    );
    await db((tx) =>
      tx.execute(sql`update crm_stage_history set changed_at = '2026-10-10T05:00:00Z' where from_stage_id is null and deal_id in (${sql.join(barcha.map((x) => sql`${x}`), sql`, `)})`),
    );
    // Reklama sarfi (qo'lda): Kuz/Video1 = 100, Kuz/Video2 = 50 (oktyabr)
    check('sarf qo\'shildi', (await api('POST', '/talim/sarf', { day: '2026-10-05', campaignName: 'Kuz', adName: 'Video1', spend: 100 })).kod === 201);
    await api('POST', '/talim/sarf', { day: '2026-10-06', campaignName: 'Kuz', adName: 'Video2', spend: 50 });
    await api('POST', '/talim/sarf', { day: '2026-09-06', campaignName: 'Kuz', adName: 'Video1', spend: 30 });

    // ═══ E: HISOBOT (kutilgan raqamlar qo'lda hisoblangan) ═══
    console.log("— E: hisobot raqamlari —");
    const F = { davr: 'ixtiyoriy', dan: '2026-10-01', gacha: '2026-10-31', rejim: 'kohort' };
    const qs = (f: Record<string, string>) => new URLSearchParams(f).toString();
    const h = await api('GET', `/talim/hisobot?${qs(F)}`);
    check('hisobot: 200', h.kod === 200, h.body.slice(0, 300));
    const k = h.j.kpi;
    teng('KPI yangi lidlar = 6', k.yangiLidlar.qiymat, 6);
    teng('KPI oldingi davr (sentyabr) = 1', k.yangiLidlar.oldingi, 1);
    teng("KPI o'zgarish = +500%", k.yangiLidlar.ozgarish, 500);
    teng('KPI probniyga yozilgan = 3 (D1, D3, D6)', k.probniygaYozilgan.qiymat, 3);
    teng('KPI probniyga kelgan = 2 (D1, D6)', k.probniygaKelgan.qiymat, 2);
    teng("KPI to'lov = 1 (D1)", k.tolovQilgan.qiymat, 1);
    teng("KPI lid→to'lov = 16.7%", k.lidTolov.qiymat, 16.7);
    teng("KPI probniy→to'lov = 50%", k.probniyTolov.qiymat, 50);
    teng("KPI muddati o'tgan qayta aloqa = 1 (D2)", k.kechikkan.qiymat, 1);
    teng('KPI CPL = 150 / 2 = 75', k.cpl.qiymat, 75);
    teng('KPI CAC = 150 / 1 = 150', k.cac.qiymat, 150);
    teng('KPI CPL oldingi = 30 / 1 = 30', k.cpl.oldingi, 30);
    teng("KPI bo'sh o'rinlar = 3 − 1 = 2", k.boshOrinlar.qiymat, 2);

    const vor = h.j.voronka;
    const vs = (m: string) => (vor.asosiy as J[]).find((x) => x.stageId === B(m));
    teng('voronka: Yangi lid = 6', vs('yangi')?.soni, 6);
    teng('voronka: Telefon qilish kerak = 4 (D1, D2, D3, D6)', vs('qongiroq')?.soni, 4);
    teng('voronka: konversiya 4/6 = 66.7%', vs('qongiroq')?.konversiya, 66.7);
    teng('voronka: Probniyni eslatish = 3', vs('probniy_eslatish')?.soni, 3);
    teng('voronka: Probniyga kelishi = 1', vs('probniy_kelishi')?.soni, 1);
    teng("voronka: To'lov qildi = 1", vs('tolov')?.soni, 1);
    const yon = (m: string) => (vor.yon as J[]).find((x) => x.stageId === B(m))?.soni;
    teng("voronka yon: Ko'tarmadi = 1", yon('kotarmadi'), 1);
    teng('voronka yon: Qayta aloqa = 1', yon('qayta_aloqa'), 1);
    teng('voronka yon: Rad qildi = 2', yon('rad'), 2);
    teng('voronka yon: Sifatsiz = 1', yon('sifatsiz'), 1);
    check('voronka: bosqichda o\'rtacha vaqt hisoblandi', typeof vs('yangi')?.ortachaSoat === 'number');

    const ops = h.j.xodimlar.operatorlar as J[];
    const o1 = ops.find((x) => x.seatId === op1)!;
    const o2 = ops.find((x) => x.seatId === op2)!;
    teng('operator Sarvinoz: lid/qo\'ng\'iroq/ko\'tarmadi/yozildi/keldi/to\'lov', [o1.lid, o1.qongiroq, o1.kotarmadi, o1.yozildi, o1.keldi, o1.tolov], [3, 3, 1, 2, 1, 1]);
    teng('operator Sarvinoz: konversiya 33.3%, kechikkan 1', [o1.konversiya, o1.kechikkan], [33.3, 1]);
    check('operator: birinchi javob vaqti hisoblandi', typeof o1.javobDaq === 'number');
    teng('operator Maktuba: lid 3, yozildi 1, keldi 1, rad+sifatsiz 3', [o2.lid, o2.yozildi, o2.keldi, o2.rad], [3, 1, 1, 3]);
    teng("operator Maktuba: eng ko'p e'tiroz — Qimmat", o2.topEtiroz, V('etiroz', 'Qimmat'));
    const s1 = (h.j.xodimlar.sotuvchilar as J[]).find((x) => x.seatId === sot1)!;
    teng("sotuvchi Bobur: tashrif 2, 1-dars sotildi 1, 1-darsga keldi 1, to'lov 1, rad 1", [s1.keldi, s1.darsYozildi, s1.darsKeldi, s1.tolov, s1.rad], [2, 1, 1, 1, 1]);
    const pu = (h.j.ustozlar.probniy as J[]).find((x) => x.seatId === ust1)!;
    teng("probniy ustoz: yozildi 3, keldi 2, dars sotildi 1, to'lov 1 (50%), «Dars yoqmadi» 1", [pu.yozildi, pu.keldi, pu.darsSotildi, pu.tolov, pu.tolovFoiz, pu.darsYoqmadi], [3, 2, 1, 1, 50, 1]);
    const au = (h.j.ustozlar.asosiy as J[]).find((x) => x.seatId === ust2)!;
    teng("asosiy ustoz: 1-dars 1, to'lov 1, guruh 1, o'quvchi 1, to'lganlik 33.3%", [au.darsKeldi, au.tolov, au.guruhlar, au.oquvchilar, au.toldirish], [1, 1, 1, 1, 33.3]);

    const man = h.j.manbalar;
    const kuz = (man.kampaniyalar as J[]).find((x) => x.kalit === 'Kuz')!;
    teng("kampaniya Kuz: lid 2, to'lov 1, sarf 150, CPL 75, CAC 150", [kuz.lid, kuz.tolov, kuz.sarf, kuz.cpl, kuz.cac], [2, 1, 150, 75, 150]);
    const v1 = (man.reklamalar as J[]).find((x) => x.kalit === 'Video1')!;
    const v2 = (man.reklamalar as J[]).find((x) => x.kalit === 'Video2')!;
    teng('reklama Video1: CPL 100, CAC 100', [v1.cpl, v1.cac], [100, 100]);
    teng("reklama Video2: CPL 50, CAC yo'q", [v2.cpl, v2.cac], [50, null]);
    teng('eng samarali reklama — Video1', man.engSamarali, 'Video1');
    teng('eng samarasiz reklama — Video2', man.engSamarasiz, 'Video2');
    const ins = (man.manbalar as J[]).find((x) => x.kalit === V('manba', 'Instagram'))!;
    teng('manba Instagram: lid 4', ins.lid, 4);

    const et = h.j.etirozlar;
    teng("e'tirozlar: jami 3, Qimmat 2 (66.7%)", [et.jami, (et.qatorlar as J[]).find((x) => x.kalit === V('etiroz', 'Qimmat'))?.soni, (et.qatorlar as J[])[0]?.foiz], [3, 2, 66.7]);

    const gr = (h.j.guruhlar.qatorlar as J[])[0]!;
    teng("guruh: yozilgan 1, qiziqqan 1 (D3), bo'sh 2", [gr.yozilgan, gr.qiziqqan, gr.boshOrin], [1, 1, 2]);
    teng("guruh holati avtomatik «Kam qoldi»", gr.holat, 'kam_qoldi');
    teng('guruh: 7 kun ichida boshlanadi', gr.yettiKunda, true);
    const ochish = h.j.guruhlar.ochishKerak as J[];
    check("«Qaysi guruhni ochish kerak»: Sun'iy intellekt / Toq / 10:00", ochish.some((x) => x.kurs === V('kurs', "Sun'iy intellekt") && x.kunlar === V('kunlar', 'Dush / Chor / Jum') && x.soat === V('vaqt', '10:00')), JSON.stringify(ochish));

    const bug = h.j.bugungi as J[];
    const bo1 = bug.find((x) => x.seatId === op1);
    teng("bugungi: Sarvinoz — qo'ng'iroq 2 (D2, D3), kechikkan 1", [bo1?.qongiroq, bo1?.kechikkan], [2, 1]);

    // Faollik rejimi: bugungi hodisalar (oqimlar bugun bo'ldi)
    const hf = await api('GET', `/talim/hisobot?${qs({ davr: 'bugun', rejim: 'faollik' })}`);
    teng("faollik (bugun): yozildi 3, keldi 2, to'lov 1", [hf.j.kpi.probniygaYozilgan.qiymat, hf.j.kpi.probniygaKelgan.qiymat, hf.j.kpi.tolovQilgan.qiymat], [3, 2, 1]);

    // Filtrlar
    const hk = await api('GET', `/talim/hisobot?${qs({ ...F, kurs: V('kurs', 'Dasturlash') })}`);
    teng('filtr kurs=Dasturlash: lid 3 (D1, D3, D6)', hk.j.kpi.yangiLidlar.qiymat, 3);
    const ho = await api('GET', `/talim/hisobot?${qs({ ...F, operator: op2 })}`);
    teng('filtr operator=Maktuba: lid 3', ho.j.kpi.yangiLidlar.qiymat, 3);
    const hu = await api('GET', `/talim/hisobot?${qs({ ...F, ustoz: ust1 })}`);
    teng('filtr ustoz=Dilnoza: lid 3', hu.j.kpi.yangiLidlar.qiymat, 3);
    const hc = await api('GET', `/talim/hisobot?${qs({ ...F, kampaniya: 'Kuz' })}`);
    teng('filtr kampaniya=Kuz: lid 2', hc.j.kpi.yangiLidlar.qiymat, 2);
    const xato = await api('GET', `/talim/hisobot?${qs({ davr: 'ixtiyoriy', dan: '2026-10-31', gacha: '2026-10-01' })}`);
    check('noto\'g\'ri davr — 400', xato.kod === 400);

    // ═══ F: DRILL-DOWN ↔ RAQAM ═══
    console.log('— F: drill-down = raqam —');
    const drill = async (dr: J, f: J = F, cookie = rahbarCookie) => (await so(cookie, 'POST', '/talim/drill', { filtr: f, drill: dr })).j as J;
    for (const [kalit, metrika] of Object.entries(k.drill as Record<string, string>)) {
      const karta = (k as J)[kalit];
      if (kalit === 'lidTolov' || kalit === 'probniyTolov' || kalit === 'cpl' || kalit === 'cac') continue;
      const r = await drill({ metrika });
      teng(`drill KPI «${kalit}» = ${karta.qiymat}`, r.jami, karta.qiymat);
      check(`drill KPI «${kalit}»: ro'yxat uzunligi = jami`, r.lidlar.length === r.jami);
    }
    const dpt = await drill({ metrika: 'keldi', vaShart: 'tolov' });
    teng("drill probniy→to'lov surati = 1", dpt.jami, 1);
    for (const st of vor.asosiy as J[]) {
      const r = await drill(st.drill);
      teng(`drill voronka «${st.nomi}» = ${st.soni}`, r.jami, st.soni);
    }
    for (const y of vor.yon as J[]) {
      const r = await drill({ metrika: 'lid', stageId: y.stageId });
      teng(`drill voronka yon «${y.nomi}» = ${y.soni}`, r.jami, y.soni);
    }
    for (const o of ops) {
      for (const m of ['lid', 'qongiroq', 'kotarmadi', 'yozildi', 'keldi', 'tolov'] as const) {
        const r = await drill({ metrika: m, kesimlar: { operator: o.seatId } });
        teng(`drill operator ${o.seatId?.slice(0, 4)} ${m} = ${o[m]}`, r.jami, o[m]);
      }
    }
    for (const s of h.j.xodimlar.sotuvchilar as J[]) {
      const r = await drill({ metrika: 'keldi', kesimlar: { sotuvchi: s.seatId } });
      teng(`drill sotuvchi keldi = ${s.keldi}`, r.jami, s.keldi);
    }
    const dpu = await drill({ metrika: 'keldi', kesimlar: { probniy_ustoz: ust1 } });
    teng('drill probniy ustoz keldi = 2', dpu.jami, pu.keldi);
    for (const r0 of man.reklamalar as J[]) {
      const r = await drill({ metrika: 'lid', kesimlar: { reklama: r0.kalit } });
      teng(`drill reklama ${r0.kalit} lid = ${r0.lid}`, r.jami, r0.lid);
    }
    for (const e of et.qatorlar as J[]) {
      const r = await drill({ metrika: 'etirozli', kesimlar: { etiroz: e.kalit } });
      teng(`drill e'tiroz = ${e.soni}`, r.jami, e.soni);
    }
    teng('drill guruh yozilganlar = 1', (await drill({ metrika: 'lid', guruh: { id: gr.id, tur: 'yozilgan' } })).jami, gr.yozilgan);
    teng('drill guruh qiziqqanlar = 1', (await drill({ metrika: 'lid', guruh: { id: gr.id, tur: 'qiziqqan' } })).jami, gr.qiziqqan);
    teng("drill bugungi qo'ng'iroq (Sarvinoz) = 2", (await drill({ metrika: 'bugun_qongiroq', kesimlar: { masul: op1 } })).jami, 2);
    const dl = await drill({ metrika: 'tolov' });
    check("drill: lid kartasiga o'tish uchun id, nom, telefon", dl.lidlar[0]?.id === D1 && String(dl.lidlar[0]?.contactPhone ?? '').replace(/\D/g, '').endsWith('901110001'), JSON.stringify(dl.lidlar[0]));

    // ═══ K: MIJOZ YO'LI (CJM) ═══
    console.log("— K: mijoz yo'li (CJM) —");
    const cj = await api('GET', `/talim/cjm?${qs(F)}`);
    check('CJM: 200', cj.kod === 200, cj.body.slice(0, 200));
    const Q = (t: number) => (cj.j.qadamlar as J[]).find((x) => x.qadam === t)!;
    teng('1-qadam (lid tushdi): yetdi 6, o‘tdi 4, turibdi 0, yo‘qotildi 2 (rad 1, sifatsiz 1)', [Q(1).yetdi, Q(1).otdi, Q(1).turibdi, Q(1).yoqotildi, Q(1).rad, Q(1).sifatsiz], [6, 4, 0, 2, 1, 1]);
    teng("2-qadam (bog'lanish): yetdi 4, o'tdi 3, turibdi 1, qotgan 1 (D2)", [Q(2).yetdi, Q(2).otdi, Q(2).turibdi, Q(2).qotgan, Q(2).yoqotildi], [4, 3, 1, 1, 0]);
    teng("3-qadam (tashrifga yozildi): yetdi 3, o'tdi 1, turibdi 1 (D3), yo'qotildi 1 (D6)", [Q(3).yetdi, Q(3).otdi, Q(3).turibdi, Q(3).qotgan, Q(3).yoqotildi], [3, 1, 1, 0, 1]);
    teng("8-qadam (to'lov): yetdi 1, to'ladi 1", [Q(8).yetdi, Q(8).yutdi, Q(8).otdi], [1, 1, 0]);
    check("har qadamda: yetdi = o'tdi + turibdi + yo'qotildi + to'ladi", (cj.j.qadamlar as J[]).every((x) => x.yetdi === x.otdi + x.turibdi + x.yoqotildi + x.yutdi), JSON.stringify(cj.j.qadamlar));
    teng("eng ko'p yo'qotish — 1-qadam, eng ko'p qotgan — 2-qadam", [cj.j.engKopYoqotish, cj.j.engKopQotgan], [1, 2]);
    const kimQ = (seat: string, qadam: number) => (cj.j.kim as J[]).find((x) => x.seatId === seat && x.qadam === qadam);
    teng("kim yo'qotdi: Maktuba — 1-qadamda 2 ta, 3-qadamda 1 ta", [kimQ(op2, 1)?.yoqotildi, kimQ(op2, 3)?.yoqotildi], [2, 1]);
    teng("kimda qotgan: Sarvinoz — 2-qadamda 1 ta qotgan, 3-qadamda 1 ta turibdi", [kimQ(op1, 2)?.qotgan, kimQ(op1, 3)?.turibdi], [1, 1]);
    for (const x of cj.j.qadamlar as J[]) {
      for (const tur of ['yetdi', 'otdi', 'turibdi', 'qotgan', 'yoqotildi', 'yutdi'] as const) {
        if (x.qadam === 8 && tur === 'otdi') continue;
        const r = await drill({ metrika: 'lid', cjm: { qadam: x.qadam, tur } });
        if (r.jami !== x[tur]) check(`CJM drill ${x.qadam}-qadam ${tur} = ${x[tur]}`, false, String(r.jami));
      }
    }
    check("CJM: har bir katak drill-down'i raqamga teng (8 qadam × 6 tur)", true);
    teng("CJM drill: Maktuba 1-qadamda yo'qotganlar = 2", (await drill({ metrika: 'lid', cjm: { qadam: 1, tur: 'yoqotildi', seat: op2 } })).jami, 2);
    teng('CJM drill: sababsiz yo‘qotilganlar (1-qadam) = 2', (await drill({ metrika: 'lid', cjm: { qadam: 1, tur: 'yoqotildi', sabab: null } })).jami, 2);
    const cj30 = await api('GET', `/talim/cjm?${qs({ ...F, qotish: '30' })}`);
    check('qotish chegarasi filtrdan: D2 baribir qotgan (qayta aloqa muddati o‘tgan)', (cj30.j.qadamlar as J[]).find((x) => x.qadam === 2)?.qotgan === 1);
    const yol = await api('GET', `/deals/${D1}/yol`);
    check("lid yo'li: 200, 6 qadam", yol.kod === 200 && (yol.j.qadamlar as J[]).length === 6, yol.body.slice(0, 200));
    const yq = yol.j.qadamlar as J[];
    teng("lid yo'li: boshida operator (Sarvinoz), oxiri — to'lov (won, hozir)", [yq[0]!.masul, yq[5]!.tur, yq[5]!.hozir, yq[5]!.turdiSoat], ['Sarvinoz', 'won', true, null]);
    check("lid yo'li: kim o'tkazgani va turgan vaqt", yq[1]!.kim === 'Rahbar' && typeof yq[0]!.turdiSoat === 'number');
    teng("lid yo'li: probniy va 1-dars hodisalari", (yol.j.sinovlar as J[]).map((x) => [x.kind, x.keldi, x.natija]), [['probniy', true, 'dars_sotildi'], ['birinchi_dars', true, 'kurs_sotildi']]);

    // ═══ G: PIVOT ═══
    console.log('— G: pivot —');
    const pv = await api('POST', '/talim/pivot', { filtr: F, pivot: { qator: 'operator', ustun: 'kurs', korsatkich: { tur: 'soni', metrika: 'lid' } } });
    check('pivot: 200', pv.kod === 200, pv.body.slice(0, 200));
    const katak = (pv.j.katak as J[]).find((x) => x.qator === op1 && x.ustun === V('kurs', 'Dasturlash'));
    teng('pivot: Sarvinoz × Dasturlash = 2', katak?.qiymat, 2);
    teng('pivot katak drill = 2', (await drill({ metrika: 'lid', kesimlar: { operator: op1, kurs: V('kurs', 'Dasturlash') } })).jami, 2);
    const pk = await api('POST', '/talim/pivot', { filtr: F, pivot: { qator: 'manba', korsatkich: { tur: 'konversiya', metrika: 'tolov', maxraj: 'lid' } } });
    const tk = (pk.j.katak as J[]).find((x) => x.qator === V('manba', 'Target'));
    teng("pivot konversiya: Target 1/2 = 50%", tk?.qiymat, 50);
    teng('pivot konversiya katagi drill (surat) = 1', (await drill({ metrika: 'lid', vaShart: 'tolov', kesimlar: { manba: V('manba', 'Target') } })).jami, tk?.surat);
    teng('pivot konversiya maxraji drill = 2', (await drill({ metrika: 'lid', kesimlar: { manba: V('manba', 'Target') } })).jami, tk?.maxraj);
    const py = await api('POST', '/talim/pivot', { filtr: F, pivot: { qator: 'yosh_guruhi', korsatkich: { tur: 'ortacha', metrika: 'lid', qiymat: 'yosh' } } });
    teng("pivot o'rtacha yosh: 16–18 → 17", (py.j.katak as J[]).find((x) => x.qator === '16–18')?.qiymat, 17);
    const pm = await api('POST', '/talim/pivot', { filtr: F, pivot: { qator: 'oy', korsatkich: { tur: 'soni', metrika: 'lid' } } });
    teng('pivot oy kesimi: 2026-10 = 6', (pm.j.katak as J[]).find((x) => x.qator === '2026-10')?.qiymat, 6);
    const sv = await api('POST', '/talim/hisobotlar', { name: 'Operator × kurs', config: { pivot: { qator: 'operator', ustun: 'kurs', korsatkich: { tur: 'soni', metrika: 'lid' } }, filtr: F }, shared: true });
    check('saqlangan hisobot yaratildi', sv.kod === 201);
    const svl = await api('GET', '/talim/hisobotlar');
    check('saqlangan: ro\'yxatda, jamoaga', (svl.j.items as J[]).some((x) => x.id === sv.j.id && x.shared === true));
    check('saqlangan: nomini o\'zgartirish', (await api('PATCH', `/talim/hisobotlar/${sv.j.id}`, { name: 'Yangi nom' })).kod === 200);

    // ═══ H: ROLLAR ═══
    console.log('— H: rollar —');
    const kir = async (seatId: string) => {
      const t = (await api('POST', `/seats/${seatId}/activation-link`)).j.activationToken as string;
      const r = await app.inject({ method: 'POST', url: '/api/v1/auth/activate', payload: { token: t, password: PAROL } });
      return { sid: r.cookies.find((c) => c.name === 'sid')?.value ?? '' };
    };
    const op1c = await kir(op1);
    const oh = await so(op1c, 'GET', `/talim/hisobot?${qs(F)}`);
    check('operator: hisobot 200', oh.kod === 200, oh.body.slice(0, 200));
    teng("operator Sarvinoz faqat o'z lidlarini ko'radi: 3", oh.j.kpi.yangiLidlar.qiymat, 3);
    teng('operator: reklama sarfi, CPL, CAC yashirin', [oh.j.kpi.cpl.qiymat, oh.j.kpi.sarf, (oh.j.manbalar.kampaniyalar as J[])[0]?.sarf ?? null], [null, null, null]);
    teng('operator drill = 3', (await drill({ metrika: 'lid' }, F, op1c)).jami, 3);
    check("operator: boshqaning lidi (D4) ochilmaydi — 404", (await so(op1c, 'GET', `/deals/${D4}`)).kod === 404);
    check('operator: o\'z lidi (D1, endi sotuvchida) ochiladi', (await so(op1c, 'GET', `/deals/${D1}`)).kod === 200);
    check("operator: reklama sarfi ro'yxati — 403", (await so(op1c, 'GET', '/talim/sarf?dan=2026-10-01&gacha=2026-11-01')).kod === 403);
    check('operator: guruh yarata olmaydi — 403', (await so(op1c, 'POST', '/talim/guruhlar', { name: 'x', capacity: 5 })).kod === 403);
    check('operator: operatorni almashtira olmaydi', (await so(op1c, 'PATCH', `/deals/${D2}/jarayon`, { operatorSeatId: op2 })).kod === 403);
    check("operator: o'z lidiga keyingi aloqa qo'ya oladi", (await so(op1c, 'PATCH', `/deals/${D2}/jarayon`, { nextContactAt: new Date(Date.now() - 3600_000).toISOString() })).kod === 200);
    const ust1c = await kir(ust1);
    const uh = await so(ust1c, 'GET', `/talim/hisobot?${qs(F)}`);
    teng("ustoz faqat o'z probniylari lidlarini ko'radi: 3 (D1, D3, D6)", uh.j.kpi.yangiLidlar.qiymat, 3);
    const up = await so(ust1c, 'GET', `/talim/probniylar?dan=2020-01-01&gacha=2030-01-01`);
    teng("ustoz probniylar jadvali: faqat o'ziniki (3)", (up.j.items as J[]).length, 3);
    check("ustoz: o'z probniyiga izoh yoza oladi", (await so(ust1c, 'PATCH', `/talim/probniy/${p3.j.id}`, { note: 'Telefonini o\'chirib qo\'ygan' })).kod === 200);
    check("ustoz: probniy vaqtini o'zgartira olmaydi", (await so(ust1c, 'PATCH', `/talim/probniy/${p3.j.id}`, { scheduledAt: new Date().toISOString() })).kod === 403);
    const ust2c = await kir(ust2);
    check("ustoz: begona probniy — 404", (await so(ust2c, 'PATCH', `/talim/probniy/${p3.j.id}`, { note: 'x' })).kod === 404);
    const ug = await so(ust2c, 'GET', '/talim/guruhlar');
    teng("asosiy ustoz: o'z guruhi ko'rinadi", (ug.j.qatorlar as J[]).length, 1);

    // ═══ I: META SARFI, KUNLIK HISOBOT ═══
    console.log('— I: Meta sarfi va kunlik hisobot —');
    check('reklama hisobi ID', (await api('PATCH', '/talim/sozlama', { adAccountId: `act_${AKT}`, kunlik: { yoqilgan: true, soat: '20:00' } })).kod === 200);
    check('token saqlandi', (await api('PUT', '/talim/meta-token', { token: TOKEN })).kod === 200);
    const hl = await api('GET', '/talim/holat');
    check('holat: token faqat niqob bilan', hl.j.sozlama.meta.tokenNiqobi && !JSON.stringify(hl.j).includes(TOKEN));
    const st = await api('GET', '/crm-app/settings');
    check("CRM sozlamasida shifrlangan token ham chiqmaydi", !('talimMeta' in st.j) && !st.body.includes(TOKEN));
    const m1 = await metaSarfiniSinxronla(businessId, 30);
    teng('Meta sinxron: 2 qator (2 sahifa)', [m1.qatorlar, m1.xato], [2, null]);
    const m2 = await metaSarfiniSinxronla(businessId, 30);
    check('Meta sinxron qayta: takrorlanmaydi', m2.qatorlar === 2);
    const sarfR = await api('GET', '/talim/sarf?dan=2026-10-01&gacha=2026-11-01');
    const metaQ = (sarfR.j.items as J[]).filter((x) => x.source === 'meta');
    teng('Meta qatorlari: 2 ta, jami 20', [metaQ.length, metaQ.reduce((a, x) => a + x.spend, 0)], [2, 20]);
    check("Meta qatorini qo'lda o'chirib bo'lmaydi — 409", (await api('DELETE', `/talim/sarf/${metaQ[0]!.id}`)).kod === 409);
    graphRejim = 'token';
    const m3 = await metaSarfiniSinxronla(businessId, 3);
    check('Meta: token xatosi aniq xabar bilan', (m3.xato ?? '').includes('Token'), String(m3.xato));
    const hl2 = await api('GET', '/talim/holat');
    check('holat: Meta xatosi ko\'rinadi', (hl2.j.sozlama.meta.xato ?? '').includes('Token'));
    const matn = await kunlikMatn(businessId);
    check('kunlik matn: asosiy qatorlar', matn.includes('Yangi lidlar') && matn.includes("To'lov qildi") && matn.includes('Operatorlar'), matn.slice(0, 200));
    check('kunlik matn: bugungi probniy (3) va to\'lov (1)', matn.includes('Probniyga yozildi: 3') && matn.includes("To'lov qildi: 1"), matn);
    const sinov = await api('POST', '/talim/kunlik/sinov');
    check('kunlik sinov: bot yo\'q — aniq sabab', sinov.kod === 200 && sinov.j.yuborildi === false && String(sinov.j.sabab).includes('Telegram'));

    // Guruh holati: sig'im to'ldi
    await api('PATCH', `/talim/guruhlar/${gr.id}`, { capacity: 1 });
    const g2 = await api('GET', '/talim/guruhlar');
    teng("sig'im to'lganda — «To'ldi»", (g2.j.qatorlar as J[])[0]?.holat, 'toldi');

    // ═══ J: DARS JADVALI ═══
    console.log('— J: dars jadvali —');
    const kunOffset = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    const sayxun = (await api('POST', '/talim/filiallar', { name: 'Sayxun filiali', shortName: 'Sayxun', rooms: 7, sort: 0 })).j.id as string;
    const stoma = (await api('POST', '/talim/filiallar', { name: 'Stomatologiya filiali', shortName: 'Stoma', rooms: 7, sort: 1 })).j.id as string;
    check('ikki filial yaratildi', Boolean(sayxun && stoma));
    const dcj = V('kunlar', 'Dush / Chor / Jum');
    const spsh = V('kunlar', 'Sesh / Pay / Shan');
    const gA = await api('POST', '/talim/guruhlar', { name: 'Stoma A', branchId: stoma, room: 3, course: V('kurs', 'Dasturlash'), teacherSeatId: ust2, audience: '1-kurs talabalari', days: dcj, time: V('vaqt', '17:00'), startDate: kunOffset(-10), capacity: 2, status: 'qabul_ochiq', dars: '12', probniy: '3' });
    check('A guruh (Stoma, 3-xona, Dush/Chor/Jum 17:00) yaratildi', gA.kod === 201, gA.body);
    await api('PATCH', `/deals/${D1}/jarayon`, { groupId: gA.j.id });
    const band = await api('POST', '/talim/guruhlar', { name: 'Stoma B', branchId: stoma, room: 3, course: V('kurs', 'Kiberxavfsizlik'), days: dcj, time: V('vaqt', '17:00'), capacity: 5 });
    teng('band blok — 409 va aniq xabar', [band.kod, band.j?.detail ?? band.j?.title], [409, '3-xona, Dush / Chor / Jum 17:00 - 18:30 band — Dasturlash, Jasur ustoz']);
    const gC = await api('POST', '/talim/guruhlar', { name: 'Stoma C', branchId: stoma, room: 1, course: V('kurs', 'Kiberxavfsizlik'), teacherSeatId: ust1, audience: '2-kurs', days: spsh, time: V('vaqt', '08:30'), startDate: kunOffset(5), capacity: 10, status: 'rejada' });
    check('C guruh (rejada, 5 kundan keyin)', gC.kod === 201, gC.body);
    const gD = await api('POST', '/talim/guruhlar', { name: 'Sayxun D', branchId: sayxun, room: 1, course: V('kurs', 'Dasturlash'), days: spsh, time: V('vaqt', '08:30'), startDate: kunOffset(-1), capacity: 4 });
    check("boshqa filialdagi o'sha blok — band emas", gD.kod === 201, gD.body);
    const gE = await api('POST', '/talim/guruhlar', { name: 'Stoma xonasiz', branchId: stoma, capacity: 4 });
    check('xonasiz guruh ham saqlanadi', gE.kod === 201);
    check("xona filial xonalaridan ko'p — 400", (await api('POST', '/talim/guruhlar', { name: 'x', branchId: stoma, room: 9, capacity: 3 })).kod === 400);

    const j1 = await api('GET', `/talim/jadval?filial=${stoma}`);
    check('jadval: 200', j1.kod === 200, j1.body.slice(0, 200));
    teng('jadval: Stoma, 2 ta blok', [j1.j.filial.shortName, (j1.j.bloklar as J[]).length], ['Stoma', 2]);
    const bA = (j1.j.bloklar as J[]).find((x) => x.groupId === gA.j.id)!;
    teng('A blok joyi: Dush/Chor/Jum, 17:00 (5-slot), 3-xona', [bA.kun, bA.slot, bA.xona], ['dcj', 4, 3]);
    teng('A blok: Faol, R=2, F=1 → «Fakt < Reja»', [bA.holat, bA.r, bA.f, bA.rang], ['Faol', 2, 1, 'kam']);
    teng('A blok: kurs, ustoz, kimga, dars, probniy', [bA.kurs, bA.ustoz, bA.kimga, bA.dars, bA.probniy], ['Dasturlash', 'Jasur ustoz', '1-kurs talabalari', '12', '3']);
    const bC = (j1.j.bloklar as J[]).find((x) => x.groupId === gC.j.id)!;
    teng("C blok: Rejada (sana kelmagan), binafsha", [bC.holat, bC.rang, bC.kun, bC.slot, bC.xona], ['Rejada', 'rejada', 'spsh', 0, 1]);
    teng('Jami — Dush/Chor/Jum, 3-xona: R 2 · F 1', j1.j.jami.kunlar.dcj['3'], { r: 2, f: 1 });
    teng('Jami — Sesh/Pay/Shan, 1-xona: R 10 · F 0', j1.j.jami.kunlar.spsh['1'], { r: 10, f: 0 });
    teng("O'quvchi (umumiy): R 12 · F 1, bajarilish 8.3%", j1.j.jami.umumiy, { r: 12, f: 1, foiz: 8.3 });
    teng('Bajarilish: 3-xona 50%, 2-xona R=0 → yo‘q', [j1.j.jami.xonalar['3'].foiz, j1.j.jami.xonalar['2'].foiz], [50, null]);
    teng('Rejadagi panel: C, qoldi 5 kun', (j1.j.rejada as J[]).map((x) => [x.kurs, x.qoldi, x.kun, x.vaqt, x.xona, x.kimga]), [['Kiberxavfsizlik', 5, 'Sesh / Pay / Shan', '08:30 - 10:00', 1, '2-kurs']]);
    check("joylashmagan: xonasiz guruh sababi bilan", (j1.j.joylashmagan as J[]).some((x) => x.groupId === gE.j.id && x.sabab === 'Xona tanlanmagan'));
    const j2 = await api('GET', `/talim/jadval?filial=${sayxun}`);
    teng('Sayxun filiali: faqat D guruh', (j2.j.bloklar as J[]).map((x) => x.groupId), [gD.j.id]);
    const j3 = await api('GET', `/talim/jadval?filial=${stoma}&oy=2020-01`);
    teng("2020-yanvar: guruhlar hali ochilmagan — blok yo'q", (j3.j.bloklar as J[]).length, 0);
    const kelajak = await withTenant(businessId, (tx) => darsJadvali(tx, { filial: stoma }, new Date(Date.now() + 6 * 86_400_000)));
    teng('6 kundan keyin: C guruh avtomatik «Faol», paneldan chiqadi', [kelajak.bloklar.find((x) => x.groupId === gC.j.id)?.holat, kelajak.rejada.length], ['Faol', 0]);
    const karta = await api('GET', `/talim/guruhlar/${gA.j.id}`);
    teng('guruh kartasi: o‘quvchilar va fakt', [karta.j.fakt, (karta.j.lidlar as J[]).map((x) => x.id)], [1, [D1]]);
    check("xonalar sonini band xonadan kamaytirib bo'lmaydi — 409", (await api('PATCH', `/talim/filiallar/${stoma}`, { rooms: 2 })).kod === 409);
    // Guruh yopilsa — blok bo'shaydi va yangi guruh joylasha oladi
    check('A guruh yopildi', (await api('PATCH', `/talim/guruhlar/${gA.j.id}`, { status: 'yopildi' })).kod === 200);
    const j4 = await api('GET', `/talim/jadval?filial=${stoma}`);
    check('yopilgan guruh bloki bo‘shadi', !(j4.j.bloklar as J[]).some((x) => x.groupId === gA.j.id));
    check("bo'shagan blokka yangi guruh", (await api('POST', '/talim/guruhlar', { name: 'Stoma B', branchId: stoma, room: 3, course: V('kurs', 'Kiberxavfsizlik'), days: dcj, time: V('vaqt', '17:00'), capacity: 5 })).kod === 201);
    check("operator jadvalni ko'radi", (await so(op1c, 'GET', `/talim/jadval?filial=${stoma}`)).kod === 200);
    check('operator filial yarata olmaydi — 403', (await so(op1c, 'POST', '/talim/filiallar', { name: 'x', shortName: 'x' })).kod === 403);
  } finally {
    await app.close();
    server.close();
    await cleanupTestDataQuietly(email);
    await closeDb();
  }
  console.log(`\n${pass} o'tdi, ${fail} yiqildi\n`);
  if (fail > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
