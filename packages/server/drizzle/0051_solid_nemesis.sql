CREATE TABLE "done_needs" (
	"user_id" text NOT NULL,
	"key" text NOT NULL,
	"at" bigint NOT NULL,
	CONSTRAINT "done_needs_user_id_key_pk" PRIMARY KEY("user_id","key")
);
--> statement-breakpoint
CREATE TABLE "person_days" (
	"login" text NOT NULL,
	"scope" text NOT NULL,
	"data" jsonb NOT NULL,
	"fetched_at" bigint NOT NULL,
	CONSTRAINT "person_days_login_scope_pk" PRIMARY KEY("login","scope")
);
--> statement-breakpoint
CREATE TABLE "person_homes" (
	"user_id" text PRIMARY KEY NOT NULL,
	"seen_at" bigint,
	"since" bigint,
	"needs" jsonb,
	"needs_at" bigint
);
--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "private_show" text DEFAULT 'hidden' NOT NULL;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "versus" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "listed" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "show_location" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "person_settings" ADD COLUMN "start" text DEFAULT 'home' NOT NULL;--> statement-breakpoint
ALTER TABLE "pull_requests" ADD COLUMN "checks_passed" integer;--> statement-breakpoint
ALTER TABLE "pull_requests" ADD COLUMN "checks_failed" integer;--> statement-breakpoint
ALTER TABLE "pull_requests" ADD COLUMN "checks_total" integer;--> statement-breakpoint
ALTER TABLE "pull_requests" ADD COLUMN "asked" jsonb;--> statement-breakpoint
ALTER TABLE "pull_requests" ADD COLUMN "folders" text[];--> statement-breakpoint
ALTER TABLE "user_repositories" ADD COLUMN "followed" boolean;--> statement-breakpoint
ALTER TABLE "user_repositories" ADD COLUMN "left_out" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "done_needs" ADD CONSTRAINT "done_needs_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_homes" ADD CONSTRAINT "person_homes_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pull_requests_state" ON "pull_requests" USING btree ("repo_id","state");--> statement-breakpoint
CREATE INDEX "pull_requests_author" ON "pull_requests" USING btree ("author","created_at");--> statement-breakpoint
CREATE INDEX "pull_reviews_reviewer" ON "pull_reviews" USING btree ("reviewer","first_at");