CREATE TABLE "user_repositories" (
	"user_id" text NOT NULL,
	"repo_id" text NOT NULL,
	"viewed_at" bigint,
	"pinned" boolean DEFAULT false NOT NULL,
	"pinned_at" bigint,
	CONSTRAINT "user_repositories_user_id_repo_id_pk" PRIMARY KEY("user_id","repo_id")
);
--> statement-breakpoint
ALTER TABLE "user_repositories" ADD CONSTRAINT "user_repositories_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_repositories" ADD CONSTRAINT "user_repositories_repo_id_repositories_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;