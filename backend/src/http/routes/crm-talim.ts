import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, asc, eq, gte, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { withTenant } from '../../db/index.js';
import { crmTrial, deal, seat } from '../../db/schema/index.js';
import { filtrSxemasi, kontekstniOl } from '../../crm/talim/dvigatel.js';
import { filialKirish, filiallar, filialniYangila, filialYarat, guruhKirish, guruhlarQisqa, guruhniYangila, guruhYarat } from '../../crm/talim/guruh.js';
import { darsJadvali, guruhKartasi, jadvalSorovi } from '../../crm/talim/jadval.js';
import { drill, drillSxemasi, guruhlarHisoboti, hammasi, mijozYoli, pivot, pivotSxemasi } from '../../crm/talim/hisobot.js';
import {
  bitimJarayoni,
  bitimYoli,
  jarayonKirish,
  jarayonniYangila,
  probniyKirish,
  probniyniOchir,
  probniyniYangila,
  probniyYangilash,
  probniyYarat,
} from '../../crm/talim/jarayon.js';
import { kunlikYubor } from '../../crm/talim/kunlik.js';
import { metaSarfiniSinxronla, metaTokenniSaqla, metaTokenNiqobi, sarfKirish, sarflar, sarfniOchir, sarfniYangila, sarfQosh } from '../../crm/talim/reklama.js';
import { saqlanganKirish, saqlanganlar, saqlanganniOchir, saqlanganniYangila, saqlanganYarat } from '../../crm/talim/saqlangan.js';
import { rollarKirish, talimniYangila, talimniYoq, talimSozlamasi, talimYangilash, xodimRollariniSaqla } from '../../crm/talim/sozlama.js';
import { hasPermission } from '../../auth/permissions.js';
import { requireBusiness, requirePermission } from '../auth-plugin.js';
import { bajar, BASE, doira, idParam, yozishDoirasi } from '../crm-yordam.js';

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * O'QUV MARKAZI VA LID HISOBOTLARI — HTTP marshrutlari
 * ═══════════════════════════════════════════════════════════════════════════
 *
 *   /talim/holat, /talim/yoqish, /talim/sozlama   — modul holati va sozlamasi
 *   /talim/hisobot, /talim/drill, /talim/pivot    — hisobotlar sahifasi
 *   /talim/hisobotlar                              — saqlangan pivotlar
 *   /talim/guruhlar, /talim/probniylar             — guruhlar va probniylar
 *   /talim/sarf                                    — reklama sarfi
 *   /deals/:id/jarayon, /deals/:id/probniy         — lid kartasidagi jarayon
 *
 * Rollar: rahbar (`business:write`) — hammasi; operator/sotuvchi/ustoz —
 * o'z lidlari va ko'rsatkichlari (`doira` → `own`). Reklama sarfi, CPL va
 * CAC faqat rahbarga.
 */

const rahbarmi = (req: FastifyRequest): boolean => hasPermission(req.business!.permissions, 'business:write');

/** Filtr querystring'dan (yoki POST tanasidan). */
function filtr(q: unknown) {
  return filtrSxemasi.parse(q ?? {});
}

/** Rahbar bo'lmasa — reklama sarfi, CPL va CAC yashiriladi. */
function sarfniYashir<T extends { kpi: { cpl: unknown; cac: unknown; sarf: unknown }; manbalar: { kampaniyalar: { sarf: unknown; cpl: unknown; cac: unknown }[]; adsetlar: { sarf: unknown; cpl: unknown; cac: unknown }[]; reklamalar: { sarf: unknown; cpl: unknown; cac: unknown }[]; manbalar: { sarf: unknown; cpl: unknown; cac: unknown }[] } }>(h: T): T {
  const bosh = { qiymat: null, oldingi: null, ozgarish: null };
  const tozala = <R extends { sarf: unknown; cpl: unknown; cac: unknown }>(r: R): R => ({ ...r, sarf: null, cpl: null, cac: null });
  return {
    ...h,
    kpi: { ...h.kpi, cpl: bosh, cac: bosh, sarf: null },
    manbalar: {
      ...h.manbalar,
      kampaniyalar: h.manbalar.kampaniyalar.map(tozala),
      adsetlar: h.manbalar.adsetlar.map(tozala),
      reklamalar: h.manbalar.reklamalar.map(tozala),
      manbalar: h.manbalar.manbalar.map(tozala),
    },
  };
}

export function registerCrmTalimRoutes(app: FastifyInstance): void {
  const guard = { preHandler: [requireBusiness] };
  const oqish = { preHandler: [requireBusiness], config: { keshTozalamaydi: true } };
  const rahbar = { preHandler: [requireBusiness, requirePermission('business:write')] };

  // ─── Modul holati va sozlamasi ─────────────────────────────────────────────

  app.get(`${BASE}/talim/holat`, guard, async (req) => {
    doira(req);
    const businessId = req.business!.businessId;
    return withTenant(businessId, async (tx) => {
      const s = await talimSozlamasi(tx);
      const [xodimlar, guruhlar, niqob, fil] = await Promise.all([
        tx.select({ id: seat.id, name: seat.displayName, roles: seat.crmRoles, isActive: seat.isActive }).from(seat).orderBy(asc(seat.displayName)),
        guruhlarQisqa(tx),
        rahbarmi(req) ? metaTokenNiqobi(tx) : Promise.resolve(null),
        filiallar(tx),
      ]);
      return {
        yoqilgan: Boolean(s.pipelineId),
        rahbar: rahbarmi(req),
        seatId: req.business!.seatId,
        sozlama: {
          pipelineId: s.pipelineId,
          maydonlar: s.maydonlar,
          kunlik: s.kunlik,
          valyuta: s.valyuta,
          meta: rahbarmi(req) ? { ...s.meta, tokenNiqobi: niqob } : null,
        },
        xodimlar,
        guruhlar,
        filiallar: fil,
      };
    });
  });

  app.post(`${BASE}/talim/yoqish`, rahbar, async (req) => {
    const businessId = req.business!.businessId;
    const s = await bajar(() => withTenant(businessId, (tx) => talimniYoq(tx, businessId)));
    return { ok: true, pipelineId: s.pipelineId, maydonlar: s.maydonlar };
  });

  app.patch(`${BASE}/talim/sozlama`, rahbar, async (req) => {
    const k = talimYangilash.parse(req.body);
    const businessId = req.business!.businessId;
    await bajar(() => withTenant(businessId, (tx) => talimniYangila(tx, businessId, k)));
    return { ok: true };
  });

  app.put(`${BASE}/talim/meta-token`, rahbar, async (req) => {
    const { token } = z.object({ token: z.string().trim().min(20, "Token juda qisqa").max(1000).nullable() }).parse(req.body);
    const businessId = req.business!.businessId;
    await withTenant(businessId, (tx) => metaTokenniSaqla(tx, businessId, token));
    return { ok: true };
  });

  app.post(`${BASE}/talim/meta-sinxron`, rahbar, async (req) => {
    const { kun } = z.object({ kun: z.coerce.number().int().min(1).max(90).default(30) }).parse(req.body ?? {});
    return metaSarfiniSinxronla(req.business!.businessId, kun);
  });

  app.post(`${BASE}/talim/kunlik/sinov`, rahbar, async (req) => {
    return kunlikYubor(req.business!.businessId);
  });

  app.put(`${BASE}/talim/xodim-rollari`, rahbar, async (req) => {
    const k = rollarKirish.parse(req.body);
    await bajar(() => withTenant(req.business!.businessId, (tx) => xodimRollariniSaqla(tx, k)));
    return { ok: true };
  });

  // ─── Hisobotlar ────────────────────────────────────────────────────────────

  app.get(`${BASE}/talim/hisobot`, guard, async (req) => {
    const d = doira(req);
    const f = filtr(req.query);
    const r = await bajar(() =>
      withTenant(req.business!.businessId, async (tx) => {
        const k = await kontekstniOl(tx, { filtr: f, doira: d });
        return hammasi(tx, k);
      }),
    );
    return rahbarmi(req) ? r : sarfniYashir(r);
  });

  /** Mijoz yo'li (CJM): har qadamda yetdi / o'tdi / turibdi (qotgan) / yo'qotildi, kim va nega. */
  app.get(`${BASE}/talim/cjm`, guard, async (req) => {
    const d = doira(req);
    const f = filtr(req.query);
    return bajar(() =>
      withTenant(req.business!.businessId, async (tx) => {
        const k = await kontekstniOl(tx, { filtr: f, doira: d });
        return mijozYoli(tx, k);
      }),
    );
  });

  app.post(`${BASE}/talim/drill`, oqish, async (req) => {
    const d = doira(req);
    const b = z.object({ filtr: z.unknown(), drill: z.unknown() }).parse(req.body);
    const f = filtr(b.filtr);
    const dr = drillSxemasi.parse(b.drill);
    return bajar(() =>
      withTenant(req.business!.businessId, async (tx) => {
        const k = await kontekstniOl(tx, { filtr: f, doira: d });
        return drill(tx, k, dr);
      }),
    );
  });

  app.post(`${BASE}/talim/pivot`, oqish, async (req) => {
    const d = doira(req);
    const b = z.object({ filtr: z.unknown(), pivot: z.unknown() }).parse(req.body);
    const f = filtr(b.filtr);
    const p = pivotSxemasi.parse(b.pivot);
    return bajar(() =>
      withTenant(req.business!.businessId, async (tx) => {
        const k = await kontekstniOl(tx, { filtr: f, doira: d });
        return pivot(tx, k, p);
      }),
    );
  });

  // ─── Saqlangan hisobotlar ──────────────────────────────────────────────────

  app.get(`${BASE}/talim/hisobotlar`, guard, async (req) => {
    doira(req);
    return { items: await withTenant(req.business!.businessId, (tx) => saqlanganlar(tx, req.auth!.user.id)) };
  });

  app.post(`${BASE}/talim/hisobotlar`, guard, async (req, reply) => {
    doira(req);
    const k = saqlanganKirish.parse(req.body);
    const id = await withTenant(req.business!.businessId, (tx) =>
      saqlanganYarat(tx, { businessId: req.business!.businessId, userId: req.auth!.user.id, rahbar: rahbarmi(req), kirish: k }),
    );
    reply.status(201);
    return { id };
  });

  app.patch(`${BASE}/talim/hisobotlar/:id`, guard, async (req) => {
    doira(req);
    const { id } = idParam.parse(req.params);
    const k = saqlanganKirish.partial().parse(req.body);
    await bajar(() => withTenant(req.business!.businessId, (tx) => saqlanganniYangila(tx, { id, userId: req.auth!.user.id, rahbar: rahbarmi(req), kirish: k })));
    return { ok: true };
  });

  app.delete(`${BASE}/talim/hisobotlar/:id`, guard, async (req) => {
    doira(req);
    const { id } = idParam.parse(req.params);
    await bajar(() => withTenant(req.business!.businessId, (tx) => saqlanganniOchir(tx, { id, userId: req.auth!.user.id })));
    return { ok: true };
  });

  // ─── Lid kartasi: jarayon, probniy ─────────────────────────────────────────

  app.get(`${BASE}/deals/:id/jarayon`, guard, async (req) => {
    const d = doira(req);
    const { id } = idParam.parse(req.params);
    return bajar(() => withTenant(req.business!.businessId, (tx) => bitimJarayoni(tx, { dealId: id, doira: d })));
  });

  /** Lidning shaxsiy yo'li (bosqichlar, vaqtlar, mas'ullar). */
  app.get(`${BASE}/deals/:id/yol`, guard, async (req) => {
    const d = doira(req);
    const { id } = idParam.parse(req.params);
    return bajar(() => withTenant(req.business!.businessId, (tx) => bitimYoli(tx, { dealId: id, doira: d })));
  });

  app.patch(`${BASE}/deals/:id/jarayon`, guard, async (req) => {
    const d = yozishDoirasi(req);
    const { id } = idParam.parse(req.params);
    const k = jarayonKirish.parse(req.body);
    await bajar(() => withTenant(req.business!.businessId, (tx) => jarayonniYangila(tx, { id, userId: req.auth!.user.id, doira: d, kirish: k })));
    return { ok: true };
  });

  app.post(`${BASE}/deals/:id/probniy`, guard, async (req, reply) => {
    const d = yozishDoirasi(req);
    const { id } = idParam.parse(req.params);
    const k = probniyKirish.parse(req.body);
    const trialId = await bajar(() => withTenant(req.business!.businessId, (tx) => probniyYarat(tx, { dealId: id, userId: req.auth!.user.id, doira: d, kirish: k })));
    reply.status(201);
    return { id: trialId };
  });

  app.patch(`${BASE}/talim/probniy/:id`, guard, async (req) => {
    const d = doira(req);
    const { id } = idParam.parse(req.params);
    const k = probniyYangilash.parse(req.body);
    await bajar(() => withTenant(req.business!.businessId, (tx) => probniyniYangila(tx, { id, userId: req.auth!.user.id, doira: d, kirish: k })));
    return { ok: true };
  });

  app.delete(`${BASE}/talim/probniy/:id`, guard, async (req) => {
    const d = yozishDoirasi(req);
    const { id } = idParam.parse(req.params);
    await bajar(() => withTenant(req.business!.businessId, (tx) => probniyniOchir(tx, { id, doira: d })));
    return { ok: true };
  });

  /** Probniylar jadvali (ustozning kun rejasi): sana oralig'ida; ustoz — faqat o'ziniki. */
  app.get(`${BASE}/talim/probniylar`, guard, async (req) => {
    const d = doira(req);
    const q = z
      .object({ dan: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), gacha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), ustoz: z.string().uuid().optional() })
      .parse(req.query);
    return withTenant(req.business!.businessId, async (tx) => {
      const men = d.seatId ?? '00000000-0000-0000-0000-000000000000';
      const shartlar = [
        gte(crmTrial.scheduledAt, sql`(${q.dan}::date)::timestamp at time zone 'Asia/Tashkent'`),
        lt(crmTrial.scheduledAt, sql`((${q.gacha}::date) + 1)::timestamp at time zone 'Asia/Tashkent'`),
        sql`${deal.deletedAt} is null`,
      ];
      if (d.korish === 'own') {
        shartlar.push(or(eq(crmTrial.teacherSeatId, men), eq(crmTrial.sotuvchiSeatId, men), eq(deal.responsibleSeatId, men), eq(deal.operatorSeatId, men))!);
      }
      if (q.ustoz) shartlar.push(eq(crmTrial.teacherSeatId, q.ustoz));
      const r = await tx
        .select({
          id: crmTrial.id,
          dealId: crmTrial.dealId,
          dealName: deal.name,
          kind: crmTrial.kind,
          scheduledAt: crmTrial.scheduledAt,
          teacherSeatId: crmTrial.teacherSeatId,
          sotuvchiSeatId: crmTrial.sotuvchiSeatId,
          attended: crmTrial.attended,
          result: crmTrial.result,
          note: crmTrial.note,
        })
        .from(crmTrial)
        .innerJoin(deal, eq(deal.id, crmTrial.dealId))
        .where(and(...shartlar))
        .orderBy(asc(crmTrial.scheduledAt))
        .limit(1000);
      return { items: r };
    });
  });

  // ─── Dars jadvali va filiallar ─────────────────────────────────────────────

  /** Dars jadvali (filial × oy): guruhlar bloklarga o'zi tushadi; har bir CRM xodimi ko'radi. */
  app.get(`${BASE}/talim/jadval`, guard, async (req) => {
    doira(req);
    const q = jadvalSorovi.parse(req.query);
    return bajar(() => withTenant(req.business!.businessId, (tx) => darsJadvali(tx, q)));
  });

  app.get(`${BASE}/talim/filiallar`, guard, async (req) => {
    doira(req);
    return { items: await withTenant(req.business!.businessId, (tx) => filiallar(tx)) };
  });

  app.post(`${BASE}/talim/filiallar`, rahbar, async (req, reply) => {
    const k = filialKirish.parse(req.body);
    const id = await withTenant(req.business!.businessId, (tx) => filialYarat(tx, req.business!.businessId, k));
    reply.status(201);
    return { id };
  });

  app.patch(`${BASE}/talim/filiallar/:id`, rahbar, async (req) => {
    const { id } = idParam.parse(req.params);
    const k = filialKirish.partial().extend({ archived: z.boolean().optional() }).parse(req.body);
    await bajar(() => withTenant(req.business!.businessId, (tx) => filialniYangila(tx, id, k)));
    return { ok: true };
  });

  /** Guruh kartasi (jadvaldagi blok bosilganda ochiladi). */
  app.get(`${BASE}/talim/guruhlar/:id`, guard, async (req) => {
    doira(req);
    const { id } = idParam.parse(req.params);
    return bajar(() => withTenant(req.business!.businessId, (tx) => guruhKartasi(tx, id)));
  });

  // ─── Guruhlar ──────────────────────────────────────────────────────────────

  app.get(`${BASE}/talim/guruhlar`, guard, async (req) => {
    const d = doira(req);
    return bajar(() =>
      withTenant(req.business!.businessId, async (tx) => {
        const k = await kontekstniOl(tx, { filtr: filtrSxemasi.parse({}), doira: d });
        return guruhlarHisoboti(tx, k);
      }),
    );
  });

  app.post(`${BASE}/talim/guruhlar`, rahbar, async (req, reply) => {
    const k = guruhKirish.parse(req.body);
    const id = await bajar(() =>
      withTenant(req.business!.businessId, (tx) => guruhYarat(tx, { businessId: req.business!.businessId, userId: req.auth!.user.id, kirish: k })),
    );
    reply.status(201);
    return { id };
  });

  app.patch(`${BASE}/talim/guruhlar/:id`, rahbar, async (req) => {
    const { id } = idParam.parse(req.params);
    const k = guruhKirish.partial().extend({ archived: z.boolean().optional() }).parse(req.body);
    await bajar(() => withTenant(req.business!.businessId, (tx) => guruhniYangila(tx, { id, kirish: k })));
    return { ok: true };
  });

  // ─── Reklama sarfi (faqat rahbar) ──────────────────────────────────────────

  app.get(`${BASE}/talim/sarf`, rahbar, async (req) => {
    const q = z.object({ dan: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), gacha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(req.query);
    return { items: await withTenant(req.business!.businessId, (tx) => sarflar(tx, q)) };
  });

  app.post(`${BASE}/talim/sarf`, rahbar, async (req, reply) => {
    const k = sarfKirish.parse(req.body);
    const id = await withTenant(req.business!.businessId, (tx) => sarfQosh(tx, { businessId: req.business!.businessId, userId: req.auth!.user.id, kirish: k }));
    reply.status(201);
    return { id };
  });

  app.patch(`${BASE}/talim/sarf/:id`, rahbar, async (req) => {
    const { id } = idParam.parse(req.params);
    const k = sarfKirish.partial().parse(req.body);
    await bajar(() => withTenant(req.business!.businessId, (tx) => sarfniYangila(tx, { id, kirish: k })));
    return { ok: true };
  });

  app.delete(`${BASE}/talim/sarf/:id`, rahbar, async (req) => {
    const { id } = idParam.parse(req.params);
    await bajar(() => withTenant(req.business!.businessId, (tx) => sarfniOchir(tx, id)));
    return { ok: true };
  });

}
