CREATE TYPE "public"."erasure_withdraw_reason" AS ENUM('mistake', 'changed_mind');--> statement-breakpoint
DROP INDEX "erasure_requests_one_open_household_idx";--> statement-breakpoint
DROP INDEX "erasure_requests_one_open_user_idx";--> statement-breakpoint
ALTER TABLE "erasure_requests" ADD COLUMN "withdrawn_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "erasure_requests" ADD COLUMN "withdrawn_by" uuid;--> statement-breakpoint
ALTER TABLE "erasure_requests" ADD COLUMN "withdraw_reason" "erasure_withdraw_reason";--> statement-breakpoint
ALTER TABLE "erasure_requests" ADD CONSTRAINT "erasure_requests_withdrawn_by_users_id_fk" FOREIGN KEY ("withdrawn_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "erasure_requests_one_open_household_idx" ON "erasure_requests" USING btree ("household_id") WHERE "erasure_requests"."erased_at" IS NULL AND "erasure_requests"."withdrawn_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "erasure_requests_one_open_user_idx" ON "erasure_requests" USING btree ("user_id") WHERE "erasure_requests"."erased_at" IS NULL AND "erasure_requests"."withdrawn_at" IS NULL;--> statement-breakpoint
ALTER TABLE "erasure_requests" ADD CONSTRAINT "erasure_requests_withdrawn_check" CHECK (("erasure_requests"."withdrawn_at" IS NULL) = ("erasure_requests"."withdrawn_by" IS NULL) AND ("erasure_requests"."withdrawn_at" IS NULL) = ("erasure_requests"."withdraw_reason" IS NULL));--> statement-breakpoint
ALTER TABLE "erasure_requests" ADD CONSTRAINT "erasure_requests_one_outcome_check" CHECK ("erasure_requests"."erased_at" IS NULL OR "erasure_requests"."withdrawn_at" IS NULL);