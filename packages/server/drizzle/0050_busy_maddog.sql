CREATE TABLE "repo_ages" (
	"repo_id" text PRIMARY KEY NOT NULL,
	"head" text NOT NULL,
	"ages" jsonb NOT NULL,
	"counted_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "surviving" ADD COLUMN "years" jsonb;--> statement-breakpoint
ALTER TABLE "repo_ages" ADD CONSTRAINT "repo_ages_repo_id_repositories_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;