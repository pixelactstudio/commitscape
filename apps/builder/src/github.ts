export type GitHubApi = { api: string; token: string | null; fetcher?: typeof fetch };

const ASK_TIMEOUT_MS = 90_000;
const LIMITED = new Set([403, 429]);
const MOST_WAIT_SECONDS = 3600;

export class GitHubError extends Error {
  readonly status: number;
  readonly wait: number | null;
  constructor(status: number, message: string, wait: number | null = null) {
    super(message);
    this.status = status;
    this.wait = wait;
  }
}

/** Whether GitHub refused for now because of a limit (its secondary one has no header to say how long). */
export const limited = (e: unknown): e is GitHubError =>
  e instanceof GitHubError && LIMITED.has(e.status);

/** Whether a failure is one that passes by itself: GitHub timing out, failing, or a connection or an answer that broke half way. */
export const passing = (e: unknown): boolean =>
  e instanceof GitHubError && (e.status === 408 || e.status >= 500);

/** The seconds GitHub says to wait: its `retry-after`, else until its `x-ratelimit-reset` when nothing is left; null when it does not say. */
export function waitOf(headers: Headers, at: number = Date.now()): number | null {
  const after = Number(headers.get("retry-after"));
  if (headers.has("retry-after") && Number.isFinite(after) && after >= 0)
    return Math.min(MOST_WAIT_SECONDS, Math.ceil(after));
  const reset = Number(headers.get("x-ratelimit-reset"));
  if (headers.get("x-ratelimit-remaining") === "0" && Number.isFinite(reset) && reset > 0)
    return Math.min(MOST_WAIT_SECONDS, Math.max(1, Math.ceil(reset - at / 1000)));
  return null;
}

async function send(gh: GitHubApi, url: string, init: RequestInit): Promise<Response> {
  try {
    return await (gh.fetcher ?? fetch)(url, { ...init, signal: AbortSignal.timeout(ASK_TIMEOUT_MS) });
  } catch (e) {
    throw new GitHubError(503, `GitHub could not be reached: ${(e as Error).message}`);
  }
}

async function bodyOf<T>(answer: Response): Promise<T> {
  try {
    return (await answer.json()) as T;
  } catch {
    throw new GitHubError(502, "GitHub's answer broke half way");
  }
}

/** One GraphQL request to GitHub; throws a GitHubError on a failure: the HTTP status (GitHub answers 502 when a query takes it too long), 503 when the connection failed, 502 when the answer broke, 429 when its rate limit is spent, with the seconds it says to wait, and 422 when it answers only errors. */
export async function graphql<T>(
  gh: GitHubApi,
  query: string,
  variables: Record<string, unknown> = {},
): Promise<T> {
  if (!gh.token) throw new GitHubError(401, "GitHub's GraphQL API needs a token");
  const answer = await send(gh, `${gh.api.replace(/\/$/, "")}/graphql`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${gh.token}`,
      "content-type": "application/json",
      "user-agent": "commitscape",
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!answer.ok)
    throw new GitHubError(answer.status, `GitHub answered ${answer.status}`, waitOf(answer.headers));
  const body = await bodyOf<{ data?: T; errors?: { type?: string; message: string }[] }>(answer);
  if (body.errors?.some((e) => e.type === "RATE_LIMITED"))
    throw new GitHubError(429, "GitHub's rate limit is spent", waitOf(answer.headers));
  if (!body.data) throw new GitHubError(422, body.errors?.[0]?.message ?? "GitHub sent no data");
  return body.data;
}

/** One GET of GitHub's REST API with what is left of the token's hourly allowance; throws a GitHubError on a failure, as `graphql` does. */
export async function rest<T>(
  gh: GitHubApi,
  path: string,
): Promise<{ body: T; remaining: number | null }> {
  if (!gh.token) throw new GitHubError(401, "GitHub's API needs a token here");
  const answer = await send(gh, `${gh.api.replace(/\/$/, "")}${path}`, {
    headers: {
      authorization: `Bearer ${gh.token}`,
      accept: "application/vnd.github+json",
      "user-agent": "commitscape",
    },
  });
  if (!answer.ok)
    throw new GitHubError(answer.status, `GitHub answered ${answer.status}`, waitOf(answer.headers));
  const left = answer.headers.get("x-ratelimit-remaining");
  return { body: await bodyOf<T>(answer), remaining: left === null ? null : Number(left) };
}
