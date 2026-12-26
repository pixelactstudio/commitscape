import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

const fixtures = resolve(import.meta.dirname, "../../../fixtures");

export function authorOf(name: string, oid: string): string | null {
  try {
    const email = execFileSync(
      "git",
      ["-C", resolve(fixtures, name), "log", "-1", "--format=%ae", oid],
      { encoding: "utf8" },
    )
      .trim()
      .toLowerCase();
    if (email.startsWith("alice@")) return "alice";
    if (email.startsWith("bob@")) return "bob";
    if (email.includes("carol@")) return "carol";
    return null;
  } catch {
    return null;
  }
}

const repo = (nameWithOwner: string, isPrivate = false, language = "Rust") => ({
  nameWithOwner,
  isPrivate,
  stargazerCount: 42,
  primaryLanguage: { name: language, color: "#dea584" },
});
const who = (login: string) => ({
  __typename: "User",
  login,
  avatarUrl: `http://127.0.0.1/${login}.png`,
});

const alice = {
  __typename: "User",
  login: "alice",
  databaseId: 1001,
  name: "Alice Example",
  avatarUrl: "http://127.0.0.1/alice.png",
  bio: "Writes the fixtures",
  company: "Acme",
  location: "Leeds",
  websiteUrl: null,
  twitterUsername: null,
  createdAt: "2019-05-01T00:00:00Z",
  followers: { totalCount: 12 },
  contributionsCollection: { contributionYears: [2026, 2025] },
  merged: { totalCount: 3 },
  open: { totalCount: 1 },
  closed: { totalCount: 0 },
};

const bob = {
  ...alice,
  login: "bob",
  databaseId: 1002,
  name: "Bob Example",
  avatarUrl: "http://127.0.0.1/bob.png",
  bio: null,
  contributionsCollection: { contributionYears: [2026] },
  merged: { totalCount: 5 },
  open: { totalCount: 0 },
  closed: { totalCount: 1 },
};

const quiet = (login: string, databaseId: number, name: string) => ({
  ...bob,
  login,
  databaseId,
  name,
  avatarUrl: `http://127.0.0.1/${login}.png`,
  merged: { totalCount: 0 },
  open: { totalCount: 0 },
  closed: { totalCount: 0 },
});

const QUIET: Record<string, ReturnType<typeof quiet>> = {
  dana: quiet("dana", 1003, "Dana Example"),
  erin: quiet("erin", 1004, "Erin Example"),
};

const calendar = (year: number, every: number) => {
  const days = [];
  for (let d = Date.UTC(year, 0, 1); d <= Date.UTC(year, 11, 31); d += 86_400_000) {
    const date = new Date(d).toISOString().slice(0, 10);
    days.push({ date, contributionCount: new Date(d).getUTCDate() % every === 0 ? 3 : 0 });
  }
  return { weeks: [{ contributionDays: days }] };
};

const years: Record<string, unknown> = {
  y2026: {
    totalCommitContributions: 21,
    totalPullRequestContributions: 4,
    totalPullRequestReviewContributions: 5,
    totalIssueContributions: 2,
    restrictedContributionsCount: 7,
    contributionCalendar: calendar(2026, 3),
    commitContributionsByRepository: [
      {
        repository: repo("acme/ownership", false, "Shell"),
        contributions: { totalCount: 15 },
        latest: { nodes: [{ occurredAt: "2026-09-30T10:00:00Z" }] },
        earliest: { nodes: [{ occurredAt: "2026-01-05T10:00:00Z" }] },
      },
      {
        repository: repo("acme/private-thing", true),
        contributions: { totalCount: 6 },
        latest: { nodes: [] },
        earliest: { nodes: [] },
      },
    ],
    pullRequestReviewContributionsByRepository: [
      {
        repository: repo("acme/ownership", false, "Shell"),
        contributions: {
          totalCount: 5,
          nodes: [
            { pullRequest: { author: who("bob") } },
            { pullRequest: { author: who("carol") } },
          ],
        },
      },
    ],
    pullRequestContributionsByRepository: [
      { repository: repo("acme/ownership", false, "Shell"), contributions: { totalCount: 4 } },
    ],
  },
  y2025: {
    totalCommitContributions: 9,
    totalPullRequestContributions: 0,
    totalPullRequestReviewContributions: 0,
    totalIssueContributions: 0,
    restrictedContributionsCount: 0,
    contributionCalendar: calendar(2025, 9),
    commitContributionsByRepository: [
      {
        repository: repo("alice/dots", false, "Shell"),
        contributions: { totalCount: 9 },
        latest: { nodes: [{ occurredAt: "2025-12-20T10:00:00Z" }] },
        earliest: { nodes: [{ occurredAt: "2025-02-01T10:00:00Z" }] },
      },
    ],
    pullRequestReviewContributionsByRepository: [],
    pullRequestContributionsByRepository: [],
  },
};

const pr = (
  number: number,
  state: string,
  nameWithOwner: string,
  createdAt: string,
  mergedAt: string | null,
  additions: number,
  deletions: number,
  isPrivate = false,
) => ({
  number,
  title: `Change ${number}`,
  url: `https://github.com/${nameWithOwner}/pull/${number}`,
  state,
  createdAt,
  mergedAt,
  additions,
  deletions,
  repository: repo(nameWithOwner, isPrivate, "Shell"),
});

const prs = [
  pr(4, "OPEN", "acme/ownership", "2026-09-20T00:00:00Z", null, 10, 1),
  pr(3, "MERGED", "acme/ownership", "2026-08-01T00:00:00Z", "2026-08-01T03:00:00Z", 120, 20),
  pr(
    2,
    "MERGED",
    "acme/private-thing",
    "2026-06-01T00:00:00Z",
    "2026-06-02T00:00:00Z",
    60,
    6,
    true,
  ),
  pr(1, "MERGED", "acme/ownership", "2026-03-01T00:00:00Z", "2026-03-01T01:00:00Z", 30, 3),
];

function needsFor(requested: string) {
  if (!requested.includes("review-requested:alice"))
    return { requested: { nodes: [] }, mine: { nodes: [] } };
  const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
  return {
    requested: {
      nodes: [
        {
          number: 6,
          title: "Count the rockets on launch",
          url: "https://github.com/acme/ownership/pull/6",
          createdAt: ago(5),
          updatedAt: ago(2),
          isDraft: false,
          repository: { nameWithOwner: "acme/ownership" },
          author: { login: "bob" },
        },
      ],
    },
    mine: {
      nodes: [
        {
          number: 4,
          title: "Change 4",
          url: "https://github.com/acme/ownership/pull/4",
          updatedAt: ago(20),
          isDraft: false,
          reviewDecision: "CHANGES_REQUESTED",
          repository: { nameWithOwner: "acme/ownership" },
          latestReviews: {
            nodes: [{ state: "CHANGES_REQUESTED", submittedAt: ago(20), author: { login: "bob" } }],
          },
        },
      ],
    },
  };
}

type Recent = [kind: string, repo: string, ago: number, count: number];

const FORTNIGHTLY = Array.from({ length: 20 }, (_, i): Recent => [
  "commit",
  "acme/ownership",
  60 + i * 14,
  3,
]);

const RECENT: Record<string, Recent[]> = {
  alice: [
    ["commit", "acme/ownership", 10, 4],
    ["commit", "acme/private-thing", 5, 3],
    ["commit", "alice/dots", 40, 2],
    ["pull", "acme/ownership", 20, 1],
    ["review", "acme/ownership", 8, 1],
    ...FORTNIGHTLY,
  ],
  bob: [["commit", "acme/ownership", 12, 5], ...FORTNIGHTLY],
};

function daysFor(login: string, query: string, variables: Record<string, unknown>) {
  if (query.includes("totalCommitContributions"))
    return {
      totalCommitContributions: 4,
      totalPullRequestContributions: 1,
      totalPullRequestReviewContributions: 2,
    };
  const from = Date.parse(String(variables.from));
  const to = Date.parse(String(variables.to));
  const listed = (kind: string) =>
    (RECENT[login] ?? []).flatMap(([k, name, ago, count]) => {
      const at = Date.now() - ago * 86_400_000;
      if (k !== kind || at < from || at > to) return [];
      return [
        {
          repository: { nameWithOwner: name, isPrivate: name === "acme/private-thing" },
          contributions: {
            pageInfo: { hasNextPage: false },
            nodes: [{ occurredAt: new Date(at).toISOString(), commitCount: count }],
          },
        },
      ];
    });
  return {
    commitContributionsByRepository: listed("commit"),
    pullRequestContributionsByRepository: listed("pull"),
    pullRequestReviewContributionsByRepository: listed("review"),
  };
}

function ownershipPulls() {
  const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
  const who = (login: string) => ({ __typename: "User", login });
  const node = (number: number, author: string, reviewers: string[], ago: number) => ({
    number,
    title: `Change ${number}`,
    state: "MERGED",
    createdAt: day(ago + 1),
    mergedAt: day(ago),
    updatedAt: day(ago),
    additions: 10,
    deletions: 2,
    author: who(author),
    reviews: { nodes: reviewers.map((r) => ({ author: who(r), submittedAt: day(ago) })) },
    closingIssuesReferences: {
      nodes:
        number === 4
          ? [
              {
                number: 2,
                title: "The fins rattle",
                state: "CLOSED",
                repository: { nameWithOwner: "acme/ownership" },
              },
            ]
          : [],
    },
    headRefOid: String(number).repeat(40).slice(0, 40),
    statusCheckRollup: { state: number === 3 ? "FAILURE" : "SUCCESS" },
    start: { nodes: [{ commit: { authoredDate: day(ago + 2) } }] },
  });
  return [
    node(4, "bob", ["alice"], 0),
    node(3, "bob", ["carol"], 0),
    node(2, "alice", ["bob"], 0),
    node(1, "carol", [], 0),
  ];
}

/** GitHub's GraphQL API as the Site's Profiles ask it, answered by hand. */
export function graphqlAnswer(query: string, variables: Record<string, unknown>): unknown {
  const login = String(variables.login ?? "").toLowerCase();
  if (query.includes("requested: search(")) return { data: needsFor(String(variables.r ?? "")) };
  if (query.includes("days: contributionsCollection("))
    return { data: { user: { days: daysFor(login, query, variables) } } };
  if (query.includes("w: contributionsCollection(")) {
    const from = String(variables.from ?? "").slice(0, 10);
    const to = String(variables.to ?? "").slice(0, 10);
    const merged =
      login === "alice"
        ? prs.filter(
            (p) => p.mergedAt && p.mergedAt.slice(0, 10) >= from && p.mergedAt.slice(0, 10) <= to,
          ).length
        : 0;
    const share =
      login === "alice" ? Math.min(1, (Date.parse(to) - Date.parse(from)) / (365 * 86_400_000)) : 0;
    const w = {
      totalCommitContributions: Math.round(21 * share),
      totalPullRequestReviewContributions: Math.round(5 * share),
      totalIssueContributions: Math.round(2 * share),
      restrictedContributionsCount: Math.round(7 * share),
    };
    return {
      data: {
        user: login === "alice" || login === "bob" || QUIET[login] ? { w } : null,
        merged: { issueCount: merged },
        opened: { issueCount: merged },
      },
    };
  }
  if (query.includes("{ company location }")) {
    const places: Record<string, { company: string; location: string }> = {
      alice: { company: "Acme", location: "Leeds" },
      bob: { company: "@acme", location: "Leeds" },
    };
    return {
      data: Object.fromEntries(
        Object.entries(variables).map(([k, v]) => [
          `u${k.slice(1)}`,
          places[String(v).toLowerCase()] ?? null,
        ]),
      ),
    };
  }
  if (query.includes("u0: user(")) {
    const counts: Record<string, [number, number, number, number]> = {
      alice: [3, 5, 21, 40],
      bob: [5, 2, 40, 61],
      carol: [1, 9, 4, 12],
    };
    const data: Record<string, unknown> = {};
    for (const m of query.matchAll(/u(\d+): user\(login: "([^"]+)"\)/g)) {
      const c = counts[(m[2] ?? "").toLowerCase()];
      data[`u${m[1]}`] = c
        ? {
            login: m[2],
            name: `${m[2]} the tester`,
            contributionsCollection: {
              totalCommitContributions: c[2],
              totalPullRequestReviewContributions: c[1],
              contributionCalendar: { totalContributions: c[3] },
            },
          }
        : null;
      data[`p${m[1]}`] = { issueCount: c?.[0] ?? 0 };
    }
    return { data };
  }
  if (query.includes("issues(first: $first") && String(variables.name ?? "") === "ownership") {
    const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
    const issue = (
      number: number,
      title: string,
      author: string,
      ago: number,
      closed?: number,
    ) => ({
      number,
      title,
      state: closed === undefined ? "OPEN" : "CLOSED",
      stateReason: closed === undefined ? null : "COMPLETED",
      createdAt: day(ago),
      closedAt: closed === undefined ? null : day(closed),
      updatedAt: day(closed ?? ago),
      author: { __typename: "User", login: author },
      labels: { nodes: number === 1 ? [{ name: "bug", color: "d73a4a" }] : [] },
      comments: { totalCount: number },
    });
    return {
      data: {
        rateLimit: { remaining: 5000 },
        repository: {
          issues: {
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes: [
              issue(3, "Count the rockets", "carol", 2),
              issue(2, "The fins rattle", "alice", 9, 1),
              issue(1, "The launch is late", "bob", 20),
            ],
          },
        },
      },
    };
  }
  if (query.includes("fragment part on PullRequest")) {
    const name = String(variables.name ?? "");
    const dir = remoteDirOf(String(variables.owner ?? ""), name);
    const all = name === "ownership" ? ownershipPulls() : dir ? clonedPulls(dir) : [];
    const asked = new Set(
      [...query.matchAll(/pullRequest\(number: (\d+)\)/g)].map((m) => Number(m[1])),
    );
    const found = all.filter((n) => asked.has(Number(n.number)));
    return {
      data: { repository: Object.fromEntries(found.map((n) => [`p${String(n.number)}`, n])) },
    };
  }
  if (
    (query.includes("pullRequests(first: 50") || query.includes("pullRequests(first: $first")) &&
    String(variables.name ?? "") === "ownership"
  )
    return {
      data: {
        repository: {
          pullRequests: {
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes:
              Array.isArray(variables.states) && !variables.states.includes("MERGED")
                ? []
                : ownershipPulls(),
          },
        },
      },
    };
  if (query.includes("pullRequests(first: $first") && String(variables.name ?? "") === "fuel")
    return {
      data: {
        repository: {
          pullRequests: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] },
        },
      },
    };
  const clone = query.includes("pullRequests(first: $first")
    ? remoteDirOf(String(variables.owner ?? ""), String(variables.name ?? ""))
    : null;
  if (clone) {
    const from = Number(variables.after ?? 0);
    const to = from + Number(variables.first ?? 25);
    const states = Array.isArray(variables.states) ? (variables.states as string[]) : null;
    const all = clonedPulls(clone).filter((n) => !states || states.includes(String(n.state)));
    return {
      data: {
        repository: {
          pullRequests: {
            pageInfo: { hasNextPage: to < all.length, endCursor: String(to) },
            nodes: all.slice(from, to),
          },
        },
      },
    };
  }
  if (query.includes("repositoryOwner")) {
    if (login === "alice") return { data: { repositoryOwner: alice } };
    if (login === "bob") return { data: { repositoryOwner: bob } };
    if (QUIET[login]) return { data: { repositoryOwner: QUIET[login] } };
    if (login === "acme")
      return {
        data: {
          repositoryOwner: {
            __typename: "Organization",
            login: "acme",
            databaseId: 2002,
            name: "Acme",
            avatarUrl: "http://127.0.0.1/acme.png",
            description: "Rockets",
            createdAt: "2018-01-01T00:00:00Z",
          },
        },
      };
    return {
      data: { repositoryOwner: null },
      errors: [{ type: "NOT_FOUND", message: "Could not resolve to a User" }],
    };
  }
  if (query.includes("blame(path: $path)"))
    return {
      data: {
        repository: {
          object: blameOf(
            String(variables.owner ?? ""),
            String(variables.name ?? ""),
            String(variables.oid ?? ""),
            String(variables.path ?? ""),
          ),
        },
      },
    };
  if (query.includes("repository(owner: $owner, name: $name)")) {
    const name = String(variables.name ?? "");
    const fields: Record<string, unknown> = {};
    for (const m of query.matchAll(/(c\d+): object\(oid: "([0-9a-f]{40})"\)/g)) {
      const login = authorOf(name, m[2] ?? "");
      fields[m[1] ?? ""] = { author: { user: login ? { login } : null } };
    }
    if (query.includes("pullRequests { totalCount }")) fields.pullRequests = { totalCount: 4 };
    return { data: { repository: fields } };
  }
  if (query.includes("c0: search(")) {
    const held = (q: string) => {
      const [, from = "", to = ""] = /created:(\S+)\.\.(\S+)/.exec(q) ?? [];
      return prs.filter(
        (p) =>
          q.includes("author:alice") &&
          p.createdAt.slice(0, 10) >= from &&
          p.createdAt.slice(0, 10) <= to &&
          !(q.includes("is:public") && p.repository.isPrivate),
      ).length;
    };
    return {
      data: Object.fromEntries(
        Object.entries(variables).map(([k, q]) => [
          `c${k.slice(1)}`,
          { issueCount: held(String(q)) },
        ]),
      ),
    };
  }
  if (query.includes("closed: search(")) {
    const issueCount = (state: string) =>
      String(variables.merged ?? "").includes("author:alice")
        ? prs.filter((p) => p.state === state && !p.repository.isPrivate).length
        : { MERGED: 5, OPEN: 0, CLOSED: 1 }[state];
    return {
      data: {
        merged: { issueCount: issueCount("MERGED") },
        open: { issueCount: issueCount("OPEN") },
        closed: { issueCount: issueCount("CLOSED") },
      },
    };
  }
  if (query.includes("search(query")) {
    const q = String(variables.q ?? "");
    const [, from = "", to = ""] = /(?:created|merged):(\S+)\.\.(\S+)/.exec(q) ?? [];
    const merged = q.includes("is:merged");
    const at = (p: (typeof prs)[number]) =>
      (merged ? (p.mergedAt ?? "") : p.createdAt).slice(0, 10);
    const inside = q.includes("author:alice")
      ? prs.filter(
          (p) =>
            (!merged || p.mergedAt) &&
            (from === "" || (at(p) >= from && at(p) <= to)) &&
            !(q.includes("is:public") && p.repository.isPrivate),
        )
      : [];
    return {
      data: {
        search: {
          issueCount: inside.length,
          pageInfo: { hasNextPage: false, endCursor: null },
          nodes: inside,
        },
      },
    };
  }
  if (query.includes("pullRequests(first: 100")) {
    return {
      data: {
        user:
          login === "alice" || login === "bob"
            ? {
                pullRequests: {
                  nodes: [
                    {
                      repository: { isPrivate: false },
                      reviews: { nodes: [{ author: who("bob") }] },
                    },
                    {
                      repository: { isPrivate: false },
                      reviews: { nodes: [{ author: who("bob") }, { author: who("carol") }] },
                    },
                  ],
                },
              }
            : null,
      },
    };
  }
  if (query.includes("{ id contributionsCollection(")) return { data: { user: null } };
  if (query.includes("contributionsCollection(from")) {
    if (login === "bob")
      return {
        data: {
          user: {
            y2026: {
              ...(years.y2026 as object),
              totalCommitContributions: 40,
              totalPullRequestReviewContributions: 2,
              restrictedContributionsCount: 0,
              contributionCalendar: calendar(2026, 2),
            },
          },
        },
      };
    if (QUIET[login])
      return {
        data: {
          user: {
            y2026: {
              totalCommitContributions: 0,
              totalPullRequestContributions: 0,
              totalPullRequestReviewContributions: 0,
              totalIssueContributions: 0,
              restrictedContributionsCount: 0,
              contributionCalendar: calendar(2026, 32),
              commitContributionsByRepository: [],
              pullRequestReviewContributionsByRepository: [],
              pullRequestContributionsByRepository: [],
            },
          },
        },
      };
    if (login !== "alice") return { data: { user: null } };
    return {
      data: {
        user: Object.fromEntries(
          Object.entries(years).filter(([k]) => query.includes(`${k}: contributionsCollection`)),
        ),
      },
    };
  }
  return { data: null, errors: [{ message: "not in the fake" }] };
}

/** GitHub's commit search for alice, answered by hand. */
export function commitSearch(q: string): unknown {
  if (!q.includes("author:alice")) return { total_count: 0, items: [] };
  const items = [
    {
      sha: "1".repeat(40),
      html_url: "https://github.com/acme/ownership/commit/111",
      commit: { message: "Tidy the docs", author: { date: "2026-08-02T10:00:00Z" } },
      repository: { full_name: "acme/ownership", private: false },
    },
    {
      sha: "2".repeat(40),
      html_url: "https://github.com/acme/ownership/commit/222",
      commit: { message: "Change 3 (#3)", author: { date: "2026-08-01T03:00:00Z" } },
      repository: { full_name: "acme/ownership", private: false },
    },
    {
      sha: "3".repeat(40),
      html_url: "https://github.com/acme/private-thing/commit/333",
      commit: { message: "Quiet fix", author: { date: "2026-08-05T10:00:00Z" } },
      repository: { full_name: "acme/private-thing", private: true },
    },
  ];
  return { total_count: items.length, items };
}

function remoteDirOf(owner: string, name: string): string | null {
  const id = `${owner}/${name}`.toLowerCase();
  const pair = (process.env.E2E_REMOTES ?? "")
    .split(",")
    .find((p) => p.slice(0, p.indexOf("=")).toLowerCase() === id);
  return pair ? pair.slice(pair.indexOf("=") + 1) : null;
}

const gitDirOf = (owner: string, name: string) =>
  remoteDirOf(owner, name) ?? resolve(fixtures, name);

const cloned = new Map<string, Record<string, unknown>[]>();

/** A real clone's pull requests, read from the commits its first parent line names them in; the newest eight are left open. */
function clonedPulls(dir: string): Record<string, unknown>[] {
  const kept = cloned.get(dir) ?? readClone(dir);
  cloned.set(dir, kept);
  return kept;
}

function readClone(dir: string) {
  const log = execFileSync(
    "git",
    [
      "-C",
      dir,
      "log",
      "--first-parent",
      "--diff-merges=first-parent",
      "--numstat",
      "-n",
      "3000",
      "--format=%x01%H%x02%an%x02%aI%x02%cI%x02%s%x02%b%x02",
    ],
    { encoding: "utf8", maxBuffer: 256 << 20 },
  );
  const found = log.split("\x01").flatMap((entry) => {
    const [oid = "", name = "", made = "", merged = "", subject = "", body = "", stat = ""] =
      entry.split("\x02");
    const squashed = /^(.*?)\s*\(#(\d+)\)$/.exec(subject);
    const joined = /^Merge pull request #(\d+) from (\S+)/.exec(subject);
    const number = Number(squashed?.[2] ?? joined?.[1]);
    if (!number) return [];
    const files = stat
      .trim()
      .split("\n")
      .map((line) => line.split("\t"))
      .filter((f) => f.length === 3);
    const login =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 39) || "someone";
    return [
      {
        number,
        oid,
        login,
        made,
        merged,
        title: squashed?.[1] || body.trim().split("\n")[0] || subject,
        head: joined?.[2] ?? `${login}/pr-${number}`,
        additions: files.reduce((n, f) => n + (Number(f[0]) || 0), 0),
        deletions: files.reduce((n, f) => n + (Number(f[1]) || 0), 0),
        files: files.map((f) => f[2] ?? ""),
      },
    ];
  });
  const picked = found.slice(0, 200);
  const user = (login: string) => ({ __typename: "User", login });
  return picked.map((p, i) => {
    const open = i < 8;
    const other = picked.slice(i + 1).find((o) => o.login !== p.login)?.login;
    return {
      number: p.number,
      title: p.title,
      state: open ? "OPEN" : "MERGED",
      createdAt: p.made,
      mergedAt: open ? null : p.merged,
      closedAt: open ? null : p.merged,
      updatedAt: p.merged,
      additions: p.additions,
      deletions: p.deletions,
      changedFiles: p.files.length,
      isDraft: open && i % 4 === 3,
      headRefName: p.head,
      baseRefName: "main",
      isCrossRepository: false,
      headRepositoryOwner: { login: p.login },
      author: user(p.login),
      mergedBy: open ? null : user(other ?? p.login),
      mergeCommit: open ? null : { oid: p.oid },
      labels: { nodes: i % 3 === 0 ? [{ name: "CLA Signed", color: "e7e7e7" }] : [] },
      comments: { totalCount: i % 7 },
      commits: { totalCount: 1 + (i % 5) },
      reviews: {
        nodes:
          other && i % 5 !== 0
            ? [{ author: user(other), submittedAt: p.merged, state: "APPROVED" }]
            : [],
      },
      closingIssuesReferences: { nodes: [] },
      headRefOid: p.oid,
      statusCheckRollup: { state: i % 6 === 2 ? "FAILURE" : "SUCCESS" },
      start: { nodes: [{ commit: { authoredDate: p.made } }] },
      files: { nodes: p.files.slice(0, 30).map((path) => ({ path })) },
    };
  });
}

/** A file's blame at a commit as GitHub's GraphQL API gives it, read from the repository with `git blame`. */
export function blameOf(
  owner: string,
  name: string,
  oid: string,
  path: string,
): { blame: { ranges: unknown[] } } | null {
  let text: string;
  try {
    text = execFileSync(
      "git",
      ["-C", gitDirOf(owner, name), "blame", "--porcelain", oid, "--", path],
      { encoding: "utf8", maxBuffer: 64 << 20 },
    );
  } catch {
    return null;
  }
  const commits = new Map<string, { at: string; name: string; email: string; summary: string }>();
  const ranges: { startingLine: number; endingLine: number; oid: string }[] = [];
  let current = "";
  for (const line of text.split("\n")) {
    const head = /^([0-9a-f]{40}) \d+ (\d+)(?: (\d+))?$/.exec(line);
    if (head) {
      current = head[1] ?? "";
      if (!commits.has(current)) commits.set(current, { at: "", name: "", email: "", summary: "" });
      if (head[3]) {
        const from = Number(head[2]);
        const last = ranges.at(-1);
        if (last && last.oid === current && last.endingLine === from - 1)
          last.endingLine = from + Number(head[3]) - 1;
        else
          ranges.push({ startingLine: from, endingLine: from + Number(head[3]) - 1, oid: current });
      }
      continue;
    }
    const c = commits.get(current);
    if (!c) continue;
    if (line.startsWith("author ")) c.name = line.slice(7);
    else if (line.startsWith("author-mail "))
      c.email = line.slice(12).replace(/[<>]/g, "").toLowerCase();
    else if (line.startsWith("committer-time "))
      c.at = new Date(Number(line.slice(15)) * 1000).toISOString();
    else if (line.startsWith("summary ")) c.summary = line.slice(8);
  }
  const loginOf = (email: string) =>
    email.startsWith("alice@")
      ? "alice"
      : email.startsWith("bob@")
        ? "bob"
        : email.includes("carol@")
          ? "carol"
          : null;
  return {
    blame: {
      ranges: ranges.map((r) => {
        const c = commits.get(r.oid);
        const login = loginOf(c?.email ?? "");
        return {
          startingLine: r.startingLine,
          endingLine: r.endingLine,
          commit: {
            oid: r.oid,
            committedDate: c?.at ?? "",
            messageHeadline: c?.summary ?? "",
            author: { name: c?.name ?? null, user: login ? { login } : null },
          },
        };
      }),
    },
  };
}
