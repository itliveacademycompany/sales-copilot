import { sql } from 'drizzle-orm';
import { boolean, date, index, integer, jsonb, numeric, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { crmPipeline, crmStage, deal } from './crm.js';
import { appUser, business, seat } from './tenant.js';

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * O'QUV MARKAZI JARAYONI VA LID HISOBOTLARI
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Jarayon: lid tushadi → call operator tashrifni sotadi → sotuvchi taqdimot
 * qilib probniyni sotadi → probniy ustoz (20 daq individual) 1-darsni sotadi →
 * asosiy ustoz kursni sotadi → to'lov. Oraliqda qaytishlar: ko'tarmadi,
 * keyinroq, sifatsiz lid — qayta aloqa bilan.
 *
 * Hamma jadvallar tenant'ga tegishli (RLS, `db/rls.sql`).
 */

/**
 * Bosqich tarixi — voronka, konversiya va "bosqichda qancha turdi" FAQAT shu
 * jadvaldan hisoblanadi. Yozuvni ilova kodi emas, `deal` jadvalidagi TRIGGER
 * qo'shadi (`crm_deal_bosqich_tarixi`) — bitim qaysi yo'l bilan o'zgarmasin
 * (kartochka, kanban, ommaviy amal, avtomatika, import, tashqi sinxron),
 * tarix tushib qolmaydi. Kim o'zgartirgani — `app.user_id` sessiya sozlamasi.
 */
export const crmStageHistory = pgTable(
  'crm_stage_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => business.id, { onDelete: 'cascade' }),
    dealId: uuid('deal_id')
      .notNull()
      .references(() => deal.id, { onDelete: 'cascade' }),
    pipelineId: uuid('pipeline_id').references(() => crmPipeline.id, { onDelete: 'set null' }),
    /** Birinchi yozuvda (bitim yaratilganda) — null. */
    fromStageId: uuid('from_stage_id').references(() => crmStage.id, { onDelete: 'set null' }),
    toStageId: uuid('to_stage_id').references(() => crmStage.id, { onDelete: 'set null' }),
    changedBy: uuid('changed_by').references(() => appUser.id, { onDelete: 'set null' }),
    /** O'zgarish paytidagi mas'ul (shu bosqich kimning zimmasiga tushgani). */
    responsibleSeatId: uuid('responsible_seat_id').references(() => seat.id, { onDelete: 'set null' }),
    changedAt: timestamp('changed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('crm_stage_history_deal_idx').on(t.dealId, t.changedAt),
    index('crm_stage_history_business_idx').on(t.businessId, t.changedAt),
    index('crm_stage_history_to_idx').on(t.businessId, t.toStageId, t.changedAt),
  ],
);

/**
 * Filial (masalan, "Sayxun filiali", "Stomatologiya filiali"). Dars jadvali
 * filial bo'yicha ko'riladi; `shortName` — jadval sarlavhasida ("Dars jadvali · Stoma").
 */
export const crmBranch = pgTable(
  'crm_branch',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => business.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    shortName: text('short_name').notNull(),
    /** Xonalar soni (jadval ustunlari): 1-xona … N-xona. */
    rooms: integer('rooms').notNull().default(7),
    sort: integer('sort').notNull().default(0),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('crm_branch_business_idx').on(t.businessId, t.sort)],
);

/**
 * Ochilayotgan guruhlar. Faqat rahbar yaratadi va ustoz/sanani belgilaydi.
 * `status` — qo'lda qo'yiladigan holat (`rejada`, `qabul_ochiq`, `boshlandi`,
 * `bekor`); "Kam qoldi" va "To'ldi" bo'sh o'ringa qarab AVTOMATIK chiqadi
 * (`crm/talim/guruh.ts` → `samaraliHolat`).
 */
export const crmGroup = pgTable(
  'crm_group',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => business.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** "Kurs" maydonining variant ID si. */
    course: text('course'),
    teacherSeatId: uuid('teacher_seat_id').references(() => seat.id, { onDelete: 'set null' }),
    /** "O'qish kunlari" maydonining variant ID si (Juft/Toq). */
    days: text('days'),
    /** "HH:MM" (08:00–20:00, 30 daqiqalik qadam). */
    time: text('time'),
    startDate: date('start_date'),
    capacity: integer('capacity').notNull().default(12),
    status: text('status').notNull().default('rejada'),
    responsibleSeatId: uuid('responsible_seat_id').references(() => seat.id, { onDelete: 'set null' }),
    note: text('note'),
    /** Dars jadvali: filial, xona (1…N), kimga ("1-kurs talabalari"), dars va probniy qiymatlari. */
    branchId: uuid('branch_id').references(() => crmBranch.id, { onDelete: 'set null' }),
    room: integer('room'),
    audience: text('audience'),
    dars: text('dars'),
    probniy: text('probniy'),
    /** Guruh yopilgan/bekor qilingan payt — jadvalda blok shu oydan keyin bo'shaydi. */
    closedAt: timestamp('closed_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => appUser.id, { onDelete: 'set null' }),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('crm_group_business_idx').on(t.businessId, t.startDate), index('crm_group_branch_idx').on(t.businessId, t.branchId)],
);

/**
 * Probniy (tashrif + 20 daqiqalik individual dars) va 1-dars. Bitta lidga
 * bir nechta bo'lishi mumkin (kelmadi → qayta yozildi).
 *   kind = `probniy`       — sotuvchi taqdimot qiladi, probniy ustoz darsni o'tadi;
 *                            natija: `dars_sotildi` | `oylab_koradi` | `rad`
 *   kind = `birinchi_dars` — asosiy ustoz; natija: `kurs_sotildi` | `oylab_koradi` | `rad`
 */
export const crmTrial = pgTable(
  'crm_trial',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => business.id, { onDelete: 'cascade' }),
    dealId: uuid('deal_id')
      .notNull()
      .references(() => deal.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull().default('probniy'),
    scheduledAt: timestamp('scheduled_at', { withTimezone: true }).notNull(),
    teacherSeatId: uuid('teacher_seat_id').references(() => seat.id, { onDelete: 'set null' }),
    /** Probniyda taqdimot qilgan sotuvchi. */
    sotuvchiSeatId: uuid('sotuvchi_seat_id').references(() => seat.id, { onDelete: 'set null' }),
    /** null — hali belgilanmagan, true — keldi, false — kelmadi. */
    attended: boolean('attended'),
    result: text('result'),
    note: text('note'),
    createdBy: uuid('created_by').references(() => appUser.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('crm_trial_deal_idx').on(t.dealId, t.scheduledAt),
    index('crm_trial_business_idx').on(t.businessId, t.scheduledAt),
    index('crm_trial_teacher_idx').on(t.businessId, t.teacherSeatId),
  ],
);

/**
 * Reklama sarfi: kun × kampaniya/adset/ad. Meta Marketing API dan kunlik
 * avtomatik (`source = meta`) yoki qo'lda (`source = qolda`).
 * `level_key` — takrorlanmaslik kaliti: eng past daraja ID si (ad → adset →
 * campaign) yoki qo'lda kiritilganda `qolda:<uuid>`.
 */
export const crmAdSpend = pgTable(
  'crm_ad_spend',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => business.id, { onDelete: 'cascade' }),
    day: date('day').notNull(),
    levelKey: text('level_key').notNull(),
    campaignId: text('campaign_id'),
    campaignName: text('campaign_name'),
    adsetId: text('adset_id'),
    adsetName: text('adset_name'),
    adId: text('ad_id'),
    adName: text('ad_name'),
    spend: numeric('spend', { precision: 14, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('USD'),
    source: text('source').notNull().default('qolda'),
    createdBy: uuid('created_by').references(() => appUser.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('crm_ad_spend_uq').on(t.businessId, t.day, t.levelKey),
    index('crm_ad_spend_day_idx').on(t.businessId, t.day),
  ],
);

/** Saqlangan pivot hisobot — nom bilan, keyin bir bosishda ochiladi. */
export const crmSavedReport = pgTable(
  'crm_saved_report',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => business.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => appUser.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    config: jsonb('config').notNull().default(sql`'{}'::jsonb`),
    /** Rahbar saqlagan hisobotni butun jamoa ko'radi. */
    shared: boolean('shared').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('crm_saved_report_user_idx').on(t.businessId, t.userId)],
);
