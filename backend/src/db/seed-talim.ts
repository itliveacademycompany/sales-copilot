import { eq, sql } from 'drizzle-orm';
import { buildApp } from '../http/app.js';
import { closeDb, withoutTenantIsolation } from './index.js';
import { appUser, crmStage } from './schema/index.js';

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * O'QUV MARKAZI — LOKAL DEMO MA'LUMOT (faqat ishlab chiqish uchun)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Ishga tushirish:  npx tsx src/db/seed-talim.ts
 * Kirish:           talim-demo@demo.local / demo-parol-12345  (faqat lokal baza)
 *
 * Haqiqiy API orqali (triggerlar, avtomatik bosqichlar, rollar ishlaydi):
 * 6 xodim, 4 guruh, ~90 lid oxirgi 45 kunda, probniy/1-dars, to'lov, rad,
 * ko'tarmadi, kechikkan qayta aloqa, 3 kampaniyaning kunlik sarfi.
 * Keyin har lidning hamma vaqtlari uning "yoshi"ga qarab orqaga suriladi.
 * Qayta ishga tushirilsa — eski demo biznes o'chiriladi va qaytadan yaratiladi.
 */

const EMAIL = 'talim-demo@demo.local';
const PAROL = 'demo-parol-12345';

let urug = 20261204;
const tasodif = () => {
  urug = (urug * 1103515245 + 12345) % 2147483648;
  return urug / 2147483648;
};
const tanla = <T>(xs: readonly T[]): T => xs[Math.floor(tasodif() * xs.length)]!;

async function main(): Promise<void> {
  // Eski demo — o'chiriladi (faqat shu email bilan yaratilgan biznes)
  await withoutTenantIsolation("seed: eski o'quv markazi demosini tozalash", async (tx) => {
    await tx.execute(sql`delete from business where id in (
      select m.business_id from business_member m join app_user u on u.id = m.user_id where u.email = ${EMAIL})`);
    await tx.execute(sql`delete from app_user where email = ${EMAIL}`);
  });

  const app = await buildApp();
  try {
    const reg = await app.inject({ method: 'POST', url: '/api/v1/auth/register', payload: { email: EMAIL, password: PAROL, displayName: 'Ravshan (rahbar)', businessName: 'IT Live Academy (demo)' } });
    if (reg.statusCode >= 300) throw new Error(reg.body);
    const cookie = { sid: reg.cookies.find((c) => c.name === 'sid')!.value };
    const businessId = (reg.json() as { businesses: { businessId: string }[] }).businesses[0]!.businessId;
    const base = `/api/v1/businesses/${businessId}`;
    const api = async <T = Record<string, unknown>>(method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, payload?: unknown): Promise<T> => {
      let r = await app.inject({ method, url: `${base}${url}`, cookies: cookie, ...(payload !== undefined ? { payload: payload as object } : {}) });
      // Global limit (300/daqiqa) — kutib, qayta urinadi (prod sozlamasiga tegilmaydi)
      while (r.statusCode === 429) {
        await new Promise((ok) => setTimeout(ok, 61_000));
        r = await app.inject({ method, url: `${base}${url}`, cookies: cookie, ...(payload !== undefined ? { payload: payload as object } : {}) });
      }
      if (r.statusCode >= 300) throw new Error(`${method} ${url}: ${r.body}`);
      return (r.body ? r.json() : {}) as T;
    };

    // Demo: onboarding ustasini o'tkazib yuborish (to'g'ridan-to'g'ri CRM ga)
    await withoutTenantIsolation('seed: demo onboarding tugagan', (tx) =>
      tx.execute(sql`update business set onboarding_step = 'done', onboarding_completed_at = now() where id = ${businessId}`),
    );
    await api('POST', '/crm-app/enable', { template: 'bosh' });
    const y = await api<{ pipelineId: string; maydonlar: Record<string, string> }>('POST', '/talim/yoqish');
    const M = y.maydonlar;
    const bosqichlar = await withoutTenantIsolation('seed: bosqichlar', (tx) => tx.select().from(crmStage).where(eq(crmStage.pipelineId, y.pipelineId)));
    const B = (m: string) => bosqichlar.find((b) => b.milestone === m)!.id;
    const maydonlar = await withoutTenantIsolation('seed: maydonlar', (tx) => tx.execute(sql`select id, options from crm_field where business_id = ${businessId}`));
    const V = (kalit: string, label: string) => {
      const f = (maydonlar as unknown as { id: string; options: { id: string; label: string }[] }[]).find((x) => x.id === M[kalit]);
      return f!.options.find((o) => o.label === label)!.id;
    };

    const seat = async (nom: string, roles: string[]) => {
      const s = await api<{ id: string }>('POST', '/seats', { displayName: nom });
      await api('PUT', '/talim/xodim-rollari', { seatId: s.id, roles });
      return s.id;
    };
    const op = [await seat('Sarvinoz', ['operator']), await seat('Maktuba', ['operator'])];
    const sot = [await seat('Bobur', ['sotuvchi']), await seat('Muxlisa', ['sotuvchi'])];
    const ust = [await seat('Dilnoza (ustoz)', ['ustoz']), await seat('Jasur (ustoz)', ['ustoz'])];

    const KURSLAR = ['Dasturlash', 'Kiberxavfsizlik', 'IT kids junior (6–8)', 'Kompyuter savodxonligi', "Sun'iy intellekt", 'Vibe coding'];
    const MANBALAR = ['Target', 'Target', 'Target', 'Instagram', 'Telegram', 'Tavsiya', 'Call-Center', 'Banner'];
    const HUDUDLAR = ['Guliston', 'Guliston', 'Sirdaryo', 'Jizzax', 'Boyovut'];
    const KASBLAR = ["O'quvchi", "O'quvchi", 'Talaba', 'Ishchi', 'Bekorchi', 'Tadbirkor'];
    const VAQTLAR = ['09:00', '10:00', '14:00', '15:00', '16:00', '18:00'];
    const ETIROZ = ['Qimmat', 'Qimmat', 'Masofa uzoq', 'Internet sekin', 'Eplash qiyin', 'Dars yoqmadi', 'Keyinroq o‘qiyman'];
    const KAMPANIYA = [
      { c: 'Kuz — Dasturlash', a: ['Video 1', 'Karusel'] },
      { c: 'IT kids — ota-onalar', a: ['Reels A', 'Reels B'] },
      { c: "Sun'iy intellekt — 18+", a: ['Banner AI'] },
    ];

    // Guruhlar
    const keyin = (kun: number) => new Date(Date.now() + kun * 86_400_000).toISOString().slice(0, 10);
    // Filiallar va guruhlar (dars jadvali bloklari)
    const sayxun = (await api<{ id: string }>('POST', '/talim/filiallar', { name: 'Sayxun filiali', shortName: 'Sayxun', rooms: 7, sort: 0 })).id;
    const stoma = (await api<{ id: string }>('POST', '/talim/filiallar', { name: 'Stomatologiya filiali', shortName: 'Stoma', rooms: 7, sort: 1 })).id;
    // Stoma fanlari — "Kurs" maydoniga qo'shiladi
    const kursMaydon = (maydonlar as unknown as { id: string; options: { id: string; label: string }[] }[]).find((x) => x.id === M.kurs)!;
    await api('PATCH', `/crm-fields/${M.kurs}`, { options: [...kursMaydon.options, { label: 'Biologiya' }, { label: 'Anatomiya' }, { label: 'Kimyo' }] });
    const yangiKurslar = (await withoutTenantIsolation('seed: kurs variantlari', (tx) => tx.execute(sql`select options from crm_field where id = ${M.kurs}`))) as unknown as { options: { id: string; label: string }[] }[];
    const K = (l: string) => yangiKurslar[0]!.options.find((o) => o.label === l)!.id;
    const DCJ = V('kunlar', 'Dush / Chor / Jum');
    const SPSH = V('kunlar', 'Sesh / Pay / Shan');
    const G = (o: Record<string, unknown>) => api('POST', '/talim/guruhlar', o);
    await G({ name: 'Dasturlash — dekabr', branchId: sayxun, room: 2, course: V('kurs', 'Dasturlash'), teacherSeatId: ust[1], audience: '14–18 yosh', days: SPSH, time: V('vaqt', '14:00'), startDate: keyin(4), capacity: 12, status: 'qabul_ochiq', responsibleSeatId: sot[0], dars: '0', probniy: '6' });
    await G({ name: 'IT kids junior — 2', branchId: sayxun, room: 1, course: V('kurs', 'IT kids junior (6–8)'), teacherSeatId: ust[0], audience: '6–8 yosh', days: DCJ, time: V('vaqt', '10:00'), startDate: keyin(-20), capacity: 8, status: 'boshlandi', responsibleSeatId: sot[1], dars: '9', probniy: '2' });
    await G({ name: 'Kiberxavfsizlik — 1', branchId: sayxun, room: 4, course: V('kurs', 'Kiberxavfsizlik'), teacherSeatId: ust[1], audience: 'Talabalar', days: DCJ, time: V('vaqt', '18:30'), startDate: keyin(20), capacity: 10, status: 'rejada', responsibleSeatId: sot[0] });
    await G({ name: 'Kompyuter savodxonligi — 5', branchId: sayxun, room: 3, course: V('kurs', 'Kompyuter savodxonligi'), teacherSeatId: ust[0], audience: 'Kattalar', days: SPSH, time: V('vaqt', '08:30'), startDate: keyin(-30), capacity: 10, status: 'boshlandi', responsibleSeatId: sot[1], dars: '12', probniy: '1' });
    await G({ name: "Sun'iy intellekt — 3", branchId: sayxun, room: 5, course: V('kurs', "Sun'iy intellekt"), teacherSeatId: ust[1], audience: '18+', days: DCJ, time: V('vaqt', '17:00'), startDate: keyin(-14), capacity: 6, status: 'boshlandi', responsibleSeatId: sot[0], dars: '6', probniy: '3' });
    await G({ name: 'Biologiya — A', branchId: stoma, room: 3, course: K('Biologiya'), teacherSeatId: ust[0], audience: '1-kurs talabalari', days: DCJ, time: V('vaqt', '17:00'), startDate: keyin(-25), capacity: 12, status: 'boshlandi', dars: '10', probniy: '2' });
    await G({ name: 'Anatomiya — B', branchId: stoma, room: 3, course: K('Anatomiya'), teacherSeatId: ust[1], audience: '1-kurs talabalari', days: SPSH, time: V('vaqt', '15:30'), startDate: keyin(11), capacity: 10, status: 'rejada' });
    await G({ name: 'Kimyo — 1', branchId: stoma, room: 1, course: K('Kimyo'), teacherSeatId: ust[0], audience: 'Abituriyentlar', days: DCJ, time: V('vaqt', '08:30'), startDate: keyin(-40), capacity: 8, status: 'boshlandi', dars: '15', probniy: '0' });
    await G({ name: 'Anatomiya — 2-kurs', branchId: stoma, room: 6, course: K('Anatomiya'), teacherSeatId: ust[1], audience: '2-kurs talabalari', days: SPSH, time: V('vaqt', '18:30'), startDate: keyin(3), capacity: 9, status: 'rejada' });
    const guruhlar = await api<{ qatorlar: { id: string; course: string; days: string; time: string }[] }>('GET', '/talim/guruhlar');

    const ISMLAR = ['Aziz', 'Dilshod', 'Madina', 'Shahzoda', 'Jahongir', 'Nilufar', 'Otabek', 'Gulnoza', 'Sardor', 'Malika', 'Bekzod', 'Zarina', 'Ulugbek', 'Kamola', 'Javohir', 'Sevara', 'Asadbek', 'Dildora', 'Islom', 'Muslima'];
    const FAMILIYA = ['Karimov', 'Toshmatova', 'Rahimov', 'Yusupova', 'Ergashev', 'Saidova', 'Nazarov', 'Qodirova'];
    const surish: { id: string; kun: number }[] = [];
    const vaqt = (soat = 2) => new Date(Date.now() + soat * 3_600_000).toISOString();

    for (let i = 0; i < 92; i++) {
      const kun = Math.floor(tasodif() * 45);
      const kurs = tanla(KURSLAR);
      const manba = tanla(MANBALAR);
      const kamp = manba === 'Target' ? tanla(KAMPANIYA) : null;
      const opId = op[i % 2]!;
      const fields: Record<string, unknown> = {
        [M.kurs!]: V('kurs', kurs),
        [M.manba!]: V('manba', manba),
        [M.hudud!]: V('hudud', tanla(HUDUDLAR)),
        [M.kasb!]: V('kasb', tanla(KASBLAR)),
        [M.kunlar!]: V('kunlar', tanla(['Dush / Chor / Jum', 'Sesh / Pay / Shan'])),
        [M.vaqt!]: V('vaqt', tanla(VAQTLAR)),
        [M.yosh!]: kurs.startsWith('IT kids') ? 6 + Math.floor(tasodif() * 3) : 14 + Math.floor(tasodif() * 20),
      };
      const nom = `${tanla(ISMLAR)} ${tanla(FAMILIYA)}`;
      const d = await api<{ id: string }>('POST', '/deals', {
        name: nom,
        pipelineId: y.pipelineId,
        stageId: B('yangi'),
        responsibleSeatId: opId,
        contact: { name: nom, phone: `+9989${String(10_000_000 + i * 7919).slice(0, 8)}` },
        fields,
      });
      surish.push({ id: d.id, kun });
      if (kamp) await api('PATCH', `/deals/${d.id}/jarayon`, { ad: { campaignName: kamp.c, adName: tanla(kamp.a) } });
      const kochir = (m: string) => api('POST', `/deals/${d.id}/move`, { stageId: B(m) });
      const etiroz = async () => {
        const k = await api<{ deal: { version: number } }>('GET', `/deals/${d.id}`);
        await api('PATCH', `/deals/${d.id}`, { version: k.deal.version, fields: { [M.etiroz!]: V('etiroz', tanla(ETIROZ)) } });
      };
      const r = tasodif();
      if (kun < 1 && r < 0.5) continue; // bugungi yangi lidlar — tegilmagan
      if (r < 0.12) {
        await kochir('kotarmadi');
        if (tasodif() < 0.6) await api('PATCH', `/deals/${d.id}/jarayon`, { nextContactAt: vaqt(-30 - Math.floor(tasodif() * 40)) });
        continue;
      }
      if (r < 0.2) {
        await kochir('sifatsiz');
        continue;
      }
      await kochir('qongiroq');
      if (r < 0.3) {
        await kochir('qayta_aloqa');
        await api('PATCH', `/deals/${d.id}/jarayon`, { nextContactAt: vaqt(tasodif() < 0.5 ? -5 : 20) });
        continue;
      }
      if (r < 0.37) {
        await etiroz();
        await kochir('rad');
        continue;
      }
      const p = await api<{ id: string }>('POST', `/deals/${d.id}/probniy`, { kind: 'probniy', scheduledAt: vaqt(1), teacherSeatId: tanla(ust), sotuvchiSeatId: tanla(sot) });
      const r2 = tasodif();
      if (kun < 2 && r2 < 0.5) continue; // probniy hali bo'lmagan
      if (r2 < 0.22) {
        await api('PATCH', `/talim/probniy/${p.id}`, { attended: false });
        continue;
      }
      await api('PATCH', `/talim/probniy/${p.id}`, { attended: true });
      const r3 = tasodif();
      if (r3 < 0.25) {
        await etiroz();
        await api('PATCH', `/talim/probniy/${p.id}`, { result: 'rad' });
        continue;
      }
      if (r3 < 0.35) {
        await api('PATCH', `/talim/probniy/${p.id}`, { result: 'oylab_koradi' });
        continue;
      }
      await api('PATCH', `/talim/probniy/${p.id}`, { result: 'dars_sotildi' });
      const mos = guruhlar.qatorlar.find((g) => g.course === fields[M.kurs!]);
      if (mos) await api('PATCH', `/deals/${d.id}/jarayon`, { groupId: mos.id });
      const r4 = tasodif();
      if (r4 < 0.15) continue; // 1-darsni kutyapti
      const b = await api<{ id: string }>('POST', `/deals/${d.id}/probniy`, { kind: 'birinchi_dars', scheduledAt: vaqt(3), teacherSeatId: tanla(ust) });
      if (r4 < 0.25) {
        await api('PATCH', `/talim/probniy/${b.id}`, { attended: false });
        continue;
      }
      await api('PATCH', `/talim/probniy/${b.id}`, { attended: true, result: tasodif() < 0.8 ? 'kurs_sotildi' : 'oylab_koradi' });
      if (tasodif() < 0.75) await kochir('tolov');
    }

    // Vaqtlarni orqaga surish: har lid o'z "yoshi"ga ko'ra (tarix, probniy, hodisalar ham)
    await withoutTenantIsolation("seed: demo vaqtlarini orqaga surish", async (tx) => {
      for (const s of surish) {
        if (!s.kun) continue;
        const iv = sql`(${s.kun} * interval '1 day')`;
        await tx.execute(sql`update deal set created_at = created_at - ${iv}, stage_entered_at = stage_entered_at - ${iv}, updated_at = updated_at - ${iv},
          closed_at = closed_at - ${iv}, next_contact_at = case when next_contact_at < now() then next_contact_at - ${iv} * 0 else next_contact_at end where id = ${s.id}`);
        await tx.execute(sql`update crm_stage_history set changed_at = changed_at - ${iv} where deal_id = ${s.id}`);
        await tx.execute(sql`update crm_trial set scheduled_at = scheduled_at - ${iv} + interval '20 hours', created_at = created_at - ${iv}, updated_at = updated_at - ${iv} + interval '20 hours' where deal_id = ${s.id}`);
        await tx.execute(sql`update deal_event set created_at = created_at - ${iv} where deal_id = ${s.id}`);
      }
      // Bosqichlar orasida "turish vaqti" — tarixni bir necha soatga yoyish
      await tx.execute(sql`update crm_stage_history h set changed_at = h.changed_at + (x.rn * interval '9 hours')
        from (select id, row_number() over (partition by deal_id order by changed_at) - 1 as rn from crm_stage_history where business_id = ${businessId}) x
        where x.id = h.id and h.business_id = ${businessId} and h.changed_at + (x.rn * interval '9 hours') < now()`);
    });

    // Stoma guruhlariga ham o'quvchi (to'lagan lidlar) — jadvalda ranglar ko'rinsin:
    // Biologiya (R 12) → 5 ta "Fakt < Reja", Kimyo (R 8) → 9 ta "Fakt > Reja", IT kids (R 8) → 8 ta "Reja = Fakt"
    await withoutTenantIsolation("seed: guruhlarga o'quvchi", async (tx) => {
      const biriktir = (nom: string, n: number) => tx.execute(sql`
        update deal set group_id = (select id from crm_group where business_id = ${businessId} and name = ${nom})
        where id in (select d.id from deal d join crm_stage s on s.id = d.stage_id
          where d.business_id = ${businessId} and s.kind = 'won' and d.group_id is null and d.deleted_at is null order by d.created_at limit ${n})`);
      await biriktir('Biologiya — A', 5);
      await biriktir('Kimyo — 1', 9);
      await tx.execute(sql`update deal set group_id = null where business_id = ${businessId} and group_id = (select id from crm_group where business_id = ${businessId} and name = 'IT kids junior — 2')`);
      await biriktir('IT kids junior — 2', 8);
    });

    // Reklama sarfi: oxirgi 45 kun, har kampaniya/reklama
    for (let k = 0; k < 45; k++) {
      const kun = new Date(Date.now() - k * 86_400_000).toISOString().slice(0, 10);
      for (const c of KAMPANIYA) {
        for (const a of c.a) await api('POST', '/talim/sarf', { day: kun, campaignName: c.c, adName: a, spend: Math.round((3 + tasodif() * 9) * 100) / 100 });
      }
    }
    const u = await withoutTenantIsolation('seed: rahbar', (tx) => tx.select({ id: appUser.id }).from(appUser).where(eq(appUser.email, EMAIL)));
    console.log(`\nDemo tayyor: ${surish.length} lid. Kirish: ${EMAIL} / ${PAROL}  (user ${u[0]?.id})\n`);
  } finally {
    await app.close();
    await closeDb();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
