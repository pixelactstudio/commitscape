import { expect, test } from "vite-plus/test";
import type { Knowledge, Vitals } from "./types";
import { worthALook, type WorthInput } from "./worth";

const NOW = 1_796_000_000;
const DAY = 86_400;

const knowledge = (active: number, gone = 0, quiet = 0): Knowledge => ({
  lines: 1000,
  active: active * 1000,
  quiet: quiet * 1000,
  gone: gone * 1000,
  nobody: 0,
  active_share: active,
  quiet_share: quiet,
  gone_share: gone,
  nobody_share: Math.max(0, 1 - active - gone - quiet),
});

const vitals = (over: Partial<Vitals> = {}): Vitals =>
  ({
    anchor: NOW,
    status: "active",
    last_commit: NOW - DAY,
    maintainers: [],
    bus_factor: 2,
    releases: { in_year: 0, typical_gap_days: null, since_last_days: null },
    trend: { commits: 10, commits_before: 8, people: 2, people_before: 2 },
    months: [],
    code_lines: 1000,
    older_than_year: 0.5,
    concentration: null,
    knowledge: knowledge(0.9),
    ...over,
  }) as Vitals;

const input = (name: string, over: Partial<WorthInput> = {}): WorthInput => ({
  repo: `acme/${name}`,
  name,
  vitals: vitals(),
  ...over,
});

test("a healthy organisation has nothing worth a look", () => {
  expect(worthALook([input("rockets"), input("fuel")], NOW)).toEqual([]);
});

test("findings come most pressing first, each linked to the screen that shows it", () => {
  const found = worthALook(
    [
      input("bench", {
        vitals: vitals({ bus_factor: 1 }),
        holder: { name: "Jordan", state: "active", share: 0.96, last: NOW },
        people: 3,
      }),
      input("loader", { vitals: vitals({ knowledge: knowledge(0.1, 0.74) }) }),
      input("vscode", {
        vitals: vitals({ status: "quiet", last_commit: NOW - 150 * DAY }),
        waiting: { open: 6, oldest: NOW - 92 * DAY },
      }),
      input("edge", {
        vulnerable: [
          {
            name: "golang.org/x/net",
            resolved: "0.17.0",
            wanted: "^0.17",
            vulns: [
              {
                id: "x",
                aliases: [],
                summary: null,
                severity: "high",
                score: null,
                fixed: "0.23.0",
                published: null,
              },
            ],
          },
        ],
      }),
      input("tokens", {
        vitals: vitals({ bus_factor: 1, knowledge: knowledge(0.2, 0.8) }),
        holder: { name: "Tomás", state: "gone", share: 0.8, last: NOW - 400 * DAY },
      }),
    ],
    NOW,
  );
  expect(found.map((f) => [f.kind, f.name, f.screen])).toEqual([
    ["holder_gone", "tokens", "people"],
    ["vulnerable", "edge", "deps"],
    ["waiting_pulls", "vscode", "pulls"],
    ["nobody_active", "loader", "risk"],
    ["one_person", "bench", "people"],
  ]);
  expect(found[1]?.why).toBe("golang.org/x/net 0.17.0, fixed in 0.23.0.");
  expect(found[2]?.why).toMatch(/the oldest waits 92 days\.$/);
  expect(found[4]?.why).toBe("Jordan made 96% of its commits. Bus Factor 1.");
});

test("a project of one, an Active repository's open pull requests and an archived repository are not findings", () => {
  expect(
    worthALook(
      [
        input("solo", {
          vitals: vitals({ bus_factor: 1 }),
          holder: { name: "Ana", state: "active", share: 1, last: NOW },
          people: 1,
        }),
        input("busy", { waiting: { open: 4, oldest: NOW - 3 * DAY } }),
        input("attic", { vitals: vitals({ status: "archived", knowledge: knowledge(0) }) }),
      ],
      NOW,
    ),
  ).toEqual([]);
});
