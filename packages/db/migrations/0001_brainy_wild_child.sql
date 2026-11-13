CREATE TYPE "public"."mailbox_error_kind" AS ENUM('auth', 'connection', 'other');--> statement-breakpoint
ALTER TABLE "mailboxes" ADD COLUMN "error_kind" "mailbox_error_kind";--> statement-breakpoint
ALTER TABLE "mailboxes" ADD COLUMN "consecutive_failures" integer DEFAULT 0 NOT NULL;