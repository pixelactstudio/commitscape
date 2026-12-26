export type Hub = {
  name: string;
  id?: number;
  private?: boolean;
  archived?: boolean;
  pushed?: string;
  commits?: string[];
  months?: number[];
};

export const hub = (name: string, rest: Omit<Hub, "name"> = {}): Hub => ({ name, ...rest });

const author = (name: string) => ({ author: { name, user: { login: name.toLowerCase() } } });

/** A GitHub that answers nothing until it is let go. */
export function heldBack(fetcher: typeof fetch): { fetcher: typeof fetch; go: () => void } {
  let go = () => undefined as void;
  const until = new Promise<void>((done) => (go = done));
  return {
    fetcher: ((input, init) => until.then(() => fetcher(input, init))) as typeof fetch,
    go,
  };
}

export function graphqlOf(repos: Hub[]) {
  return (async (_input: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { query: string; variables: any };
    const rateLimit = { cost: 1, remaining: 4_900, limit: 5_000, resetAt: "2099-01-01T00:00:00Z" };
    if (body.query.includes("query EstateList"))
      return Response.json({
        data: {
          repositoryOwner: {
            __typename: "Organization",
            repositories: {
              totalCount: repos.length,
              pageInfo: { hasNextPage: false, endCursor: null },
              nodes: repos.map((r) => ({
                id: `R_${r.name}`,
                databaseId: r.id ?? r.name.length,
                nameWithOwner: `acme/${r.name}`,
                isPrivate: r.private ?? false,
                isArchived: r.archived ?? false,
                pushedAt: r.pushed ?? new Date().toISOString(),
              })),
            },
          },
          viewer: { login: "ada" },
          rateLimit,
        },
      });
    const ids = body.variables.ids as string[];
    return Response.json({
      data: {
        nodes: ids.map((id) => {
          const r = repos.find((x) => `R_${x.name}` === id)!;
          const commits = r.commits ?? [];
          return {
            id,
            databaseId: r.id ?? r.name.length,
            nameWithOwner: `acme/${r.name}`,
            isPrivate: r.private ?? false,
            isArchived: r.archived ?? false,
            isEmpty: false,
            description: `The ${r.name}`,
            pushedAt: r.pushed ?? new Date().toISOString(),
            diskUsage: 1_200,
            stargazerCount: 4,
            primaryLanguage: { name: "Rust" },
            licenseInfo: null,
            languages: { edges: [{ size: 900, node: { name: "Rust" } }] },
            pullRequests: { totalCount: 2 },
            issues: { totalCount: 1 },
            defaultBranchRef: {
              target: {
                last: { nodes: [{ committedDate: "2026-12-19T00:00:00Z", ...author("Ada") }] },
                ...(/recent: history/.test(body.query)
                  ? { recent: { totalCount: commits.length, nodes: commits.map(author) } }
                  : {}),
                ...(/m0: history/.test(body.query)
                  ? Object.fromEntries(
                      (r.months ?? new Array<number>(12).fill(0)).map((n, i) => [
                        `m${i}`,
                        { totalCount: n },
                      ]),
                    )
                  : {}),
              },
            },
          };
        }),
        rateLimit,
      },
    });
  }) as typeof fetch;
}
