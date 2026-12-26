import { expect, test } from "vite-plus/test";
import type { Dependencies, Risk, Vitals } from "@commitscape/data";
import { needsFromGitHub, needsFromReport, needsOf, ordered, type NeedItem } from "./needs";

const person = (login: string, name = login) => ({ id: 1, name, colour: null, login });

const vitals = { maintainers: [{ person: person("alice"), commits: 9 }] } as unknown as Vitals;
const deps = {
  packages: [
    {
      name: "left-pad",
      ecosystem: "npm",
      wanted: "^1.0.0",
      resolved: "1.0.0",
      vulns: [
        { severity: "high", fixed: "1.0.1", published: 500 },
        { severity: "low", fixed: "1.2.0", published: 600 },
        { severity: "low", fixed: null, published: 700 },
      ],
    },
    { name: "safe", ecosystem: "npm", wanted: "^2.0.0", resolved: "2.0.0", vulns: [] },
  ],
} as unknown as Dependencies;
const risk = {
  hotspots: [
    {
      path: "src/session.ts",
      churn: 30,
      owner: { person: person("tom", "Tomás Ruiz"), state: "gone", last_commit: 100 },
      owners: [
        { person: person("tom"), commits: 16 },
        { person: person("alice"), commits: 6 },
      ],
    },
    {
      path: "src/kept.ts",
      owner: { person: person("bob"), state: "active", last_commit: 200 },
      owners: [{ person: person("alice"), commits: 3 }],
    },
    {
      path: "src/far.ts",
      owner: { person: person("tom"), state: "gone", last_commit: 100 },
      owners: [{ person: person("tom"), commits: 4 }],
    },
  ],
} as unknown as Risk;

test("review requests and reviews on a person's own open pull requests come from GitHub; drafts and their own reviews are left out", () => {
  const items = needsFromGitHub(
    {
      requested: {
        nodes: [
          {
            number: 6,
            title: "Count rockets",
            url: "u6",
            updatedAt: "2026-12-10T10:00:00Z",
            createdAt: "2026-12-01T10:00:00Z",
            changedFiles: 14,
            additions: 400,
            deletions: 12,
            repository: { nameWithOwner: "acme/rockets" },
            author: { login: "bob" },
            reviewRequests: { nodes: [{ requestedReviewer: { login: "Alice" } }] },
            requests: {
              nodes: [{ createdAt: "2026-12-08T10:00:00Z", requestedReviewer: { login: "Alice" } }],
            },
          },
          {
            number: 7,
            title: "Draft",
            isDraft: true,
            repository: { nameWithOwner: "acme/rockets" },
          },
        ],
      },
      mine: {
        nodes: [
          {
            number: 4,
            title: "Fuel",
            url: "u4",
            reviewDecision: "CHANGES_REQUESTED",
            repository: { nameWithOwner: "acme/fuel" },
            latestReviews: {
              nodes: [
                {
                  state: "CHANGES_REQUESTED",
                  submittedAt: "2026-12-09T10:00:00Z",
                  author: { login: "bob" },
                },
              ],
            },
          },
          {
            number: 8,
            title: "Red",
            url: "u8",
            updatedAt: "2026-12-10T10:00:00Z",
            reviewDecision: null,
            repository: { nameWithOwner: "acme/fuel" },
            latestReviews: { nodes: [] },
            head: {
              nodes: [
                {
                  commit: {
                    committedDate: "2026-12-07T10:00:00Z",
                    statusCheckRollup: {
                      state: "FAILURE",
                      contexts: {
                        checkRunCountsByState: [
                          { state: "SUCCESS", count: 9 },
                          { state: "FAILURE", count: 2 },
                        ],
                        statusContextCountsByState: [],
                      },
                    },
                  },
                },
              ],
            },
          },
          {
            number: 9,
            title: "Ready",
            url: "u9",
            reviewDecision: "APPROVED",
            repository: { nameWithOwner: "acme/fuel" },
            latestReviews: {
              nodes: [
                {
                  state: "APPROVED",
                  submittedAt: "2026-12-06T10:00:00Z",
                  author: { login: "bob" },
                },
                { state: "APPROVED", submittedAt: "2026-12-07T10:00:00Z", author: { login: "cy" } },
                {
                  state: "APPROVED",
                  submittedAt: "2026-12-05T10:00:00Z",
                  author: { __typename: "Bot", login: "copilot" },
                },
              ],
            },
          },
          {
            number: 5,
            title: "Waiting",
            url: "u5",
            reviewDecision: "REVIEW_REQUIRED",
            repository: { nameWithOwner: "acme/fuel" },
            latestReviews: { nodes: [] },
          },
        ],
      },
    },
    "alice",
  );
  const at = (iso: string) => Date.parse(iso) / 1000;
  expect(items.map((i) => i.kind)).toEqual(["review", "changes", "checks", "approved"]);
  expect(items[0]).toEqual({
    kind: "review",
    key: "review:acme/rockets#6",
    repo: "acme/rockets",
    number: 6,
    title: "Count rockets",
    url: "u6",
    who: "bob",
    at: at("2026-12-08T10:00:00Z"),
    files: 14,
    additions: 400,
    deletions: 12,
    checks: null,
    approvers: [],
  });
  expect(items[1]).toMatchObject({ who: "bob", number: 4 });
  expect(items[2]).toMatchObject({
    number: 8,
    who: null,
    at: at("2026-12-07T10:00:00Z"),
    checks: { passed: 9, failed: 2, running: 0, total: 11 },
  });
  expect(items[3]).toMatchObject({ who: "cy", approvers: ["cy", "bob"] });
});

test("a Report gives vulnerable dependencies only to its Maintainers, and Hotspots whose main owner is Gone only to people who work in them", () => {
  const mine = needsFromReport("acme/rockets", "alice", { vitals, deps, risk });
  expect(mine).toEqual([
    {
      kind: "vulnerable",
      key: "vulnerable:acme/rockets:npm/left-pad@1.0.0",
      at: 700,
      repo: "acme/rockets",
      name: "left-pad",
      ecosystem: "npm",
      version: "1.0.0",
      severity: "high",
      fixed: "1.2.0",
      advisories: 3,
    },
    {
      kind: "hotspot",
      key: "hotspot:acme/rockets:src/session.ts",
      at: 100,
      repo: "acme/rockets",
      path: "src/session.ts",
      owner: "Tomás Ruiz",
      ownerLast: 100,
      yours: 6,
      commits: 30,
    },
  ]);
  expect(needsFromReport("acme/rockets", "bob", { vitals, deps, risk })).toEqual([]);
});

const pullItem = {
  title: "",
  url: "",
  who: null,
  files: null,
  additions: null,
  deletions: null,
  checks: null,
  approvers: [],
};

test("the most pressing come first: critical vulnerabilities, review requests, changes asked, then high vulnerabilities and Hotspots", () => {
  const items: NeedItem[] = [
    {
      kind: "hotspot",
      key: "h",
      at: null,
      repo: "a/b",
      path: "x.ts",
      owner: "T",
      ownerLast: null,
      yours: 1,
      commits: 2,
    },
    {
      kind: "vulnerable",
      key: "v",
      at: null,
      repo: "a/b",
      name: "p",
      ecosystem: "npm",
      version: null,
      severity: "high",
      fixed: null,
      advisories: 1,
    },
    { ...pullItem, kind: "changes", key: "1", repo: "a/b", number: 1, at: 5 },
    { ...pullItem, kind: "review", key: "2", repo: "a/b", number: 2, at: 9 },
    {
      kind: "vulnerable",
      key: "v",
      at: null,
      repo: "a/b",
      name: "q",
      ecosystem: "npm",
      version: null,
      severity: "critical",
      fixed: null,
      advisories: 1,
    },
  ];
  expect(ordered(items).map((i) => (i.kind === "vulnerable" ? i.severity : i.kind))).toEqual([
    "critical",
    "review",
    "changes",
    "high",
    "hotspot",
  ]);
});

test("each part fails on its own: GitHub failing still lists what the Reports say, and an unread repository is named", async () => {
  const read = async (_owner: string, name: string, key: string) => {
    if (name === "gone") throw new Error("no Report");
    return key.startsWith("/api/vitals") ? vitals : key.startsWith("/api/deps") ? deps : risk;
  };
  const gh = {
    api: "http://github.test",
    token: "t",
    fetcher: (async () => new Response("", { status: 500 })) as unknown as typeof fetch,
  };
  const needs = await needsOf({ gh, read }, "alice", ["acme/Rockets", "acme/rockets", "acme/gone"]);
  expect(needs.github).toBe("failed");
  expect(needs.repos).toEqual(["acme/rockets", "acme/gone"]);
  expect(needs.failed).toEqual(["acme/gone"]);
  expect(needs.items.map((i) => i.kind)).toEqual(["vulnerable", "hotspot"]);
  const asked = await needsOf({ gh: null, read }, "alice", []);
  expect(asked).toEqual({
    items: [],
    done: 0,
    github: "not_asked",
    checkedAt: null,
    repos: [],
    failed: [],
  });
});

test("what is marked done stays away until it asks again, a repository left out asks for nothing, and the last list stands when GitHub does not answer", async () => {
  const item: NeedItem = {
    ...pullItem,
    kind: "review",
    key: "review:acme/fuel#1",
    repo: "acme/fuel",
    number: 1,
    at: 100,
  };
  const other: NeedItem = { ...item, key: "review:acme/dust#2", repo: "acme/dust", number: 2 };
  const read = async () => null;
  const gh = {
    api: "http://github.test",
    token: "t",
    fetcher: (async () => new Response("", { status: 500 })) as unknown as typeof fetch,
  };
  const ask = (marks: [string, number][], left: string[] = []) =>
    needsOf(
      {
        gh,
        read,
        kept: async () => ({ items: [item, other], at: 900 }),
        marks: async () => new Map(marks),
        leftOut: new Set(left),
      },
      "alice",
      [],
    );
  expect(await ask([])).toMatchObject({ github: "kept", checkedAt: 900, done: 0 });
  const done = await ask([[item.key, 100]]);
  expect([done.items.map((i) => i.key), done.done]).toEqual([[other.key], 1]);
  expect((await ask([[item.key, 99]])).items).toHaveLength(2);
  expect((await ask([], ["acme/dust"])).items.map((i) => i.key)).toEqual([item.key]);
});
