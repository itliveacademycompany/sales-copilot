import { sql } from 'drizzle-orm';
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { contact } from './conversation.js';
import { company, crmLossReason } from './crm2.js';
import { integration } from './integration.js';
import { appUser, business, seat } from './tenant.js';

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * ICHKI CRM — Deal Mind ichidagi o'z CRM (amoCRM o'rnini bosadi)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Tashqi CRM ga ega bo'lmagan bizneslar uchun. Deal Mind bilan bog'lanish
 * AVTOMATIK — chunki bir xil bazada:
 *   • mijoz = mavjud `contact` (qo'ng'iroq ham, bitim ham shunga bog'lanadi);
 *   • vazifa = mavjud `task` (`deal_id` bilan) — tahlil yaratgan vazifa
 *     ham bitim kartochkasida ko'rinadi;
 *   • qo'ng'iroq va tahlil — kontakt orqali, alohida sinxronlashsiz.
 *
 * Bitim bosqichining TURI (`open` / `won` / `lost`) uning NOMIDAN alohida:
 * TZ 2.2 — "UCHRASHUVGA KELGANLAR" texnik jihatdan won, lekin tushum emas.
 * Tushum keyingi bosqichda to'lov jurnalidan hisoblanadi, bosqichdan emas.
 */

export const crmStageKind = pgEnum('crm_stage_kind', ['open', 'won', 'lost']);

/** Voronka. Arxivlangani ro'yxatda ko'rinmaydi, lekin bitimlari saqlanadi. */
export const crmPipeline = pgTable(
  'crm_pipeline',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => business.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    sort: integer('sort').notNull().default(0),
    isMain: boolean('is_main').notNull().default(false),
    /** Tashqi CRM (amoCRM) dan ko'chirilgan voronka — o'sha ulanish va ID. */
    integrationId: uuid('integration_id').references((): AnyPgColumn => integration.id, { onDelete: 'set null' }),
    externalId: text('external_id'),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('crm_pipeline_business_idx').on(t.businessId, t.sort),
    uniqueIndex('crm_pipeline_external_uq').on(t.integrationId, t.externalId),
  ],
);

/** Bosqich. `sort` — Kanban ustuni tartibi. */
export const crmStage = pgTable(
  'crm_stage',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => business.id, { onDelete: 'cascade' }),
    pipelineId: uuid('pipeline_id')
      .notNull()
      .references(() => crmPipeline.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    color: text('color').notNull().default('#8ab4f8'),
    sort: integer('sort').notNull().default(0),
    kind: crmStageKind('kind').notNull().default('open'),
    /**
     * O'quv markazi jarayonida shu bosqichda kim ishlaydi:
     * `operator` | `sotuvchi` | `probniy_ustoz` | `asosiy_ustoz`. Bitim shu
     * bosqichga kirganda mas'ul avtomatik shu roldagi odamga o'tadi (trigger).
     */
    role: text('role'),
    /**
     * Hisobot belgisi — bosqich NOMIDAN mustaqil ma'no (nom o'zgarsa ham
     * hisobot buzilmaydi): `yangi`, `qongiroq`, `qayta_aloqa`, `kotarmadi`,
     * `probniy_eslatish`, `probniy_kelishi`, `dars_eslatish`, `dars_kelishi`,
     * `tolov_kutilmoqda`, `tolov`, `rad`, `sifatsiz`. `crm/talim/belgilar.ts`.
     */
    milestone: text('milestone'),
    /** Tashqi CRM bosqich ID si (voronkasi `integration_id` li bo'lsa). */
    externalId: text('external_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('crm_stage_pipeline_idx').on(t.pipelineId, t.sort),
    uniqueIndex('crm_stage_external_uq').on(t.pipelineId, t.externalId),
  ],
);

/**
 * Bitimning qo'shimcha maydoni. Qiymat `deal.fields[field.id]` da.
 * Label hech qachon kalit emas (TZ 7.1) — kalit `id`, dasturiy nom `code`.
 * `options` — `[{ id, label }]`: label o'zgarsa ham tarixdagi `id` o'zgarmaydi.
 */
export const crmField = pgTable(
  'crm_field',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => business.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    label: text('label').notNull(),
    /** text | textarea | number | money | select | multiselect | date | datetime | checkbox | phone | url */
    type: text('type').notNull(),
    options: jsonb('options').notNull().default(sql`'[]'::jsonb`),
    groupName: text('group_name'),
    sort: integer('sort').notNull().default(0),
    required: boolean('required').notNull().default(false),
    /** Tashqi CRM maydoni — variant ID lari ham o'sha CRM niki. */
    integrationId: uuid('integration_id').references((): AnyPgColumn => integration.id, { onDelete: 'set null' }),
    externalId: text('external_id'),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('crm_field_code_uq').on(t.businessId, t.code),
    uniqueIndex('crm_field_external_uq').on(t.integrationId, t.externalId),
  ],
);

/** Bitim (sdelka). */
export const deal = pgTable(
  'deal',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => business.id, { onDelete: 'cascade' }),
    pipelineId: uuid('pipeline_id')
      .notNull()
      .references(() => crmPipeline.id, { onDelete: 'restrict' }),
    stageId: uuid('stage_id')
      .notNull()
      .references(() => crmStage.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    amount: numeric('amount', { precision: 14, scale: 2 }),
    responsibleSeatId: uuid('responsible_seat_id').references(() => seat.id, { onDelete: 'set null' }),
    contactId: uuid('contact_id').references(() => contact.id, { onDelete: 'set null' }),
    companyId: uuid('company_id').references((): AnyPgColumn => company.id, { onDelete: 'set null' }),
    /** Teglar (LEAD-11) — kutubxona shu ustundagi qiymatlardan yig'iladi. */
    tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
    /** Qo'shimcha maydonlar: `{ [fieldId]: qiymat }`. */
    fields: jsonb('fields').notNull().default(sql`'{}'::jsonb`),
    source: text('source'),
    lostReason: text('lost_reason'),
    lostReasonId: uuid('lost_reason_id').references((): AnyPgColumn => crmLossReason.id, { onDelete: 'set null' }),
    stageEnteredAt: timestamp('stage_entered_at', { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    /**
     * O'quv markazi jarayonidagi mas'ullar (ketma-ket): 1 — call operator
     * (tashrifni sotadi), 2 — sotuvchi (taqdimot, probniyni sotadi),
     * 3 — probniy ustoz (1-darsni sotadi), 4 — asosiy ustoz (kursni sotadi).
     * `responsible_seat_id` — HOZIR harakat qilishi kerak bo'lgan odam.
     */
    operatorSeatId: uuid('operator_seat_id').references(() => seat.id, { onDelete: 'set null' }),
    sotuvchiSeatId: uuid('sotuvchi_seat_id').references(() => seat.id, { onDelete: 'set null' }),
    probniyUstozSeatId: uuid('probniy_ustoz_seat_id').references(() => seat.id, { onDelete: 'set null' }),
    asosiyUstozSeatId: uuid('asosiy_ustoz_seat_id').references(() => seat.id, { onDelete: 'set null' }),
    /** Lid yozilgan (yoki mo'ljallangan) guruh — `crm_group`. */
    groupId: uuid('group_id'),
    /** Keyingi aloqa (follow-up). O'tib ketgan va bitim ochiq — "muddati o'tgan". */
    nextContactAt: timestamp('next_contact_at', { withTimezone: true }),
    /** Reklama manbasi (Meta Lead Ads / Make / import) — hisobot va CPL/CAC uchun. */
    adCampaignId: text('ad_campaign_id'),
    adCampaignName: text('ad_campaign_name'),
    adAdsetId: text('ad_adset_id'),
    adAdsetName: text('ad_adset_name'),
    adId: text('ad_id'),
    adName: text('ad_name'),
    adFormId: text('ad_form_id'),
    /** `{ utm_source, utm_medium, utm_campaign, utm_content, utm_term }` */
    utm: jsonb('utm').notNull().default(sql`'{}'::jsonb`),
    /** Optimistik qulf: bir vaqtda ikki kishi tahrirlasa — 409, "oxirgi yutadi" emas. */
    version: integer('version').notNull().default(1),
    createdBy: uuid('created_by').references(() => appUser.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    /**
     * Tashqi CRM (amoCRM) dan sinxronlanadigan bitim. Bir tomonlama: asosiy
     * maydonlar (nom, summa, bosqich, mas'ul, qo'shimcha maydonlar) o'sha
     * yerda o'zgaradi; Deal Mind da izoh, vazifa, teg qo'shiladi.
     */
    integrationId: uuid('integration_id').references((): AnyPgColumn => integration.id, { onDelete: 'set null' }),
    externalId: text('external_id'),
    externalUrl: text('external_url'),
  },
  (t) => [
    index('deal_board_idx').on(t.businessId, t.pipelineId, t.stageId, t.stageEnteredAt),
    index('deal_contact_idx').on(t.businessId, t.contactId),
    index('deal_responsible_idx').on(t.businessId, t.responsibleSeatId),
    index('deal_updated_idx').on(t.businessId, t.updatedAt),
    index('deal_tags_idx').using('gin', t.tags),
    index('deal_deleted_idx').on(t.businessId, t.deletedAt),
    index('deal_created_idx').on(t.businessId, t.createdAt),
    index('deal_operator_idx').on(t.businessId, t.operatorSeatId),
    index('deal_sotuvchi_idx').on(t.businessId, t.sotuvchiSeatId),
    index('deal_group_idx').on(t.businessId, t.groupId),
    index('deal_next_contact_idx').on(t.businessId, t.nextContactAt),
    uniqueIndex('deal_external_uq').on(t.integrationId, t.externalId),
  ],
);

/**
 * Bitim tarixi (timeline): yaratildi, bosqich, maydon o'zgarishi, izoh.
 * Faqat qo'shiladi — eski hodisa jimgina tahrirlanmaydi (TZ LEAD-07).
 * Qo'ng'iroq va vazifalar bu yerga NUSXALANMAYDI: kartochka ularni o'z
 * jadvalidan oladi (bitta haqiqat manbai).
 */
export const dealEvent = pgTable(
  'deal_event',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => business.id, { onDelete: 'cascade' }),
    dealId: uuid('deal_id')
      .notNull()
      .references(() => deal.id, { onDelete: 'cascade' }),
    /** created | stage | field | note | responsible | contact */
    type: text('type').notNull(),
    data: jsonb('data').notNull().default(sql`'{}'::jsonb`),
    authorUserId: uuid('author_user_id').references(() => appUser.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('deal_event_deal_idx').on(t.dealId, t.createdAt)],
);
