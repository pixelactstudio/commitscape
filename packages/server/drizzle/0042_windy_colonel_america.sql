CREATE TABLE "gathered" (
	"repo_id" text PRIMARY KEY NOT NULL,
	"head" text,
	"key" text,
	"github" text,
	"state" text DEFAULT 'queued' NOT NULL,
	"asked_at" bigint NOT NULL,
	"gathered_at" bigint
);
--> statement-breakpoint
ALTER TABLE "gathered" ADD CONSTRAINT "gathered_repo_id_repositories_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;