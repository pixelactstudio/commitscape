CREATE TABLE "person_settings" (
	"user_id" text PRIMARY KEY NOT NULL,
	"window" text,
	"clock" text DEFAULT 'commits' NOT NULL,
	"zone" text,
	"digest" text DEFAULT 'off' NOT NULL,
	"digest_sent_at" bigint,
	"build_done" boolean DEFAULT false NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "person_settings" ADD CONSTRAINT "person_settings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "person_settings_digest" ON "person_settings" USING btree ("digest");