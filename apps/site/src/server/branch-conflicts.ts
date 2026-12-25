import "@tanstack/react-start/server-only";
import { and, eq, sql } from "drizzle-orm";
import type { GitConflictsAcross } from "@commitscape/data";
import { schema, scoped } from "@commitscape/server";
import { gitOf } from "./git";
import { rowsOf } from "./pulls";
import type { Deps, Viewer } from "./repos";

const { repoBranchDetails, repoBranches, repositories } = schema;

const FILES_KEPT = 50;
const HOLDERS_SHOWN = 3;

const kept = new Map<string, GitConflictsAcross>();
const KEPT = 100;

/** Likely conflicts across every open branch at once: for each branch, the files it changes, how many of them the default branch changed after the branch left it, and who holds them; and each such file once, with the branches that change it, the commits on the default branch since the earliest of their forks, and the person who holds it. */
export async function branchConflicts(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
): Promise<GitConflictsAcross> {
  const { row, git } = await gitOf(deps, viewer, owner, name);
  const key = `${row.id}@${git.builtAt}-${row.indexId ?? 0}`;
  const had = kept.get(key);
  if (had) return had;
  const [repo] = await deps.db
    .select({ si: repositories.indexId })
    .from(repositories)
    .where(eq(repositories.id, row.id));
  const si = repo?.si ?? null;
  const empty: GitConflictsAcross = { branches: [], files: [], filesTotal: 0 };
  if (si === null) return empty;
  const own = scoped(deps.db, [row.id], [si]);
  const branches = await deps.db
    .select({
      position: repoBranches.position,
      name: repoBranches.name,
      baseAt: repoBranches.baseAt,
      merged: repoBranches.merged,
      bot: repoBranches.bot,
      files: repoBranchDetails.files,
    })
    .from(repoBranches)
    .innerJoin(
      repoBranchDetails,
      and(
        eq(repoBranchDetails.repoId, repoBranches.repoId),
        eq(repoBranchDetails.position, repoBranches.position),
      ),
    )
    .where(eq(repoBranches.repoId, row.id));
  const open = branches.filter((b) => !b.merged && !b.bot && b.name !== git.branch);
  const paths = [...new Set(open.flatMap((b) => b.files.map((f) => f.path)))];
  if (paths.length === 0)
    return remember(key, {
      branches: open.map((b) => ({
        position: b.position,
        files: b.files.length,
        conflicts: 0,
        holders: [],
      })),
      files: [],
      filesTotal: 0,
    });
  const named = rowsOf<{ file: number; path: string }>(
    await own.execute(sql`
      SELECT file, path FROM index_files WHERE si = ${si} AND path = ANY (${sql.param(paths)}::text[])
      UNION
      SELECT file, path FROM index_file_paths WHERE si = ${si} AND path = ANY (${sql.param(paths)}::text[])`),
  );
  const idOf = new Map<string, number>();
  for (const n of named) if (!idOf.has(n.path)) idOf.set(n.path, n.file);
  const pairs = open.flatMap((b) =>
    b.baseAt > 0
      ? b.files.flatMap((f) =>
          idOf.has(f.path)
            ? [{ position: b.position, baseAt: b.baseAt, file: idOf.get(f.path) ?? 0 }]
            : [],
        )
      : [],
  );
  const earliest = Math.min(...pairs.map((p) => p.baseAt), Number.MAX_SAFE_INTEGER);
  const [hits, owners] = await Promise.all([
    pairs.length === 0
      ? Promise.resolve(null)
      : own.execute(sql`
          WITH b(position, base_at, file) AS (SELECT * FROM unnest(${sql.param(pairs.map((p) => p.position))}::int[], ${sql.param(pairs.map((p) => p.baseAt))}::bigint[], ${sql.param(pairs.map((p) => p.file))}::int[]))
          SELECT b.position, b.file, count(*)::int AS commits
          FROM index_commits c CROSS JOIN LATERAL unnest(c.files) AS u(file)
          JOIN b ON b.file = u.file AND c.arrival > b.base_at
          WHERE c.si = ${si} AND (c.flags & 9) = 8 AND c.arrival > ${earliest}
          GROUP BY b.position, b.file`),
    own.execute(sql`
      WITH per AS (
        SELECT u.file, p.person, count(*)::int AS n
        FROM index_commits c CROSS JOIN LATERAL unnest(c.files) AS u(file)
        JOIN index_people p ON p.si = c.si AND p.signature = c.signature
        WHERE c.si = ${si} AND (c.flags & 13) = 8 AND u.file = ANY (${sql.param([...idOf.values()])}::int[]) AND p.person IS NOT NULL AND NOT p.bot
        GROUP BY u.file, p.person),
      top AS (SELECT DISTINCT ON (file) file, person, n FROM per ORDER BY file, n DESC, person)
      SELECT top.file, top.n, who.name, who.login FROM top
      JOIN (SELECT person, max(coalesce(person_name, name)) AS name, max(login) AS login FROM index_people WHERE si = ${si} AND person IS NOT NULL GROUP BY person) who ON who.person = top.person`),
  ]);
  const holderOf = new Map(
    rowsOf<{ file: number; n: number; name: string; login: string | null }>(owners).map((o) => [
      o.file,
      { name: o.name, login: o.login },
    ]),
  );
  const pathOf = new Map([...idOf.entries()].map(([p, f]) => [f, p]));
  const byBranch = new Map<number, number>();
  const byFile = new Map<number, { positions: number[]; main: number }>();
  for (const h of rowsOf<{ position: number; file: number; commits: number }>(hits)) {
    byBranch.set(h.position, (byBranch.get(h.position) ?? 0) + 1);
    const f = byFile.get(h.file) ?? { positions: [], main: 0 };
    f.positions.push(h.position);
    f.main = Math.max(f.main, h.commits);
    byFile.set(h.file, f);
  }
  const nameOf = new Map(open.map((b) => [b.position, b.name]));
  const files = [...byFile.entries()]
    .map(([file, f]) => ({
      path: pathOf.get(file) ?? "",
      branches: f.positions
        .map((p) => nameOf.get(p) ?? "")
        .filter(Boolean)
        .sort(),
      main: f.main,
      holder: holderOf.get(file) ?? null,
    }))
    .sort(
      (a, b) =>
        b.branches.length - a.branches.length || b.main - a.main || a.path.localeCompare(b.path),
    );
  const result: GitConflictsAcross = {
    branches: open.map((b) => {
      const tally = new Map<string, { name: string; login: string | null; files: number }>();
      for (const f of b.files) {
        const id = idOf.get(f.path);
        const h = id === undefined ? undefined : holderOf.get(id);
        if (!h) continue;
        const k = h.login ?? h.name;
        const t = tally.get(k) ?? { ...h, files: 0 };
        t.files++;
        tally.set(k, t);
      }
      const holders = [...tally.values()]
        .sort((x, y) => y.files - x.files)
        .slice(0, HOLDERS_SHOWN)
        .map(({ name: n, login }) => ({ name: n, login }));
      return {
        position: b.position,
        files: b.files.length,
        conflicts: byBranch.get(b.position) ?? 0,
        holders,
      };
    }),
    files: files.slice(0, FILES_KEPT),
    filesTotal: files.length,
  };
  return remember(key, result);
}

function remember(key: string, value: GitConflictsAcross): GitConflictsAcross {
  kept.set(key, value);
  if (kept.size > KEPT) kept.delete(kept.keys().next().value as string);
  return value;
}
