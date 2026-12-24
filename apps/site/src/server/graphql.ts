import "@tanstack/react-start/server-only";
import { githubGraphql, githubLeft, type Db } from "@commitscape/server";
import { GITHUB_TTL } from "./github";
import { TOKEN_LOST } from "#/lib/token-lost";
import { SiteError } from "./http";

export type GraphQL = {
  api: string;
  token: string | null;
  fetcher?: typeof fetch;
  count?: { requests: number };
  cache?: { db: Db; scope: string };
  later?: boolean;
  patient?: boolean;
};

const LIMITED = "GitHub's rate limit is reached for now. Try again in a few minutes.";
const SLOWED = "GitHub asked commitscape to slow down. Try again in a minute.";
const LATE = "GitHub did not answer in time. Try again in a few minutes.";
const TRIES = 2;
const WAIT = 500;
const SLOWED_FOR = 60_000;
const SLOWED_TRIES = 4;
const AT_ONCE = 16;
const TOO_MUCH = /something went wrong|timed? ?out|timeout|resource limits/i;

class Unanswered extends SiteError {}
class Slowed extends SiteError {}

/** Whether GitHub failed to answer a request, by its time limit, a 5xx or a broken connection: the same question may do later, or a smaller one at once. */
export const unanswered = (e: unknown): boolean =>
  e instanceof Unanswered || (e instanceof Error && !(e instanceof SiteError));

type Lane = { running: number; waiting: (() => void)[]; later: (() => void)[] };
const lanes = new Map<string, Lane>();
const slowed = new Map<string, number>();

const pause = (ms: number) => new Promise<void>((go) => setTimeout(go, ms));

const quietFor = (gh: GraphQL, token: string) =>
  gh.patient ? (slowed.get(token) ?? 0) - Date.now() : 0;

function slowDown(token: string): void {
  if (slowed.size > 500) slowed.clear();
  slowed.set(token, Date.now() + SLOWED_FOR);
}

async function inLane<T>(token: string, later: boolean, run: () => Promise<T>): Promise<T> {
  const lane = lanes.get(token) ?? { running: 0, waiting: [], later: [] };
  lanes.set(token, lane);
  if (lane.running >= AT_ONCE)
    await new Promise<void>((go) => (later ? lane.later : lane.waiting).push(go));
  else lane.running++;
  try {
    return await run();
  } finally {
    const next = lane.waiting.shift() ?? lane.later.shift();
    if (next) next();
    else if (--lane.running === 0) lanes.delete(token);
  }
}

/** One question to GitHub's GraphQL API, counted when it reaches GitHub, at most sixteen at once for a token, those for `later` behind the others, and asked once more when GitHub does not answer it. When GitHub asks to slow down, a `patient` one, which nobody waits for, goes on a minute later, and any other is refused. Only public data under the Site's token may set `gh.cache`; a `ttl` of zero never touches it. A missing token or GitHub's refusal is a SiteError. */
export async function graphql<T>(
  gh: GraphQL,
  query: string,
  variables: Record<string, unknown> = {},
  ttl = GITHUB_TTL.graphql,
): Promise<T> {
  const { token } = gh;
  if (!token)
    throw new SiteError(
      503,
      "The Site has no GitHub token to read GitHub with. Sign in with GitHub to use your own.",
    );
  for (let tried = 1, held = 1; ; ) {
    const quiet = quietFor(gh, token);
    if (quiet > 0) await pause(quiet);
    try {
      const answer = await inLane(token, gh.later === true, async () =>
        quietFor(gh, token) > 0 ? null : ask<T>(gh, token, query, variables, ttl),
      );
      if (answer !== null) return answer;
    } catch (e) {
      if (e instanceof Slowed) {
        slowDown(token);
        if (!gh.patient || held++ >= SLOWED_TRIES) throw e;
        continue;
      }
      if (tried++ >= TRIES || !unanswered(e)) throw e;
      await pause(WAIT);
    }
  }
}

async function ask<T>(
  gh: GraphQL,
  token: string,
  query: string,
  variables: Record<string, unknown>,
  ttl: number,
): Promise<T> {
  const kept = gh.cache && ttl > 0 ? gh.cache : undefined;
  const answer = await githubGraphql<T>(kept?.db ?? null, {
    api: gh.api,
    query,
    variables,
    token,
    scope: kept?.scope,
    ttl,
    fetcher: gh.fetcher,
  }).catch((e: unknown) => {
    if (gh.count) gh.count.requests++;
    if (e instanceof Error && e.name === "TimeoutError") throw new Unanswered(504, LATE);
    throw e;
  });
  if (gh.count && !answer.cached) gh.count.requests++;
  if (answer.status === 401) throw new SiteError(401, TOKEN_LOST, { reason: "token_lost" });
  const body = answer.body;
  if (
    answer.status === 403 ||
    answer.status === 429 ||
    body?.errors?.some((e) => e.type === "RATE_LIMITED")
  )
    throw (githubLeft(token, "graphql") ?? 0) > 0
      ? new Slowed(503, SLOWED)
      : new SiteError(503, LIMITED);
  if (answer.status >= 500) throw new Unanswered(502, `GitHub answered ${answer.status}.`);
  if (answer.status !== 200) throw new SiteError(502, `GitHub answered ${answer.status}.`);
  if (!body?.data) {
    const said = body?.errors?.[0]?.message;
    if (!said || TOO_MUCH.test(said))
      throw new Unanswered(502, said ?? "GitHub sent nothing back.");
    throw new SiteError(502, said);
  }
  return body.data;
}
