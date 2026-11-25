CREATE TYPE "public"."ai_status" AS ENUM('pending', 'done', 'skipped', 'failed', 'deferred');--> statement-breakpoint
CREATE TYPE "public"."notification_status" AS ENUM('sent', 'skipped', 'failed');--> statement-breakpoint
CREATE TABLE "daily_summaries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"day" text NOT NULL,
	"summary" text,
	"stats" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"model" text,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cost_usd" numeric(12, 6) DEFAULT '0' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"key" text NOT NULL,
	"recipients" text[] DEFAULT '{}'::text[] NOT NULL,
	"status" "notification_status" NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "ai_status" "ai_status" DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "ai_error" text;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "body_purged_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "products" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "threads" ADD COLUMN "ai_category" text;--> statement-breakpoint
ALTER TABLE "threads" ADD COLUMN "ai_priority" "priority";--> statement-breakpoint
ALTER TABLE "threads" ADD COLUMN "ai_summary" text;--> statement-breakpoint
ALTER TABLE "threads" ADD COLUMN "ai_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "receive_digest" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "receive_alerts" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_summaries" ADD CONSTRAINT "daily_summaries_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_log" ADD CONSTRAINT "notification_log_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "daily_summaries_tenant_id_day_index" ON "daily_summaries" USING btree ("tenant_id","day");--> statement-breakpoint
CREATE UNIQUE INDEX "notification_log_tenant_id_kind_key_index" ON "notification_log" USING btree ("tenant_id","kind","key");--> statement-breakpoint
CREATE INDEX "notification_log_tenant_id_created_at_index" ON "notification_log" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE INDEX "messages_ai_status_created_at_index" ON "messages" USING btree ("ai_status","created_at");--> statement-breakpoint
CREATE INDEX "threads_tenant_id_ai_category_index" ON "threads" USING btree ("tenant_id","ai_category");