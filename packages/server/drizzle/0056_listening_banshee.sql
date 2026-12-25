CREATE OR REPLACE FUNCTION "stored_index_deleted"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM "index_commits" WHERE "si" = OLD."id";
  DELETE FROM "index_commit_lines" WHERE "si" = OLD."id";
  DELETE FROM "index_days" WHERE "si" = OLD."id";
  DELETE FROM "index_files" WHERE "si" = OLD."id";
  DELETE FROM "index_file_paths" WHERE "si" = OLD."id";
  DELETE FROM "index_folders" WHERE "si" = OLD."id";
  DELETE FROM "index_persons" WHERE "si" = OLD."id";
  DELETE FROM "index_people" WHERE "si" = OLD."id";
  DELETE FROM "index_head_files" WHERE "si" = OLD."id";
  RETURN OLD;
END $$;--> statement-breakpoint
INSERT INTO "index_days" ("si", "day", "commits", "signatures", "counts", "lasts")
SELECT "si", "day", sum("n")::int, array_agg("signature" ORDER BY "signature"), array_agg("n" ORDER BY "signature"), array_agg("last" ORDER BY "signature")
FROM (
  SELECT c."si", floor((c."at" + c."offset" * 60) / 86400::float8)::int AS "day", c."signature", count(*)::int AS "n", max(c."at") AS "last"
  FROM "index_commits" c
  WHERE (c."flags" & 1) = 0
    AND ((c."flags" & 8) = 8 OR c."si" <> ALL (ARRAY(SELECT i."id" FROM "stored_indexes" i WHERE EXISTS (SELECT 1 FROM "index_commits" m WHERE m."si" = i."id" AND (m."flags" & 8) = 8))))
  GROUP BY 1, 2, 3
) made
GROUP BY "si", "day"
ON CONFLICT DO NOTHING;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "note_changes"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  "named" text[];
  "one" text;
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    EXECUTE format('SELECT array_agg(k) FROM (SELECT DISTINCT coalesce(%I::text, '''') AS k FROM "after" LIMIT 33) s', TG_ARGV[0]) INTO "named";
  ELSIF TG_ARGV[1] IS NULL THEN
    EXECUTE format('SELECT array_agg(k) FROM (SELECT coalesce(%1$I::text, '''') AS k FROM "before" UNION SELECT coalesce(%1$I::text, '''') FROM "after" LIMIT 33) s', TG_ARGV[0]) INTO "named";
  ELSE
    EXECUTE format('SELECT array_agg(k) FROM (
      SELECT k FROM (SELECT coalesce(%1$I::text, '''') AS k, to_jsonb(b) - %2$L::text[] AS r FROM "before" b EXCEPT SELECT coalesce(%1$I::text, ''''), to_jsonb(a) - %2$L::text[] FROM "after" a) gone
      UNION
      SELECT k FROM (SELECT coalesce(%1$I::text, '''') AS k, to_jsonb(a) - %2$L::text[] AS r FROM "after" a EXCEPT SELECT coalesce(%1$I::text, ''''), to_jsonb(b) - %2$L::text[] FROM "before" b) made
      LIMIT 33) s', TG_ARGV[0], TG_ARGV[1]) INTO "named";
  END IF;
  IF "named" IS NULL THEN
    RETURN NULL;
  END IF;
  IF cardinality("named") > 32 OR '' = ANY ("named") THEN
    PERFORM pg_notify('rows_changed', TG_TABLE_NAME);
  ELSE
    FOREACH "one" IN ARRAY "named" LOOP
      PERFORM pg_notify('rows_changed', TG_TABLE_NAME || E'\n' || "one");
    END LOOP;
  END IF;
  RETURN NULL;
END $$;--> statement-breakpoint
DO $$
DECLARE
  "t" record;
  "given" text;
BEGIN
  FOR "t" IN SELECT * FROM (VALUES
    ('user', 'id', NULL),
    ('session', 'user_id', NULL),
    ('account', 'user_id', NULL),
    ('verification', 'id', NULL),
    ('repositories', 'id', '{viewed_at,checked_at}'),
    ('repo_names', 'id', NULL),
    ('builds', 'repo_id', NULL),
    ('shares', 'id', NULL),
    ('repo_people', 'repo_id', NULL),
    ('profiles', 'login', NULL),
    ('surviving', 'repo_id', NULL),
    ('repo_ages', 'repo_id', NULL),
    ('pull_requests', 'repo_id', NULL),
    ('pull_closes', 'repo_id', NULL),
    ('issues', 'repo_id', NULL),
    ('review_comments', 'repo_id', NULL),
    ('github_releases', 'repo_id', NULL),
    ('pull_reviews', 'repo_id', NULL),
    ('people', 'login', NULL),
    ('person_settings', 'user_id', NULL),
    ('proofs', 'id', NULL),
    ('copies', 'id', NULL),
    ('kept_packs', 'pack', NULL),
    ('copy_packs', 'copy_id', NULL),
    ('copy_repositories', 'copy_id', NULL),
    ('closings', 'key', NULL),
    ('lent_tokens', 'repo_id', NULL),
    ('api_tokens', 'user_id', '{used_at}'),
    ('gathered', 'repo_id', NULL),
    ('repo_events', 'repo_id', NULL),
    ('private_work', 'login', NULL),
    ('user_repositories', 'user_id', NULL),
    ('person_homes', 'user_id', '{seen_at}'),
    ('done_needs', 'user_id', NULL),
    ('person_days', 'login', NULL),
    ('repo_git', 'repo_id', NULL),
    ('repo_blobs', 'repo_id', NULL),
    ('repo_branches', 'repo_id', NULL),
    ('repo_branch_details', 'repo_id', NULL),
    ('repo_tags', 'repo_id', NULL),
    ('repo_states', 'repo_id', '{used_at}'),
    ('stored_indexes', 'id', NULL),
    ('vitals_weeks', 'repo_id', NULL),
    ('digest_hooks', 'repo_id', NULL)
  ) AS v("name", "by", "aside") LOOP
    "given" := quote_literal("t"."by") || coalesce(', ' || quote_literal("t"."aside"), '');
    EXECUTE format('CREATE TRIGGER "note_inserts" AFTER INSERT ON %I REFERENCING NEW TABLE AS "after" FOR EACH STATEMENT EXECUTE FUNCTION "note_changes"(%s)', "t"."name", "given");
    EXECUTE format('CREATE TRIGGER "note_updates" AFTER UPDATE ON %I REFERENCING OLD TABLE AS "before" NEW TABLE AS "after" FOR EACH STATEMENT EXECUTE FUNCTION "note_changes"(%s)', "t"."name", "given");
    EXECUTE format('CREATE TRIGGER "note_deletes" AFTER DELETE ON %I REFERENCING OLD TABLE AS "after" FOR EACH STATEMENT EXECUTE FUNCTION "note_changes"(%s)', "t"."name", "given");
  END LOOP;
END $$;
