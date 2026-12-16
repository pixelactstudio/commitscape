export type GitHubApi = { api: string; token: string | null; fetcher?: typeof fetch };

export class GitHubError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** One GraphQL request to GitHub; throws on an HTTP failure (GitHub answers 502 when a query takes it too long) or, as a 422, when GitHub answers only errors. */
export async function graphql<T>(
  gh: GitHubApi,
  query: string,
  variables: Record<string, unknown> = {},
): Promise<T> {
  if (!gh.token) throw new GitHubError(401, "GitHub's GraphQL API needs a token");
  const answer = await (gh.fetcher ?? fetch)(`${gh.api.replace(/\/$/, "")}/graphql`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${gh.token}`,
      "content-type": "application/json",
      "user-agent": "commitscape",
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!answer.ok) throw new GitHubError(answer.status, `GitHub answered ${answer.status}`);
  const body = (await answer.json()) as { data?: T; errors?: { message: string }[] };
  if (!body.data) throw new GitHubError(422, body.errors?.[0]?.message ?? "GitHub sent no data");
  return body.data;
}

/** One GET of GitHub's REST API with what is left of the token's hourly allowance; throws on an HTTP failure. */
export async function rest<T>(
  gh: GitHubApi,
  path: string,
): Promise<{ body: T; remaining: number | null }> {
  if (!gh.token) throw new GitHubError(401, "GitHub's API needs a token here");
  const answer = await (gh.fetcher ?? fetch)(`${gh.api.replace(/\/$/, "")}${path}`, {
    headers: {
      authorization: `Bearer ${gh.token}`,
      accept: "application/vnd.github+json",
      "user-agent": "commitscape",
    },
  });
  if (!answer.ok) throw new GitHubError(answer.status, `GitHub answered ${answer.status}`);
  const left = answer.headers.get("x-ratelimit-remaining");
  return { body: (await answer.json()) as T, remaining: left === null ? null : Number(left) };
}
