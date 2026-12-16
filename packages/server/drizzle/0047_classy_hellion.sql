CREATE TABLE "digest_hooks" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"repo_id" text NOT NULL,
	"kind" text NOT NULL,
	"url" text NOT NULL,
	"hint" text NOT NULL,
	"created_at" bigint NOT NULL,
	"sent_week" bigint,
	"sent_at" bigint,
	"failure" text
);
--> statement-breakpoint
CREATE TABLE "vitals_weeks" (
	"repo_id" text NOT NULL,
	"week" bigint NOT NULL,
	"status" text NOT NULL,
	"maintainers" integer NOT NULL,
	"bus_factor" integer,
	"read_at" bigint NOT NULL,
	CONSTRAINT "vitals_weeks_repo_id_week_pk" PRIMARY KEY("repo_id","week")
);
--> statement-breakpoint
ALTER TABLE "digest_hooks" ADD CONSTRAINT "digest_hooks_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "digest_hooks" ADD CONSTRAINT "digest_hooks_repo_id_repositories_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vitals_weeks" ADD CONSTRAINT "vitals_weeks_repo_id_repositories_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "digest_hooks_user_repo" ON "digest_hooks" USING btree ("user_id","repo_id");