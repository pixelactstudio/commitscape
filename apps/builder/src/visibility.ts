import {
  copiesChecked,
  copiesToCheck,
  noteClosed,
  noteSeenClosed,
  now,
  type CopiedRepository,
  type Db,
} from "@commitscape/server";
import type { GitHubApi } from "./github";

export const CHECK_EVERY = 6 * 3600;
export const CHECKED_AT_ONCE = 500;
const ASKED = 100;

type Seen = { databaseId: number | null; isPrivate: boolean } | null;

type Answer = {
  data?: Record<string, Seen> | null;
  errors?: { type?: string; path?: (string | number)[] }[];
};

/** Asks GitHub's GraphQL API, a hundred repositories to a request, which everyone can still read, closes the Copies of those that are private, gone, or whose name is another repository's now, and marks the rows of the first two private. One GitHub gives no plain answer for stays as it was and is not counted as checked. */
export async function checkVisibility(
  db: Db,
  gh: GitHubApi,
  repos: CopiedRepository[],
): Promise<{ checked: number; closed: number }> {
  const open: string[] = [];
  const closed: { name: string; gone: { name?: string; githubId: number | null } }[] = [];
  for (let i = 0; i < repos.length; i += ASKED) {
    const chunk = repos.slice(i, i + ASKED);
    const declared = chunk.map((_, j) => `$o${j}: String!, $n${j}: String!`).join(", ");
    const fields = chunk
      .map((_, j) => `r${j}: repository(owner: $o${j}, name: $n${j}) { databaseId isPrivate }`)
      .join(" ");
    const variables = Object.fromEntries(
      chunk.flatMap((r, j) => {
        const [owner = "", name = ""] = r.name.split("/");
        return [
          [`o${j}`, owner],
          [`n${j}`, name],
        ];
      }),
    );
    const answer = await (gh.fetcher ?? fetch)(`${gh.api.replace(/\/$/, "")}/graphql`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${gh.token}`,
        "content-type": "application/json",
        "user-agent": "commitscape",
      },
      body: JSON.stringify({ query: `query(${declared}) { ${fields} }`, variables }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!answer.ok) throw new Error(`GitHub answered ${answer.status}`);
    const { data, errors } = (await answer.json()) as Answer;
    const missing = new Set(
      (errors ?? []).filter((e) => e.type === "NOT_FOUND").map((e) => String(e.path?.[0])),
    );
    chunk.forEach((r, j) => {
      const seen = data?.[`r${j}`];
      if (!seen) {
        if (missing.has(`r${j}`)) closed.push({ name: r.name, gone: r });
        return;
      }
      const another =
        r.githubId !== null && seen.databaseId !== null && seen.databaseId !== r.githubId;
      if (another) closed.push({ name: r.name, gone: { githubId: r.githubId } });
      else if (seen.isPrivate) closed.push({ name: r.name, gone: r });
      else open.push(r.name);
    });
  }
  await noteSeenClosed(
    db,
    closed.flatMap(({ gone }) => (gone.name ? [{ ...gone, name: gone.name }] : [])),
  );
  await noteClosed(
    db,
    closed.map((c) => c.gone),
  );
  await copiesChecked(db, [...open, ...closed.map((c) => c.name)]);
  return { checked: open.length + closed.length, closed: closed.length };
}

/** Checks the repositories in Copies that were checked longest ago, those due only. */
export async function checkCopies(
  db: Db,
  gh: GitHubApi,
  at = now(),
): Promise<{ checked: number; closed: number }> {
  if (!gh.token) return { checked: 0, closed: 0 };
  return checkVisibility(db, gh, await copiesToCheck(db, at - CHECK_EVERY, CHECKED_AT_ONCE));
}
