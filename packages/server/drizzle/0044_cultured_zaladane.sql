CREATE TABLE "github_releases" (
	"repo_id" text NOT NULL,
	"tag" text NOT NULL,
	"name" text,
	"prerelease" boolean NOT NULL,
	"published_at" bigint,
	"url" text NOT NULL,
	CONSTRAINT "github_releases_repo_id_tag_pk" PRIMARY KEY("repo_id","tag")
);
--> statement-breakpoint
ALTER TABLE "repositories" ADD COLUMN "releases_read_at" bigint;--> statement-breakpoint
ALTER TABLE "github_releases" ADD CONSTRAINT "github_releases_repo_id_repositories_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;