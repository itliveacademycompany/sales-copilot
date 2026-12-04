CREATE TABLE "crm_branch" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"name" text NOT NULL,
	"short_name" text NOT NULL,
	"rooms" integer DEFAULT 7 NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "crm_group" ADD COLUMN "branch_id" uuid;--> statement-breakpoint
ALTER TABLE "crm_group" ADD COLUMN "room" integer;--> statement-breakpoint
ALTER TABLE "crm_group" ADD COLUMN "audience" text;--> statement-breakpoint
ALTER TABLE "crm_group" ADD COLUMN "dars" text;--> statement-breakpoint
ALTER TABLE "crm_group" ADD COLUMN "probniy" text;--> statement-breakpoint
ALTER TABLE "crm_group" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "crm_branch" ADD CONSTRAINT "crm_branch_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "crm_branch_business_idx" ON "crm_branch" USING btree ("business_id","sort");--> statement-breakpoint
ALTER TABLE "crm_group" ADD CONSTRAINT "crm_group_branch_id_crm_branch_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."crm_branch"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "crm_group_branch_idx" ON "crm_group" USING btree ("business_id","branch_id");