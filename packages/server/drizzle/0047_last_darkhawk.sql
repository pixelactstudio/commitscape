CREATE TABLE "pins" (
	"user_id" text NOT NULL,
	"repo_id" text NOT NULL,
	"pinned_at" bigint NOT NULL,
	CONSTRAINT "pins_user_id_repo_id_pk" PRIMARY KEY("user_id","repo_id")
);
--> statement-breakpoint
ALTER TABLE "pins" ADD CONSTRAINT "pins_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;