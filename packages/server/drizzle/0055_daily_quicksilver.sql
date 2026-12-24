CREATE TABLE "index_days" (
	"si" integer NOT NULL,
	"day" integer NOT NULL,
	"commits" integer NOT NULL,
	"signatures" integer[] NOT NULL,
	"counts" integer[] NOT NULL,
	"lasts" bigint[] NOT NULL,
	CONSTRAINT "index_days_si_day_pk" PRIMARY KEY("si","day")
);
--> statement-breakpoint
CREATE INDEX "repositories_index" ON "repositories" USING btree ("index_id");