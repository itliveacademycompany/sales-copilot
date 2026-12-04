import { randomBytes } from 'node:crypto';
import { config } from '../config.js';
import { analyzeConversation } from '../ai/analyze.js';
import { getActiveLlm, LlmRefusalError, type LlmClient } from '../ai/llm.js';
import { runBillingTick } from '../billing/engine.js';
import { dispatchTaskExports } from '../integrations/crm-export.js';
import { dispatchCrmWriteback } from '../integrations/crm/yozish.js';
import { crmLidlarniSinxronla } from '../integrations/crm/lidlar.js';
import { avtomatikaTiki } from '../crm/avtomatika.js';
import { kunlikTiki } from '../crm/talim/kunlik.js';
import { metaSarfTiki } from '../crm/talim/reklama.js';
import { capiNavbatgaQoy, capiYubor } from '../crm/metaLeadAds/capi.js';
import { metaLidlariniIshla } from '../crm/metaLeadAds/ishlov.js';
import { eskiSessiyalarniTozala } from '../crm/metaLeadAds/oauth.js';
import { qongiroqlardanQabul } from '../crm/qabul.js';
import { oldindanTranskriptQil, qongiroqlarniQaytaIshla, sinxronla } from '../integrations/moizvonki.js';
import { runDailyReportTick } from '../reports/daily.js';
import { markOverdueCommitments } from './maintenance.js';
import { dispatchAlertNotifications } from './notify.js';
import { claimNextJob, completeJob, failJob, heartbeatJob, reclaimStuckJobs } from './queue.js';
import { sweepIdleSessions } from './scheduler.js';

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * WORKER — navbatni bajaruvchi sikl
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Alohida jarayon EMAS, server ichida ishlaydi. Yakka dasturchi uchun
 * "bitta jarayon = bitta deploy" — worker'ni alohida boshqarish,
 * kuzatish va qayta ishga tushirish yuki yo'q. Yuk oshsa, xuddi shu kod
 * WORKER_ENABLED=false server + alohida worker jarayoni bo'lib ajraladi.
 */

const workerId = `worker-${randomBytes(4).toString('hex')}`;

/** Ish qulfini yangilash oralig'i. `reclaimStuckJobs` chegarasi (10 daq) undan ancha katta. */
const YURAK_MS = 60_000;

export interface TickResult {
  processed: boolean;
  jobId?: string;
  conversationId?: string;
  outcome?: string;
  error?: string;
}

/**
 * Bitta ishni olib bajarish. Testlar shu funksiyani mock LLM bilan
 * to'g'ridan-to'g'ri chaqiradi — sikl va taymerlarsiz.
 */
export async function runWorkerTick(llm?: LlmClient, id: string = workerId): Promise<TickResult> {
  const job = await claimNextJob(id);
  if (!job) return { processed: false };

  // Uzun tahlil "osilgan" deb qayta olinmasin (queue.ts → heartbeatJob).
  const yurak = setInterval(() => {
    heartbeatJob(job.id, id).catch(() => undefined);
  }, YURAK_MS);
  yurak.unref();

  try {
    const client = llm ?? (await getActiveLlm());
    const result = await analyzeConversation(client, job.businessId, job.conversationId);
    await completeJob(job.id);
    return {
      processed: true,
      jobId: job.id,
      conversationId: job.conversationId,
      outcome: result.status,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // Rad etilgan so'rovni qayta urinish foydasiz — darhol DLQ.
    if (err instanceof LlmRefusalError) {
      job.attempts = job.maxAttempts;
    }
    const fate = await failJob(job, message);
    return {
      processed: true,
      jobId: job.id,
      conversationId: job.conversationId,
      outcome: fate,
      error: message,
    };
  } finally {
    clearInterval(yurak);
  }
}

let stopRequested = false;
let loopPromise: Promise<void> | null = null;

/**
 * Moi Zvonki ishlari — siklni KUTDIRMASDAN, fonda.
 *
 * Bitta qo'ng'iroqni baholash (yozuvni yuklash + STT + LLM) o'nlab
 * soniya oladi. Sikl uni `await` qilsa, shu vaqt ichida Telegram tahlili
 * ham, bildirishnomalar ham to'xtab turardi. Shuning uchun ish fonda
 * boshlanadi, bayroq esa oldingisi tugamaguncha yangisini boshlatmaydi —
 * bir vaqtda ikki nusxa ishlab, bir qo'ng'iroqni ikki marta olmasin.
 */
let mzSinxronBand = false;
/** CRM lidlari importi davom etyaptimi — birinchi to'liq import bir necha daqiqa olishi mumkin. */
let crmLidBand = false;
let crmIchkiBand = false;
let mzQaytaIshlashBand = false;
let mzSttBand = false;
/** Meta Lead Ads hodisalari ishlanyaptimi (lid ma'lumoti Graph'dan olinadi). */
let metaBand = false;
/** Meta Conversions API navbati (bitim natijasi → Meta). */
let capiBand = false;
/** O'quv markazi: kunlik lid hisoboti (Telegram) va Meta reklama sarfi — bir vaqtda bittadan. */
let talimBand = false;

/** Server bilan birga ishga tushadigan doimiy sikl. */
export function startWorkerLoop(log: {
  info: (obj: unknown, msg?: string) => void;
  error: (obj: unknown, msg?: string) => void;
}): void {
  stopRequested = false;

  const mainLoop = (async () => {
    let lastSweep = 0;
    let lastNotify = 0;
    let lastMzSync = 0;
    let lastCrmLid = 0;
    let lastCrmIchki = 0;
    let lastMzProcess = 0;
    let lastMzStt = 0;
    let lastReclaim = 0;
    let lastBilling = 0;
    let lastReport = 0;
    let lastMeta = 0;
    let lastCapi = 0;
    let lastTalim = 0;

    while (!stopRequested) {
      try {
        const now = Date.now();

        // Jim sessiyalarni navbatga qo'yish — har 30 soniyada.
        if (now - lastSweep > 30_000) {
          lastSweep = now;
          const queued = await sweepIdleSessions();
          if (queued > 0) log.info({ queued }, 'scheduler: sessiyalar navbatga qo\'yildi');
        }

        /**
         * Ogohlantirish bildirishnomalari — har 20 soniyada.
         *
         * Tahlildan tez-tez: qizil bayroq haqida rahbar 5 daqiqadan
         * keyin emas, darhol bilishi kerak. Ish yo'q bo'lsa so'rov
         * arzon — indeks bo'yicha bo'sh natija.
         */
        if (now - lastNotify > 20_000) {
          lastNotify = now;
          const n = await dispatchAlertNotifications();
          if (n.sent > 0 || n.failed > 0) {
            log.info(n, 'bildirishnoma: ogohlantirishlar tarqatildi');
          }

          /**
           * Vazifalarni CRM ga yuborish — xuddi shu ritmda.
           *
           * Ogohlantirish bilan bir tikda: ikkalasi ham tashqi HTTP va
           * ikkalasi ham "yangi yozuv bormi" degan arzon so'rov bilan
           * boshlanadi. Alohida taymer qo'shish faqat kod murakkabligini
           * oshirardi.
           */
          const e = await dispatchTaskExports();
          if (e.sent > 0 || e.failed > 0) {
            log.info(e, 'CRM: vazifalar yuborildi');
          }

          /**
           * Ulangan CRM ga (amoCRM, Bitrix24…) tahlil natijasi: sdelkaga
           * izoh va menejerga vazifa. Xato bitta CRM ni to'xtatadi, butun
           * worker'ni emas.
           */
          const c = await dispatchCrmWriteback().catch((err: unknown) => {
            log.error({ err }, 'CRM: yozish yiqildi');
            return null;
          });
          if (c && (c.yozildi > 0 || c.xato > 0)) {
            log.info(c, 'CRM: tahlil natijalari yozildi');
          }
        }

        /**
         * Moi Zvonki: yangi qo'ng'iroqlarni olish — har 2 daqiqada,
         * kutayotganlarni baholash — har 15 soniyada (bir tikda MOIZVONKI_PARALLEL tadan, standart 2).
         * Ikkalasi ham fonda — sabab yuqoridagi bayroqlar izohida.
         */
        /**
         * CRM lidlari (sdelkalar) — har daqiqada, fonda. O'zgarish bo'lmasa
         * bitta arzon so'rov; birinchi import tikma-tik davom etadi.
         */
        /**
         * Ichki CRM — har 30 soniyada, fonda: avtomatika qoidalari (bosqichda
         * N daqiqa qolganda vazifa, navbat bilan mas'ul…) va yangi Deal Mind
         * qo'ng'iroqlaridan "Saralanmagan" murojaatlar. Bitta biznes xatosi
         * qolganlarini to'xtatmaydi.
         */
        if (now - lastCrmIchki > 30_000 && !crmIchkiBand) {
          lastCrmIchki = now;
          crmIchkiBand = true;
          void (async () => {
            const q = await qongiroqlardanQabul();
            const qoshildi = q.reduce((n, x) => n + x.qoshildi, 0);
            if (qoshildi > 0) log.info({ qoshildi }, "CRM: qo'ng'iroqlardan saralanmagan murojaatlar");
            for (const x of q) if (x.xato) log.error({ businessId: x.businessId, xato: x.xato }, 'CRM: qabul xatosi');
            const a = await avtomatikaTiki();
            const bajarildi = a.reduce((n, x) => n + x.bajarildi, 0);
            if (bajarildi > 0) log.info({ bajarildi }, 'CRM: avtomatika qoidalari bajarildi');
            for (const x of a) if (x.xato) log.error({ businessId: x.businessId, xato: x.xato }, 'CRM: avtomatika xatosi');
          })()
            .catch((err: unknown) => log.error({ err }, 'CRM: ichki fon ishlari yiqildi'))
            .finally(() => {
              crmIchkiBand = false;
            });
        }

        /**
         * Meta Lead Ads — har 5 soniyada, fonda: webhook saqlagan hodisalar
         * uchun lid ma'lumoti Graph API'dan olinadi va "Saralanmagan"ga
         * yoziladi. Navbat bo'sh bo'lsa — bitta arzon so'rov.
         */
        if (now - lastMeta > 5_000 && !metaBand) {
          lastMeta = now;
          metaBand = true;
          void metaLidlariniIshla()
            .then((r) => {
              if (r.done || r.retry || r.authWait || r.failed) log.info(r, 'meta lead ads: hodisalar ishlandi');
            })
            .catch((err: unknown) => log.error({ err }, 'meta lead ads: navbat yiqildi'))
            .finally(() => {
              metaBand = false;
            });
        }

        /**
         * Meta Conversions API — har 20 soniyada, fonda: bosqichga kirgan
         * bitimlar navbatga qo'yiladi va Meta'ga yuboriladi (amoCRM'dagi
         * tashqi CAPI vidjeti o'rni). Qoida bo'lmasa — ikkita arzon so'rov.
         */
        if (now - lastCapi > 20_000 && !capiBand) {
          lastCapi = now;
          capiBand = true;
          void capiNavbatgaQoy()
            .then(() => capiYubor())
            .then((r) => {
              if (r.yuborildi || r.otkazildi || r.xato) log.info(r, 'meta capi: hodisalar yuborildi');
            })
            .catch((err: unknown) => log.error({ err }, 'meta capi: navbat yiqildi'))
            .finally(() => {
              capiBand = false;
            });
        }

        /**
         * O'quv markazi — har daqiqada, fonda: soati kelgan bizneslarga kunlik
         * lid hisoboti (bir kunda bir marta) va reklama sarfini Meta'dan olish
         * (har biznes uchun 6 soatda bir marta — ichida tekshiriladi).
         */
        if (now - lastTalim > 60_000 && !talimBand) {
          lastTalim = now;
          talimBand = true;
          void (async () => {
            const k = await kunlikTiki();
            for (const x of k) {
              if (x.yuborildi) log.info({ businessId: x.businessId }, "talim: kunlik lid hisoboti yuborildi");
              else log.error({ businessId: x.businessId, sabab: x.sabab }, "talim: kunlik lid hisoboti yuborilmadi");
            }
            const m = await metaSarfTiki();
            for (const x of m) {
              if (x.xato) log.error({ businessId: x.businessId, xato: x.xato }, 'talim: Meta reklama sarfi olinmadi');
              else if (x.qatorlar) log.info({ businessId: x.businessId, qatorlar: x.qatorlar }, 'talim: Meta reklama sarfi yangilandi');
            }
          })()
            .catch((err: unknown) => log.error({ err }, "talim: fon ishlari yiqildi"))
            .finally(() => {
              talimBand = false;
            });
        }

        if (now - lastCrmLid > 60_000 && !crmLidBand) {
          lastCrmLid = now;
          crmLidBand = true;
          void crmLidlarniSinxronla()
            .then((r) => {
              const saqlandi = r.reduce((n, x) => n + x.saqlandi, 0);
              if (saqlandi > 0) log.info({ saqlandi }, 'CRM: lidlar yangilandi');
              for (const x of r) {
                if (x.xato) log.error({ businessId: x.businessId, xato: x.xato }, 'CRM: lidlar importi xatosi');
                if (x.ochirildi) log.info({ businessId: x.businessId, ochirildi: x.ochirildi }, "CRM: o'chirilgan sdelkalar savatga olindi");
                if (x.ochirishOtkazildi) {
                  log.error({ businessId: x.businessId, bolak: x.ochirishOtkazildi }, "CRM: bo'lakning hammasi yo'q chiqdi — shubhali, o'chirilmadi");
                }
              }
            })
            .catch((err: unknown) => log.error({ err }, 'CRM: lidlar importi yiqildi'))
            .finally(() => {
              crmLidBand = false;
            });
        }

        if (now - lastMzSync > 120_000 && !mzSinxronBand) {
          lastMzSync = now;
          mzSinxronBand = true;
          void sinxronla()
            .then((r) => {
              const saqlandi = r.reduce((n, x) => n + x.saqlandi, 0);
              if (saqlandi > 0) log.info({ saqlandi }, 'moizvonki: yangi qo\'ng\'iroqlar olindi');
              for (const x of r) {
                if (x.xato) log.error({ businessId: x.businessId, xato: x.xato }, 'moizvonki: sinxronlash xatosi');
              }
            })
            .catch((err: unknown) => log.error({ err }, 'moizvonki: sinxronlash yiqildi'))
            .finally(() => {
              mzSinxronBand = false;
            });
        }
        /**
         * STT — baholashdan ALOHIDA oqim: navbatdagi qo'ng'iroqlarni LLM'ni
         * kutmasdan transkript qilib chiqaveradi. Ish bo'lsa darhol keyingi
         * partiyani oladi (10 s kutmasdan) — butun navbat imkon qadar tez
         * transkript bo'ladi.
         */
        if (now - lastMzStt > 10_000 && !mzSttBand) {
          lastMzStt = now;
          mzSttBand = true;
          void oldindanTranskriptQil()
            .then((r) => {
              if (r.transkript > 0 || r.xato > 0) {
                log.info(r, 'moizvonki: qo\'ng\'iroqlar transkript qilindi');
                lastMzStt = 0; // navbatda yana bor bo'lishi mumkin — kutmasdan davom
              }
            })
            .catch((err: unknown) => log.error({ err }, 'moizvonki: transkript yiqildi'))
            .finally(() => {
              mzSttBand = false;
            });
        }
        if (now - lastMzProcess > 15_000 && !mzQaytaIshlashBand) {
          lastMzProcess = now;
          mzQaytaIshlashBand = true;
          void qongiroqlarniQaytaIshla({ faqatTranskriptlangan: true })
            .then((r) => {
              if (r.qayta > 0) log.info(r, 'moizvonki: qo\'ng\'iroqlar baholandi');
              if (r.pauza > 0) log.error(r, 'moizvonki: AI limiti — baholash 15 daqiqaga to\'xtatildi, qo\'ng\'iroqlar navbatda');
            })
            .catch((err: unknown) => log.error({ err }, 'moizvonki: baholash yiqildi'))
            .finally(() => {
              mzQaytaIshlashBand = false;
            });
        }

        // Osilgan ishlar + muddati o'tgan va'dalar — har 5 daqiqada.
        if (now - lastReclaim > 300_000) {
          lastReclaim = now;
          const reclaimed = await reclaimStuckJobs();
          if (reclaimed > 0) log.info({ reclaimed }, 'queue: osilgan ishlar qaytarildi');
          const missed = await markOverdueCommitments();
          if (missed > 0) log.info({ missed }, 'maintenance: muddati o\'tgan va\'dalar belgilandi');
          await eskiSessiyalarniTozala().catch((err: unknown) => log.error({ err }, 'meta lead ads: sessiyalarni tozalash yiqildi'));
        }

        // Billing tsikli (TZ 3.10) — har soatda. Idempotent, chastota
        // aniqligi shart emas: sinov/davr chegarasi soatlab emas,
        // kunlab o'lchanadi.
        if (now - lastBilling > 3_600_000) {
          lastBilling = now;
          const billing = await runBillingTick();
          if (billing.charged || billing.enteredGrace || billing.degraded) {
            log.info(billing, 'billing: tsikl yakunlandi');
          }
        }

        /**
         * FR-134: kunlik hisobot — har soatda tekshiriladi.
         *
         * Har soat chaqirilishining sababi: hisobot vaqti biznesning O'Z
         * vaqt zonasida sozlanadi, ya'ni "soat 9" har biznes uchun boshqa
         * UTC lahzasi. Funksiya o'zi soatni va takrorlanishni tekshiradi,
         * shuning uchun tez-tez chaqirish xavfsiz.
         */
        if (now - lastReport > 3_600_000) {
          lastReport = now;
          const reports = await runDailyReportTick();
          const sent = reports.filter((r) => r.sent).length;
          if (sent > 0) log.info({ sent }, 'hisobot: kunlik hisobot yuborildi');
          for (const r of reports) {
            if (!r.sent && r.skipped && !['soati emas', 'allaqachon yuborilgan'].includes(r.skipped)) {
              log.error({ businessId: r.businessId, sabab: r.skipped }, 'hisobot: yuborilmadi');
            }
          }
        }

      } catch (err) {
        // Sikl hech qachon o'lmasligi kerak — xato loglanadi, davom etiladi.
        log.error({ err }, 'worker: sikl xatosi');
      }

      await sleep(config.WORKER_POLL_MS);
    }
  })();

  /**
   * Tahlil yo'llari — yuqoridagi xizmat siklidan ALOHIDA. Avval tahlil
   * shu siklning ichida ketma-ket bajarilardi: sekin model bitta ishga
   * daqiqalar sarflasa, qolgan hamma narsa (va keyingi qo'ng'iroq) kutardi.
   */
  const lanes = Array.from({ length: config.WORKER_CONCURRENCY }, (_, i) =>
    analysisLane(`${workerId}-${i + 1}`, log),
  );
  loopPromise = Promise.all([mainLoop, ...lanes]).then(() => undefined);
}

async function analysisLane(
  id: string,
  log: {
    info: (obj: unknown, msg?: string) => void;
    error: (obj: unknown, msg?: string) => void;
  },
): Promise<void> {
  while (!stopRequested) {
    try {
      const tick = await runWorkerTick(undefined, id);
      if (tick.processed) {
        if (tick.error) {
          log.error(
            { lane: id, jobId: tick.jobId, conversationId: tick.conversationId, err: tick.error, fate: tick.outcome },
            'worker: tahlil xatosi',
          );
        } else {
          log.info(
            { lane: id, jobId: tick.jobId, conversationId: tick.conversationId, outcome: tick.outcome },
            'worker: tahlil yakunlandi',
          );
        }
        // Navbatda ish bor ekan — kutmasdan davom etamiz.
        continue;
      }
    } catch (err) {
      log.error({ lane: id, err }, 'worker: tahlil yo\'li xatosi');
    }
    await sleep(config.WORKER_POLL_MS);
  }
}

export async function stopWorkerLoop(): Promise<void> {
  stopRequested = true;
  await loopPromise;
  loopPromise = null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
