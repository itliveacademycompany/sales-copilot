CREATE TABLE "crm_ad_spend" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"day" date NOT NULL,
	"level_key" text NOT NULL,
	"campaign_id" text,
	"campaign_name" text,
	"adset_id" text,
	"adset_name" text,
	"ad_id" text,
	"ad_name" text,
	"spend" numeric(14, 2) NOT NULL,
	"currency" text DEFAULT 'USD' NOT NULL,
	"source" text DEFAULT 'qolda' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "crm_group" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"name" text NOT NULL,
	"course" text,
	"teacher_seat_id" uuid,
	"days" text,
	"time" text,
	"start_date" date,
	"capacity" integer DEFAULT 12 NOT NULL,
	"status" text DEFAULT 'rejada' NOT NULL,
	"responsible_seat_id" uuid,
	"note" text,
	"created_by" uuid,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "crm_saved_report" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"shared" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "crm_stage_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"deal_id" uuid NOT NULL,
	"pipeline_id" uuid,
	"from_stage_id" uuid,
	"to_stage_id" uuid,
	"changed_by" uuid,
	"responsible_seat_id" uuid,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "crm_trial" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"deal_id" uuid NOT NULL,
	"kind" text DEFAULT 'probniy' NOT NULL,
	"scheduled_at" timestamp with time zone NOT NULL,
	"teacher_seat_id" uuid,
	"sotuvchi_seat_id" uuid,
	"attended" boolean,
	"result" text,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "seat" ADD COLUMN "crm_roles" text[] DEFAULT '{}'::text[] NOT NULL;
--> statement-breakpoint
ALTER TABLE "crm_stage" ADD COLUMN "role" text;
--> statement-breakpoint
ALTER TABLE "crm_stage" ADD COLUMN "milestone" text;
--> statement-breakpoint
ALTER TABLE "deal" ADD COLUMN "operator_seat_id" uuid;
--> statement-breakpoint
ALTER TABLE "deal" ADD COLUMN "sotuvchi_seat_id" uuid;
--> statement-breakpoint
ALTER TABLE "deal" ADD COLUMN "probniy_ustoz_seat_id" uuid;
--> statement-breakpoint
ALTER TABLE "deal" ADD COLUMN "asosiy_ustoz_seat_id" uuid;
--> statement-breakpoint
ALTER TABLE "deal" ADD COLUMN "group_id" uuid;
--> statement-breakpoint
ALTER TABLE "deal" ADD COLUMN "next_contact_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "deal" ADD COLUMN "ad_campaign_id" text;
--> statement-breakpoint
ALTER TABLE "deal" ADD COLUMN "ad_campaign_name" text;
--> statement-breakpoint
ALTER TABLE "deal" ADD COLUMN "ad_adset_id" text;
--> statement-breakpoint
ALTER TABLE "deal" ADD COLUMN "ad_adset_name" text;
--> statement-breakpoint
ALTER TABLE "deal" ADD COLUMN "ad_id" text;
--> statement-breakpoint
ALTER TABLE "deal" ADD COLUMN "ad_name" text;
--> statement-breakpoint
ALTER TABLE "deal" ADD COLUMN "ad_form_id" text;
--> statement-breakpoint
ALTER TABLE "deal" ADD COLUMN "utm" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "crm_ad_spend" ADD CONSTRAINT "crm_ad_spend_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "crm_ad_spend" ADD CONSTRAINT "crm_ad_spend_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "crm_group" ADD CONSTRAINT "crm_group_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "crm_group" ADD CONSTRAINT "crm_group_teacher_seat_id_seat_id_fk" FOREIGN KEY ("teacher_seat_id") REFERENCES "public"."seat"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "crm_group" ADD CONSTRAINT "crm_group_responsible_seat_id_seat_id_fk" FOREIGN KEY ("responsible_seat_id") REFERENCES "public"."seat"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "crm_group" ADD CONSTRAINT "crm_group_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "crm_saved_report" ADD CONSTRAINT "crm_saved_report_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "crm_saved_report" ADD CONSTRAINT "crm_saved_report_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "crm_stage_history" ADD CONSTRAINT "crm_stage_history_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "crm_stage_history" ADD CONSTRAINT "crm_stage_history_deal_id_deal_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deal"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "crm_stage_history" ADD CONSTRAINT "crm_stage_history_pipeline_id_crm_pipeline_id_fk" FOREIGN KEY ("pipeline_id") REFERENCES "public"."crm_pipeline"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "crm_stage_history" ADD CONSTRAINT "crm_stage_history_from_stage_id_crm_stage_id_fk" FOREIGN KEY ("from_stage_id") REFERENCES "public"."crm_stage"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "crm_stage_history" ADD CONSTRAINT "crm_stage_history_to_stage_id_crm_stage_id_fk" FOREIGN KEY ("to_stage_id") REFERENCES "public"."crm_stage"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "crm_stage_history" ADD CONSTRAINT "crm_stage_history_changed_by_app_user_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "crm_stage_history" ADD CONSTRAINT "crm_stage_history_responsible_seat_id_seat_id_fk" FOREIGN KEY ("responsible_seat_id") REFERENCES "public"."seat"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "crm_trial" ADD CONSTRAINT "crm_trial_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "crm_trial" ADD CONSTRAINT "crm_trial_deal_id_deal_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deal"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "crm_trial" ADD CONSTRAINT "crm_trial_teacher_seat_id_seat_id_fk" FOREIGN KEY ("teacher_seat_id") REFERENCES "public"."seat"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "crm_trial" ADD CONSTRAINT "crm_trial_sotuvchi_seat_id_seat_id_fk" FOREIGN KEY ("sotuvchi_seat_id") REFERENCES "public"."seat"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "crm_trial" ADD CONSTRAINT "crm_trial_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "crm_ad_spend_uq" ON "crm_ad_spend" USING btree ("business_id","day","level_key");
--> statement-breakpoint
CREATE INDEX "crm_ad_spend_day_idx" ON "crm_ad_spend" USING btree ("business_id","day");
--> statement-breakpoint
CREATE INDEX "crm_group_business_idx" ON "crm_group" USING btree ("business_id","start_date");
--> statement-breakpoint
CREATE INDEX "crm_saved_report_user_idx" ON "crm_saved_report" USING btree ("business_id","user_id");
--> statement-breakpoint
CREATE INDEX "crm_stage_history_deal_idx" ON "crm_stage_history" USING btree ("deal_id","changed_at");
--> statement-breakpoint
CREATE INDEX "crm_stage_history_business_idx" ON "crm_stage_history" USING btree ("business_id","changed_at");
--> statement-breakpoint
CREATE INDEX "crm_stage_history_to_idx" ON "crm_stage_history" USING btree ("business_id","to_stage_id","changed_at");
--> statement-breakpoint
CREATE INDEX "crm_trial_deal_idx" ON "crm_trial" USING btree ("deal_id","scheduled_at");
--> statement-breakpoint
CREATE INDEX "crm_trial_business_idx" ON "crm_trial" USING btree ("business_id","scheduled_at");
--> statement-breakpoint
CREATE INDEX "crm_trial_teacher_idx" ON "crm_trial" USING btree ("business_id","teacher_seat_id");
--> statement-breakpoint
ALTER TABLE "deal" ADD CONSTRAINT "deal_operator_seat_id_seat_id_fk" FOREIGN KEY ("operator_seat_id") REFERENCES "public"."seat"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "deal" ADD CONSTRAINT "deal_sotuvchi_seat_id_seat_id_fk" FOREIGN KEY ("sotuvchi_seat_id") REFERENCES "public"."seat"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "deal" ADD CONSTRAINT "deal_probniy_ustoz_seat_id_seat_id_fk" FOREIGN KEY ("probniy_ustoz_seat_id") REFERENCES "public"."seat"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "deal" ADD CONSTRAINT "deal_asosiy_ustoz_seat_id_seat_id_fk" FOREIGN KEY ("asosiy_ustoz_seat_id") REFERENCES "public"."seat"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "deal_created_idx" ON "deal" USING btree ("business_id","created_at");
--> statement-breakpoint
CREATE INDEX "deal_operator_idx" ON "deal" USING btree ("business_id","operator_seat_id");
--> statement-breakpoint
CREATE INDEX "deal_sotuvchi_idx" ON "deal" USING btree ("business_id","sotuvchi_seat_id");
--> statement-breakpoint
CREATE INDEX "deal_group_idx" ON "deal" USING btree ("business_id","group_id");
--> statement-breakpoint
CREATE INDEX "deal_next_contact_idx" ON "deal" USING btree ("business_id","next_contact_at");
--> statement-breakpoint
ALTER TABLE "deal" ADD CONSTRAINT "deal_group_id_crm_group_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."crm_group"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
-- ═══ Bosqich tarixi: har bir bitim yaratilishi va bosqich o'zgarishi ═══
-- Ilova kodi emas, trigger yozadi: kartochka, kanban, ommaviy amal, avtomatika,
-- import va tashqi sinxron — hammasi bir xil ushlanadi. Kim o'zgartirgani
-- `app.user_id` (withTenant so'rovdagi foydalanuvchidan o'rnatadi); fon
-- ishlari uchun bo'sh — NULL.
CREATE OR REPLACE FUNCTION crm_deal_bosqich_tarixi() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.stage_id IS DISTINCT FROM OLD.stage_id THEN
    INSERT INTO crm_stage_history (business_id, deal_id, pipeline_id, from_stage_id, to_stage_id, changed_by, responsible_seat_id, changed_at)
    VALUES (
      NEW.business_id,
      NEW.id,
      NEW.pipeline_id,
      CASE WHEN TG_OP = 'UPDATE' THEN OLD.stage_id END,
      NEW.stage_id,
      NULLIF(current_setting('app.user_id', true), '')::uuid,
      NEW.responsible_seat_id,
      -- Import qilingan eski lid: tarix uning haqiqiy yaratilgan sanasidan boshlanadi
      CASE WHEN TG_OP = 'INSERT' THEN NEW.created_at ELSE clock_timestamp() END
    );
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS crm_deal_bosqich_tarixi ON "deal";
--> statement-breakpoint
CREATE TRIGGER crm_deal_bosqich_tarixi AFTER INSERT OR UPDATE OF stage_id ON "deal"
  FOR EACH ROW EXECUTE FUNCTION crm_deal_bosqich_tarixi();
--> statement-breakpoint
-- ═══ Rol bo'yicha mas'ul (o'quv markazi jarayoni) ═══
-- Bosqichda `role` bo'lsa:
--   • bitim shu bosqichga KIRGANDA va shu roldagi odam biriktirilgan bo'lsa —
--     joriy mas'ul shu odamga o'tadi (operator → sotuvchi → ustoz…);
--   • mas'ul QO'LDA o'zgartirilsa (yoki yangi bitim) — u shu bosqich roliga yoziladi
--     (masalan, lid taqsimotida operatorga tushgan lid → operator_seat_id).
CREATE OR REPLACE FUNCTION crm_deal_rol_masuli() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  r text;
  rol_seat uuid;
  masul_ozgardi boolean;
BEGIN
  SELECT role INTO r FROM crm_stage WHERE id = NEW.stage_id;
  IF r IS NULL THEN
    RETURN NEW;
  END IF;
  masul_ozgardi := TG_OP = 'INSERT' OR NEW.responsible_seat_id IS DISTINCT FROM OLD.responsible_seat_id;

  rol_seat := CASE r
    WHEN 'operator' THEN NEW.operator_seat_id
    WHEN 'sotuvchi' THEN NEW.sotuvchi_seat_id
    WHEN 'probniy_ustoz' THEN NEW.probniy_ustoz_seat_id
    WHEN 'asosiy_ustoz' THEN NEW.asosiy_ustoz_seat_id
  END;

  IF TG_OP = 'UPDATE' AND NEW.stage_id IS DISTINCT FROM OLD.stage_id AND NOT masul_ozgardi AND rol_seat IS NOT NULL THEN
    NEW.responsible_seat_id := rol_seat;
  ELSIF masul_ozgardi AND NEW.responsible_seat_id IS NOT NULL
        AND (rol_seat IS NULL OR (TG_OP = 'UPDATE' AND NEW.stage_id IS NOT DISTINCT FROM OLD.stage_id)) THEN
    CASE r
      WHEN 'operator' THEN NEW.operator_seat_id := NEW.responsible_seat_id;
      WHEN 'sotuvchi' THEN NEW.sotuvchi_seat_id := NEW.responsible_seat_id;
      WHEN 'probniy_ustoz' THEN NEW.probniy_ustoz_seat_id := NEW.responsible_seat_id;
      WHEN 'asosiy_ustoz' THEN NEW.asosiy_ustoz_seat_id := NEW.responsible_seat_id;
      ELSE NULL;
    END CASE;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS crm_deal_rol_masuli ON "deal";
--> statement-breakpoint
CREATE TRIGGER crm_deal_rol_masuli BEFORE INSERT OR UPDATE OF stage_id, responsible_seat_id ON "deal"
  FOR EACH ROW EXECUTE FUNCTION crm_deal_rol_masuli();
--> statement-breakpoint
-- ═══ Mavjud bitimlar uchun tarixni tiklash ═══
-- 1) `deal_event` dagi yaratilish va bosqich hodisalaridan (haqiqiy vaqtlari bilan)
INSERT INTO crm_stage_history (business_id, deal_id, pipeline_id, from_stage_id, to_stage_id, changed_by, responsible_seat_id, changed_at)
SELECT e.business_id, e.deal_id, s.pipeline_id,
       CASE WHEN e.type = 'stage' AND (e.data->>'fromStageId') ~ '^[0-9a-f-]{36}$' THEN (e.data->>'fromStageId')::uuid END,
       s.id,
       e.author_user_id, d.responsible_seat_id, e.created_at
FROM deal_event e
JOIN deal d ON d.id = e.deal_id
JOIN crm_stage s ON s.id = CASE
  WHEN e.type = 'stage' AND (e.data->>'toStageId') ~ '^[0-9a-f-]{36}$' THEN (e.data->>'toStageId')::uuid
  WHEN e.type = 'created' AND (e.data->>'stageId') ~ '^[0-9a-f-]{36}$' THEN (e.data->>'stageId')::uuid
END
WHERE e.type IN ('created', 'stage');
--> statement-breakpoint
-- 2) Yaratilish hodisasi yo'q bitimlar — yaratilgan sanasi bilan boshlang'ich yozuv
INSERT INTO crm_stage_history (business_id, deal_id, pipeline_id, from_stage_id, to_stage_id, responsible_seat_id, changed_at)
SELECT d.business_id, d.id, d.pipeline_id, NULL, COALESCE(
         (SELECT h.from_stage_id FROM crm_stage_history h WHERE h.deal_id = d.id ORDER BY h.changed_at LIMIT 1),
         d.stage_id),
       d.responsible_seat_id, d.created_at
FROM deal d
WHERE NOT EXISTS (SELECT 1 FROM crm_stage_history h WHERE h.deal_id = d.id AND h.from_stage_id IS NULL);
--> statement-breakpoint
-- 3) Oxirgi yozuv joriy bosqichga mos kelmasa (tashqi sinxron hodisasiz ko'chirgan) — joriy holat
INSERT INTO crm_stage_history (business_id, deal_id, pipeline_id, from_stage_id, to_stage_id, responsible_seat_id, changed_at)
SELECT d.business_id, d.id, d.pipeline_id, l.to_stage_id, d.stage_id, d.responsible_seat_id, GREATEST(d.stage_entered_at, l.changed_at)
FROM deal d
JOIN LATERAL (SELECT h.to_stage_id, h.changed_at FROM crm_stage_history h WHERE h.deal_id = d.id ORDER BY h.changed_at DESC LIMIT 1) l ON true
WHERE l.to_stage_id IS DISTINCT FROM d.stage_id;
--> statement-breakpoint
-- ═══ Reklama manbasi: mavjud bitimlar uchun qabul qilingan murojaatdan ═══
UPDATE deal d SET
  ad_campaign_id   = COALESCE(d.ad_campaign_id,   NULLIF(i.payload->>'campaignId', '')),
  ad_campaign_name = COALESCE(d.ad_campaign_name, NULLIF(i.payload->>'campaignName', '')),
  ad_adset_id      = COALESCE(d.ad_adset_id,      NULLIF(i.payload->>'adsetId', '')),
  ad_adset_name    = COALESCE(d.ad_adset_name,    NULLIF(i.payload->>'adsetName', '')),
  ad_id            = COALESCE(d.ad_id,            NULLIF(i.payload->>'adId', '')),
  ad_name          = COALESCE(d.ad_name,          NULLIF(i.payload->>'adName', '')),
  ad_form_id       = COALESCE(d.ad_form_id,       NULLIF(i.payload->>'formId', ''))
FROM crm_inbox i
WHERE i.deal_id = d.id
  AND (i.payload ? 'campaignId' OR i.payload ? 'campaignName' OR i.payload ? 'adId' OR i.payload ? 'formId');
--> statement-breakpoint
-- ═══ Murojaat bitimga aylanganda reklama manbasi bitimga ko'chadi ═══
-- Qabul qaysi yo'l bilan bo'lmasin (qo'lda, forma avto-qabuli, Make, mavjud
-- bitimga bog'lash) — `crm_inbox.deal_id` o'rnatilgan payt ushlanadi.
-- Bitimda allaqachon bor qiymat ustidan yozilmaydi.
CREATE OR REPLACE FUNCTION crm_inbox_reklama_manbasi() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.deal_id IS NULL OR (TG_OP = 'UPDATE' AND NEW.deal_id IS NOT DISTINCT FROM OLD.deal_id) THEN
    RETURN NULL;
  END IF;
  UPDATE deal d SET
    ad_campaign_id   = COALESCE(d.ad_campaign_id,   NULLIF(NEW.payload->>'campaignId', '')),
    ad_campaign_name = COALESCE(d.ad_campaign_name, NULLIF(NEW.payload->>'campaignName', '')),
    ad_adset_id      = COALESCE(d.ad_adset_id,      NULLIF(NEW.payload->>'adsetId', '')),
    ad_adset_name    = COALESCE(d.ad_adset_name,    NULLIF(NEW.payload->>'adsetName', '')),
    ad_id            = COALESCE(d.ad_id,            NULLIF(NEW.payload->>'adId', '')),
    ad_name          = COALESCE(d.ad_name,          NULLIF(NEW.payload->>'adName', '')),
    ad_form_id       = COALESCE(d.ad_form_id,       NULLIF(NEW.payload->>'formId', '')),
    utm = CASE WHEN d.utm = '{}'::jsonb AND jsonb_typeof(NEW.payload->'utm') = 'object' THEN NEW.payload->'utm' ELSE d.utm END
  WHERE d.id = NEW.deal_id;
  RETURN NULL;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS crm_inbox_reklama_manbasi ON "crm_inbox";
--> statement-breakpoint
CREATE TRIGGER crm_inbox_reklama_manbasi AFTER INSERT OR UPDATE OF deal_id ON "crm_inbox"
  FOR EACH ROW EXECUTE FUNCTION crm_inbox_reklama_manbasi();
