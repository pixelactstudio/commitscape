ALTER TABLE "github_releases" ADD COLUMN "body" text;--> statement-breakpoint
ALTER TABLE "pull_requests" ADD COLUMN "checks_seconds" integer;--> statement-breakpoint
ALTER TABLE "repo_branches" ADD COLUMN "rebased" boolean DEFAULT false NOT NULL;