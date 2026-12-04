import { sql } from 'drizzle-orm';
import { withoutTenantIsolation, withTenant } from '../../db/index.js';
import { alertPrefsSchema } from '../../business/settings.js';
import { manzillarniTop, telegramTargetsSchema } from '../../business/channels.js';
import { decryptSecret } from '../../crypto/secrets.js';
import { sendTelegramMessage } from '../../telegram/send.js';
import { bugungiSana, filtrSxemasi, kontekstniOl } from './dvigatel.js';
import { bugungiIshlar, kpi, xodimlar } from './hisobot.js';
import { talimSozlamasi, talimSozlamasiniYoz } from './sozlama.js';

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * KUNLIK LID HISOBOTI — har kuni (standart 20:00) rahbarga Telegram'ga
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Matn LLM'siz, deterministik (`reports/daily.ts` bilan bir tamoyil): bugungi
 * yangi lidlar, probniyga yozilgan/kelgan, to'lovlar, operatorlar reytingi va
 * ertangi ishlar. Manzil — "Bildirishnomalar"dagi kunlik hisobot kanallari
 * (yoki eski `reportChatId`), bot — biznesning Telegram boti.
 * Bir kunda bir marta: `talim.kunlik.oxirgi` = yuborilgan sana.
 */

const doiraHammasi = { korish: 'all', yozish: 'all', seatId: null } as const;

export async function kunlikMatn(businessId: string, hozir = new Date()): Promise<string> {
  return withTenant(businessId, async (tx) => {
    const k = await kontekstniOl(tx, { filtr: filtrSxemasi.parse({ davr: 'bugun', rejim: 'faollik' }), doira: doiraHammasi, hozir });
    const [kp, xod, bug, seatlar, biz] = await Promise.all([
      kpi(tx, k),
      xodimlar(tx, k),
      bugungiIshlar(tx, k),
      tx.execute(sql`select id, display_name from seat`) as unknown as Promise<{ id: string; display_name: string }[]>,
      tx.execute(sql`select name from business limit 1`) as unknown as Promise<{ name: string }[]>,
    ]);
    const ism = new Map(seatlar.map((s) => [s.id, s.display_name]));
    const nomi = (id: string | null) => (id ? (ism.get(id) ?? '—') : 'Biriktirilmagan');
    const qatorlar: string[] = [];
    qatorlar.push(`📊 ${biz[0]?.name ?? ''} — kunlik lid hisoboti (${k.davr.dan})`);
    qatorlar.push('');
    qatorlar.push(`🆕 Yangi lidlar: ${kp.yangiLidlar.qiymat ?? 0}`);
    qatorlar.push(`📝 Probniyga yozildi: ${kp.probniygaYozilgan.qiymat ?? 0}`);
    qatorlar.push(`🚶 Probniyga keldi: ${kp.probniygaKelgan.qiymat ?? 0}`);
    qatorlar.push(`💰 To'lov qildi: ${kp.tolovQilgan.qiymat ?? 0}`);
    qatorlar.push(`⏰ Muddati o'tgan qayta aloqa: ${kp.kechikkan.qiymat ?? 0}`);
    const reyting = [...xod.operatorlar]
      .filter((o) => o.seatId)
      .sort((a, b) => b.tolov - a.tolov || b.keldi - a.keldi || b.yozildi - a.yozildi || b.qongiroq - a.qongiroq)
      .slice(0, 10);
    if (reyting.length) {
      qatorlar.push('');
      qatorlar.push('🏆 Operatorlar (bugun):');
      reyting.forEach((o, i) =>
        qatorlar.push(`${i + 1}. ${nomi(o.seatId)} — lid ${o.lid}, qo'ng'iroq ${o.qongiroq}, probniy ${o.yozildi}/${o.keldi}, to'lov ${o.tolov}`),
      );
    }
    const sotuvchi = xod.sotuvchilar.filter((s) => s.seatId && (s.keldi || s.tolov)).sort((a, b) => b.tolov - a.tolov).slice(0, 10);
    if (sotuvchi.length) {
      qatorlar.push('');
      qatorlar.push('🤝 Sotuvchilar (bugun):');
      sotuvchi.forEach((s, i) => qatorlar.push(`${i + 1}. ${nomi(s.seatId)} — tashrif ${s.keldi}, 1-dars sotildi ${s.darsYozildi}, to'lov ${s.tolov}`));
    }
    const kechikkan = bug.filter((b) => b.kechikkan > 0).sort((a, b) => b.kechikkan - a.kechikkan).slice(0, 5);
    if (kechikkan.length) {
      qatorlar.push('');
      qatorlar.push("⚠️ Qayta aloqasi kechikkanlar:");
      kechikkan.forEach((b) => qatorlar.push(`• ${nomi(b.seatId)}: ${b.kechikkan} ta`));
    }
    return qatorlar.join('\n');
  });
}

interface Manzil {
  businessId: string;
  tz: string;
  botToken: Buffer | null;
  chatIds: string[];
}

async function manzillar(businessId?: string): Promise<Manzil[]> {
  const rows = (await withoutTenantIsolation("talim: kunlik lid hisoboti — bizneslar va Telegram manzillari", (tx) =>
    tx.execute(sql`
      select b.id, coalesce(b.timezone, 'Asia/Tashkent') as tz, b.alert_prefs,
        i.config ->> 'reportChatId' as report_chat_id, i.config -> 'telegramTargets' as targets, i.credentials_encrypted as bot
      from business b
      join crm_setting cs on cs.business_id = b.id
      left join integration i on i.business_id = b.id and i.kind = 'telegram_bot' and i.status = 'connected'
      where b.deleted_at is null and ${businessId ? sql`b.id = ${businessId}` : sql`coalesce((cs.data #>> '{talim,kunlik,yoqilgan}')::boolean, false)`}`),
  )) as unknown as { id: string; tz: string; alert_prefs: unknown; report_chat_id: string | null; targets: unknown; bot: Buffer | null }[];
  return rows.map((r) => {
    const prefs = alertPrefsSchema.parse(r.alert_prefs ?? {});
    const m = manzillarniTop(prefs.channels, telegramTargetsSchema.parse(r.targets ?? {}), 'daily_report');
    return { businessId: r.id, tz: r.tz, botToken: r.bot, chatIds: m.length ? m : r.report_chat_id ? [r.report_chat_id] : [] };
  });
}

export async function kunlikYubor(businessId: string, hozir = new Date()): Promise<{ yuborildi: boolean; sabab?: string; matn?: string }> {
  const [m] = await manzillar(businessId);
  if (!m) return { yuborildi: false, sabab: 'Biznes topilmadi' };
  const matn = await kunlikMatn(businessId, hozir);
  if (!m.botToken) return { yuborildi: false, sabab: "Telegram bot ulanmagan (Sozlamalar → Telegram)", matn };
  if (!m.chatIds.length) return { yuborildi: false, sabab: "Kunlik hisobot uchun Telegram chat tanlanmagan (Sozlamalar → Bildirishnomalar)", matn };
  const token = decryptSecret(m.botToken);
  const xatolar: string[] = [];
  let ketdi = false;
  for (const chat of m.chatIds) {
    const r = await sendTelegramMessage(token, chat, matn);
    if (r.ok) ketdi = true;
    else xatolar.push(r.error ?? 'xato');
  }
  return ketdi ? { yuborildi: true, matn } : { yuborildi: false, sabab: xatolar.join('; '), matn };
}

/** Fon ishi (har daqiqada): soati kelgan va bugun hali yuborilmagan bizneslar. */
export async function kunlikTiki(hozir = new Date()): Promise<{ businessId: string; yuborildi: boolean; sabab?: string }[]> {
  const natija: { businessId: string; yuborildi: boolean; sabab?: string }[] = [];
  for (const m of await manzillar()) {
    try {
      const s = await withTenant(m.businessId, (tx) => talimSozlamasi(tx));
      if (!s.kunlik.yoqilgan || !s.pipelineId) continue;
      const bugun = bugungiSana(m.tz, hozir);
      if (s.kunlik.oxirgi === bugun) continue;
      const soat = new Intl.DateTimeFormat('en-GB', { timeZone: m.tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(hozir);
      if (soat < s.kunlik.soat) continue;
      // Avval belgilanadi: yuborishda xato bo'lsa ham bir kunda qayta-qayta urinmaydi
      await withTenant(m.businessId, async (tx) => {
        const y = await talimSozlamasi(tx);
        y.kunlik = { ...y.kunlik, oxirgi: bugun };
        await talimSozlamasiniYoz(tx, m.businessId, y);
      });
      const r = await kunlikYubor(m.businessId, hozir);
      natija.push({ businessId: m.businessId, yuborildi: r.yuborildi, sabab: r.sabab });
    } catch (e) {
      natija.push({ businessId: m.businessId, yuborildi: false, sabab: e instanceof Error ? e.message : String(e) });
    }
  }
  return natija;
}
