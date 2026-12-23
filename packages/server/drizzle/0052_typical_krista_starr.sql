CREATE TABLE "closings" (
	"key" text PRIMARY KEY NOT NULL,
	"at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "copies" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"path" text NOT NULL,
	"title" text NOT NULL,
	"people" text[] DEFAULT '{}' NOT NULL,
	"parts" integer NOT NULL,
	"bytes" integer NOT NULL,
	"version" text NOT NULL,
	"since" bigint NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "copy_packs" (
	"copy_id" text NOT NULL,
	"part" smallint NOT NULL,
	"pack" text NOT NULL,
	CONSTRAINT "copy_packs_copy_id_part_pk" PRIMARY KEY("copy_id","part")
);
--> statement-breakpoint
CREATE TABLE "copy_repositories" (
	"copy_id" text NOT NULL,
	"name" text NOT NULL,
	"github_id" bigint,
	"checked_at" bigint,
	CONSTRAINT "copy_repositories_copy_id_name_pk" PRIMARY KEY("copy_id","name")
);
--> statement-breakpoint
CREATE TABLE "kept_packs" (
	"pack" text PRIMARY KEY NOT NULL,
	"si" integer NOT NULL,
	"bytes" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "copies" ADD CONSTRAINT "copies_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copy_packs" ADD CONSTRAINT "copy_packs_copy_id_copies_id_fk" FOREIGN KEY ("copy_id") REFERENCES "public"."copies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copy_packs" ADD CONSTRAINT "copy_packs_pack_kept_packs_pack_fk" FOREIGN KEY ("pack") REFERENCES "public"."kept_packs"("pack") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copy_repositories" ADD CONSTRAINT "copy_repositories_copy_id_copies_id_fk" FOREIGN KEY ("copy_id") REFERENCES "public"."copies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "copies_user_created" ON "copies" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "copy_packs_pack" ON "copy_packs" USING btree ("pack");--> statement-breakpoint
CREATE INDEX "copy_repositories_name" ON "copy_repositories" USING btree ("name");--> statement-breakpoint
CREATE INDEX "copy_repositories_github_id" ON "copy_repositories" USING btree ("github_id");--> statement-breakpoint
CREATE INDEX "copy_repositories_checked" ON "copy_repositories" USING btree ("checked_at");--> statement-breakpoint
CREATE INDEX "kept_packs_si" ON "kept_packs" USING btree ("si");