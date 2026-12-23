import { expect, test } from "vite-plus/test";
import type { EngineRepo, ProfileRepo } from "@commitscape/data";
import type { DashboardRepo } from "#/server/dashboard";
import { standRows } from "./stand";

const engine = (name: string, commits: number): EngineRepo => ({
  owner: "northwind",
  name,
  private: false,
  builtAt: 1,
  commits,
  linesAdded: null,
  linesRemoved: null,
  first: null,
  last: null,
  surviving: { status: "counted", lines: 10, added: 20 },
});

const contributed = (
  owner: string,
  name: string,
  commits: number,
  language = "Go",
): ProfileRepo => ({
  owner,
  name,
  private: false,
  stars: 0,
  language,
  colour: null,
  commits,
  prsOpened: 0,
  prsMerged: 0,
  reviews: 0,
  linesAdded: 0,
  linesRemoved: 0,
  first: null,
  last: null,
});

const installed = (
  id: string,
  report: DashboardRepo["report"],
  progress: number | null = null,
): DashboardRepo => {
  const [owner = "", name = ""] = id.split("/");
  return {
    id,
    owner,
    name,
    private: false,
    stars: 0,
    description: null,
    language: "Rust",
    pushedAt: null,
    builtAt: null,
    building: report === "building" || report === "queued",
    report,
    progress,
    build: null,
    account: owner,
    sources: ["installed"],
    pinned: false,
    viewedAt: null,
    followed: null,
    left: false,
    gone: false,
  };
};

test("lists Reports first by commits, then Builds under way, then repositories with commits but no Report", () => {
  const rows = standRows(
    [engine("atlas", 612), engine("lumen", 32)],
    [
      contributed("northwind", "atlas", 600, "TypeScript"),
      contributed("maya", "site", 374, "Astro"),
      contributed("northwind", "atlas-cli", 71, "Rust"),
      contributed("lumen-ui", "icons", 6),
    ],
    [installed("northwind/atlas-cli", "building", 62)],
  );
  expect(rows.map((r) => [r.name, r.state, r.commits])).toEqual([
    ["atlas", "report", 612],
    ["lumen", "report", 32],
    ["atlas-cli", "building", 71],
    ["site", "none", 374],
    ["icons", "none", 6],
  ]);
  expect(rows[0]?.language).toBe("TypeScript");
  expect(rows[2]?.progress).toBe(62);
});

test("leaves out repositories without a commit of theirs", () => {
  expect(
    standRows([], [contributed("quarry", "api", 0)], [installed("quarry/api", "none")]),
  ).toEqual([]);
});
