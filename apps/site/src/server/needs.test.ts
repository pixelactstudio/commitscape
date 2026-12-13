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
        { severity: "high", fixed: "1.0.1" },
        { severity: "low", fixed: null },
      ],
    },
    { name: "safe", ecosystem: "npm", wanted: "^2.0.0", resolved: "2.0.0", vulns: [] },
  ],
} as unknown as Dependencies;
const risk = {
  hotspots: [
    {
      path: "src/session.ts",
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
            repository: { nameWithOwner: "acme/rockets" },
            author: { login: "bob" },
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
  expect(items.map((i) => i.kind)).toEqual(["review", "changes"]);
  expect(items[1]).toMatchObject({ who: "bob", number: 4 });
});

test("a Report gives vulnerable dependencies only to its Maintainers, and Hotspots whose main owner is Gone only to people who work in them", () => {
  const mine = needsFromReport("acme/rockets", "alice", { vitals, deps, risk });
  expect(mine).toEqual([
    {
      kind: "vulnerable",
      repo: "acme/rockets",
      name: "left-pad",
      ecosystem: "npm",
      version: "1.0.0",
      severity: "high",
      fixed: "1.0.1",
      advisories: 2,
    },
    {
      kind: "hotspot",
      repo: "acme/rockets",
      path: "src/session.ts",
      owner: "Tomás Ruiz",
      ownerLast: 100,
      yours: 6,
      commits: 22,
    },
  ]);
  expect(needsFromReport("acme/rockets", "bob", { vitals, deps, risk })).toEqual([]);
});

test("the most pressing come first: critical vulnerabilities, review requests, changes asked, then high vulnerabilities and Hotspots", () => {
  const items: NeedItem[] = [
    {
      kind: "hotspot",
      repo: "a/b",
      path: "x.ts",
      owner: "T",
      ownerLast: null,
      yours: 1,
      commits: 2,
    },
    {
      kind: "vulnerable",
      repo: "a/b",
      name: "p",
      ecosystem: "npm",
      version: null,
      severity: "high",
      fixed: null,
      advisories: 1,
    },
    { kind: "changes", repo: "a/b", number: 1, title: "", url: "", who: null, at: 5 },
    { kind: "review", repo: "a/b", number: 2, title: "", url: "", who: null, at: 9 },
    {
      kind: "vulnerable",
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
  expect(asked).toEqual({ items: [], github: "not_asked", repos: [], failed: [] });
});
