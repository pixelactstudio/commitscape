CREATE TABLE "issues" (
	"repo_id" text NOT NULL,
	"number" integer NOT NULL,
	"author" text,
	"state" text NOT NULL,
	"reason" text,
	"title" text NOT NULL,
	"labels" jsonb,
	"created_at" bigint NOT NULL,
	"closed_at" bigint,
	"updated_at" bigint NOT NULL,
	"comments" integer,
	CONSTRAINT "issues_repo_id_number_pk" PRIMARY KEY("repo_id","number")
);
--> statement-breakpoint
CREATE TABLE "pull_closes" (
	"repo_id" text NOT NULL,
	"number" integer NOT NULL,
	"issue" integer NOT NULL,
	"title" text NOT NULL,
	"state" text NOT NULL,
	CONSTRAINT "pull_closes_repo_id_number_issue_pk" PRIMARY KEY("repo_id","number","issue")
);
--> statement-breakpoint
CREATE TABLE "review_comments" (
	"repo_id" text NOT NULL,
	"id" bigint NOT NULL,
	"number" integer,
	"path" text NOT NULL,
	"author" text,
	"created_at" bigint NOT NULL,
	CONSTRAINT "review_comments_repo_id_id_pk" PRIMARY KEY("repo_id","id")
);
--> statement-breakpoint
ALTER TABLE "pull_requests" ADD COLUMN "head_sha" text;--> statement-breakpoint
ALTER TABLE "pull_requests" ADD COLUMN "checks" text;--> statement-breakpoint
ALTER TABLE "pull_requests" ADD COLUMN "first_commit_at" bigint;--> statement-breakpoint
ALTER TABLE "repositories" ADD COLUMN "issues_at" text;--> statement-breakpoint
ALTER TABLE "repositories" ADD COLUMN "issues_read_at" bigint;--> statement-breakpoint
ALTER TABLE "repositories" ADD COLUMN "issues_cursor" text;--> statement-breakpoint
ALTER TABLE "repositories" ADD COLUMN "issues_mark" text;--> statement-breakpoint
ALTER TABLE "repositories" ADD COLUMN "review_comments_at" text;--> statement-breakpoint
ALTER TABLE "repositories" ADD COLUMN "review_comments_read_at" bigint;--> statement-breakpoint
ALTER TABLE "issues" ADD CONSTRAINT "issues_repo_id_repositories_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pull_closes" ADD CONSTRAINT "pull_closes_repo_id_repositories_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_comments" ADD CONSTRAINT "review_comments_repo_id_repositories_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "issues_author" ON "issues" USING btree ("repo_id","author");--> statement-breakpoint
CREATE INDEX "pull_closes_issue" ON "pull_closes" USING btree ("repo_id","issue");--> statement-breakpoint
CREATE INDEX "review_comments_path" ON "review_comments" USING btree ("repo_id","path");--> statement-breakpoint
CREATE INDEX "review_comments_author" ON "review_comments" USING btree ("repo_id","author");