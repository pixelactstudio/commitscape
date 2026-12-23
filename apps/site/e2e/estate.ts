const DAY = 86_400_000;

type Fake = {
  name: string;
  private?: boolean;
  archived?: boolean;
  authors?: string[];
  months?: number[];
  daysAgo: number;
};

const ACME: Fake[] = [
  {
    name: "ownership",
    authors: ["Alice", "Alice", "Alice", "Alice", "Bob", "Bob", "Bob"],
    months: [0, 0, 0, 0, 0, 0, 0, 0, 2, 3, 4, 5],
    daysAgo: 1,
  },
  {
    name: "rockets",
    authors: ["Alice", "Alice", "Alice"],
    months: [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1],
    daysAgo: 3,
  },
  { name: "fuel", authors: [], months: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], daysAgo: 400 },
  {
    name: "engines",
    authors: ["Bob"],
    months: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
    daysAgo: 20,
  },
  { name: "boosters", authors: [], months: new Array<number>(12).fill(0), daysAgo: 900 },
  { name: "attic", archived: true, authors: [], months: new Array<number>(12).fill(0), daysAgo: 2000 },
  {
    name: "vault",
    private: true,
    authors: ["Alice", "Alice", "Alice"],
    months: [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1],
    daysAgo: 5,
  },
];

const actor = (name: string) => ({ author: { name, user: { login: name.toLowerCase() } } });

const visible = (as: string | null) => ACME.filter((r) => !r.private || as === "dana");

/** What GitHub's GraphQL API answers to the Site's reading of an account: the list of its repositories and then each one's size, languages, open pull requests and its commits by month and in the last 90 days. */
export function estateAnswer(
  query: string,
  variables: Record<string, unknown>,
  as: string | null,
): unknown {
  const rateLimit = {
    cost: 1,
    remaining: 4_900,
    limit: 5_000,
    resetAt: new Date(Date.now() + 3_000_000).toISOString(),
  };
  if (query.includes("query EstateList")) {
    const owner = String(variables.login ?? "").toLowerCase();
    return {
      data: {
        repositoryOwner:
          owner === "acme"
            ? {
                __typename: "Organization",
                repositories: {
                  totalCount: visible(as).length,
                  pageInfo: { hasNextPage: false, endCursor: null },
                  nodes: visible(as).map((r, i) => ({
                    id: `R_${r.name}`,
                    databaseId: 9_000 + i,
                    nameWithOwner: `acme/${r.name}`,
                    isPrivate: r.private ?? false,
                    isArchived: r.archived ?? false,
                    pushedAt: new Date(Date.now() - r.daysAgo * DAY).toISOString(),
                  })),
                },
              }
            : null,
        viewer: { login: as ?? "nobody" },
        rateLimit,
      },
    };
  }
  const ids = (variables.ids as string[] | undefined) ?? [];
  return {
    data: {
      nodes: ids.map((id) => {
        const r = ACME.find((x) => `R_${x.name}` === id);
        if (!r) return null;
        const authors = r.authors ?? [];
        return {
          id,
          databaseId: 9_000 + ACME.indexOf(r),
          nameWithOwner: `acme/${r.name}`,
          isPrivate: r.private ?? false,
          isArchived: r.archived ?? false,
          isEmpty: false,
          description: `The ${r.name} of Acme`,
          pushedAt: new Date(Date.now() - r.daysAgo * DAY).toISOString(),
          diskUsage: 400 + 300 * ACME.indexOf(r),
          stargazerCount: 7,
          primaryLanguage: { name: "Shell" },
          licenseInfo: { spdxId: "MIT" },
          languages: {
            edges: [
              { size: 8_000, node: { name: "Shell" } },
              { size: 2_000, node: { name: "Rust" } },
            ],
          },
          pullRequests: { totalCount: 2 },
          issues: { totalCount: 1 },
          defaultBranchRef: {
            target: {
              last: {
                nodes: [
                  {
                    committedDate: new Date(Date.now() - r.daysAgo * DAY).toISOString(),
                    ...actor("Alice"),
                  },
                ],
              },
              recent: { totalCount: authors.length, nodes: authors.map(actor) },
              ...Object.fromEntries(
                (r.months ?? []).map((n, i) => [`m${i}`, { totalCount: n }]),
              ),
            },
          },
        };
      }),
      rateLimit,
    },
  };
}
