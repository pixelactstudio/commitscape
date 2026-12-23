import { describe, expect, test } from "vite-plus/test";
import {
  closeRepositories,
  groupRepositories,
  pushAgo,
  reportWords,
  type RepoRow,
} from "./repositories";

const NOW = 2_000_000_000;
const DAY = 86_400;

function repo(over: Partial<RepoRow> & { name: string; account: string }): RepoRow {
  return {
    id: `${over.account}/${over.name}`.toLowerCase(),
    owner: over.account,
    private: false,
    stars: 0,
    description: null,
    language: null,
    pushedAt: null,
    builtAt: null,
    building: false,
    report: "none",
    progress: null,
    build: null,
    sources: ["installed"],
    pinned: false,
    viewedAt: null,
    followed: null,
    left: false,
    gone: false,
    ...over,
  };
}

const accounts = [
  {
    account: "northwind",
    manage: "https://github.com/organizations/northwind/settings/installations/1",
  },
  { account: "maya", manage: "https://github.com/settings/installations/2" },
];

describe("groupRepositories", () => {
  const repos = [
    repo({ name: "old", account: "northwind", builtAt: NOW - 9 * DAY, report: "built" }),
    repo({ name: "fresh", account: "northwind", builtAt: NOW - DAY, report: "built" }),
    repo({ name: "never", account: "northwind", pushedAt: NOW - DAY, description: "A quiet one" }),
    repo({ name: "site", account: "maya" }),
  ];

  test("puts the viewer's own account first and lists read repositories newest first, then the rest", () => {
    const groups = groupRepositories(repos, accounts, "Maya", "all", "");
    expect(groups.map((g) => g.title)).toEqual(["maya, your account", "northwind"]);
    expect(groups[1]?.repos.map((r) => r.name)).toEqual(["fresh", "old", "never"]);
  });

  test("keeps one account and finds words in names and descriptions", () => {
    expect(
      groupRepositories(repos, accounts, "maya", "northwind", "").map((g) => g.account),
    ).toEqual(["northwind"]);
    const found = groupRepositories(repos, accounts, "maya", "all", "QUIET");
    expect(found.flatMap((g) => g.repos.map((r) => r.name))).toEqual(["never"]);
  });

  test("lists repositories the person only opened, committed to or pinned after the accounts", () => {
    const opened = repo({ name: "react", account: "facebook", sources: ["viewed", "pinned"] });
    const groups = groupRepositories([...repos, opened], accounts, "maya", "all", "");
    expect(groups.map((g) => g.title)).toEqual([
      "maya, your account",
      "northwind",
      "Opened, committed to or pinned",
    ]);
    expect(groups[2]?.repos.map((r) => r.id)).toEqual(["facebook/react"]);
    expect(
      groupRepositories([...repos, opened], accounts, "maya", "maya", "").map((g) => g.account),
    ).toEqual(["maya"]);
  });

  test("leaves out accounts with nothing that matches", () => {
    expect(groupRepositories(repos, accounts, "maya", "all", "nothing like it")).toEqual([]);
  });
});

describe("reportWords", () => {
  test("says when a Report was built, and that the repository was pushed since", () => {
    expect(
      reportWords(
        { report: "built", builtAt: NOW - 2 * 3600, pushedAt: null, progress: null },
        NOW,
      ),
    ).toEqual({
      badge: "Built 2h ago",
      note: null,
      stale: false,
    });
    expect(
      reportWords(
        { report: "built", builtAt: NOW - DAY - 60, pushedAt: NOW - 60, progress: null },
        NOW,
      ),
    ).toEqual({ badge: "Built yesterday", note: "pushed since", stale: true });
    expect(
      reportWords({ report: "built", builtAt: NOW - 21 * DAY, pushedAt: null, progress: null }, NOW)
        .badge,
    ).toBe("Built 3 weeks ago");
  });

  test("names a Build under way, a queued one and a repository never built", () => {
    expect(
      reportWords({ report: "building", builtAt: null, pushedAt: null, progress: 61.6 }, NOW).badge,
    ).toBe("Building 62%");
    expect(
      reportWords({ report: "queued", builtAt: null, pushedAt: null, progress: null }, NOW).badge,
    ).toBe("Queued");
    expect(
      reportWords({ report: "none", builtAt: null, pushedAt: null, progress: null }, NOW).badge,
    ).toBe("Not built");
  });
});

test("a last push is always relative", () => {
  expect(pushAgo(NOW - 2 * 3600, NOW)).toBe("2h ago");
  expect(pushAgo(NOW - DAY, NOW)).toBe("1d ago");
  expect(pushAgo(NOW - 14 * DAY, NOW)).toBe("2w ago");
  expect(pushAgo(NOW - 210 * DAY, NOW)).toBe("7mo ago");
  expect(pushAgo(NOW - 400 * DAY, NOW)).toBe("1y ago");
});

describe("closeRepositories", () => {
  test("offers near names, the same owner first, and never the address asked for", () => {
    const repos = [
      repo({ account: "northwind", name: "atlas" }),
      repo({ account: "northwind", name: "atlas-cli" }),
      repo({ account: "other", name: "atlas-cli" }),
      repo({ account: "northwind", name: "ledger" }),
      repo({ account: "northwind", name: "atlas-old", gone: true }),
      repo({ account: "northwind", name: "atlas-client" }),
    ];
    const close = closeRepositories(repos, "northwind", "atlas-client");
    expect(close.map((r) => r.id)).toEqual([
      "northwind/atlas-cli",
      "northwind/atlas",
      "other/atlas-cli",
    ]);
    expect(closeRepositories(repos, "northwind", "zebra")).toEqual([]);
  });
});
