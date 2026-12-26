import "@tanstack/react-start/server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { pullOf, type GitPull, type PullInsight } from "@commitscape/data";
import { gitPullKey, readGitJson, schema, scoped } from "@commitscape/server";
import { withPack } from "./answers";
import { gitOf } from "./git";
import { SiteError } from "./http";
import { rowsOf } from "./pulls";
import type { Deps, Viewer } from "./repos";

const { indexCommits, pullRequests } = schema;

const MAINLINE = 8;
const NAMED_MOST = 40;
const AT_ONCE = 2;

const nothing = (number: number): PullInsight => ({
  number,
  source: "none",
  touched: 0,
  known: 0,
  together: 0,
  holders: [],
  partners: [],
  landed: [],
  files: [],
  filesTotal: 0,
});

/** `pullInsight` of many pull requests, the commits that name any of them found in one read of the Stored Index. */
export async function pullInsights(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
  numbers: readonly number[],
): Promise<Map<number, PullInsight>> {
  const { row, git } = await gitOf(deps, viewer, owner, name);
  const si = row.indexId;
  if (numbers.length === 0 || si === null) return new Map(numbers.map((n) => [n, nothing(n)]));
  const pulls = await deps.db
    .select({
      number: pullRequests.number,
      author: pullRequests.author,
      mergeCommit: pullRequests.mergeCommit,
    })
    .from(pullRequests)
    .where(and(eq(pullRequests.repoId, row.id), inArray(pullRequests.number, [...numbers])));
  const merged = numbers.map((n) => pulls.find((p) => p.number === n)?.mergeCommit ?? "");
  const own = scoped(deps.db, [row.id], [si]);
  const mentions =
    numbers.length === 1
      ? sql`subject like ${`%#${numbers[0]}%`}`
      : sql`subject ~ ${`#(${numbers.join("|")})`}`;
  const found = rowsOf<{ number: number; sha: string; at: number | string; subject: string }>(
    await own.execute(sql`
      select number, sha, at, subject from (
        select n.number, c.sha, c.at, c.subject,
          row_number() over (partition by n.number order by c.at desc) as place
        from (
          select encode(sha, 'hex') as sha, at, subject from ${indexCommits}
          where si = ${si} and (${mentions} or sha in (select decode(m, 'hex') from unnest(${sql.param(merged)}::text[]) m))
            and ((${indexCommits.flags} & ${MAINLINE}) = ${MAINLINE} or not exists (select 1 from ${indexCommits} m where m.si = ${si} and (m.flags & ${MAINLINE}) <> 0))
        ) c
        join unnest(${sql.param([...numbers])}::int[], ${sql.param(merged)}::text[]) n(number, merged)
          on strpos(c.subject, '#' || n.number) > 0 or c.sha = n.merged
      ) x
      where place <= ${NAMED_MOST}
      order by at desc`),
  );
  const insightOf = async (number: number): Promise<[number, PullInsight]> => {
    const pull = pulls.find((p) => p.number === number);
    const pulled = await readGitJson<GitPull>(deps.storage, gitPullKey(git.prefix, number)).catch(
      () => null,
    );
    const named = found
      .filter((c) => Number(c.number) === number)
      .filter((c) => pullOf(c.subject) === number || c.sha === pull?.mergeCommit)
      .map((c) => ({ sha: c.sha, at: Number(c.at), subject: c.subject }));
    const changed = pulled ? pulled.files.map((f) => f.path) : [];
    const made = await withPack(
      deps.db,
      si,
      (pack) => deps.engine.insight(pack, number, changed, pull?.author ?? null, named),
      row.reportAt,
    );
    return [number, made?.value ?? nothing(number)];
  };
  const out = new Map<number, PullInsight>();
  for (let i = 0; i < numbers.length; i += AT_ONCE)
    for (const [number, insight] of await Promise.all(numbers.slice(i, i + AT_ONCE).map(insightOf)))
      out.set(number, insight);
  return out;
}

/** Sets a pull request against the Stored Index, through the engine service: who holds its files, the files that usually change with them, and the commits that name it. */
export async function pullInsight(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
  number: number,
): Promise<PullInsight> {
  if (!Number.isInteger(number) || number < 1)
    throw new SiteError(400, "That is not a pull request's number.");
  return (await pullInsights(deps, viewer, owner, name, [number])).get(number) ?? nothing(number);
}
