import { describe, expect, test } from "vite-plus/test";
import { now, schema } from "@commitscape/server";
import { testDeps, viewer } from "#/test/deps";
import { buildProgress, expectedSeconds, progressOf } from "./build-progress";
import type { Row } from "./repos";

const { builds, repositories } = schema;

const T = 1_800_000_000;

const row = (over: Partial<Row> = {}): Row =>
  ({
    id: "acme/rocket",
    owner: "acme",
    name: "rocket",
    status: "ok",
    sizeKb: 2048,
    reportKey: null,
    reportAt: null,
    reportLines: null,
    reportStats: null,
    codeLines: null,
    pullsReadAt: null,
    releasesReadAt: null,
    ...over,
  }) as Row;

const build = (over: Partial<typeof builds.$inferSelect> = {}): typeof builds.$inferSelect => ({
  id: "b1",
  repoId: "acme/rocket",
  state: "running",
  step: "cloning",
  reason: null,
  detail: null,
  seconds: null,
  partial: null,
  requestedAt: T - 100,
  startedAt: T - 60,
  finishedAt: null,
  ...over,
});

const stats = {
  commits: 1438,
  people: 9,
  bus_factor: 4,
  maintainers: 3,
  commits_30d: 20,
  people_30d: 4,
  code_lines: 41_000,
  untouched_5y: 0,
};

describe("the steps of a Build", () => {
  test("a queued Build waits at every step and says how many are ahead of it", () => {
    const p = progressOf(row(), build({ state: "queued", step: null, startedAt: null }), 2, 120, T);
    expect(p.steps.map((s) => s.state)).toEqual([
      "waiting",
      "waiting",
      "waiting",
      "waiting",
      "waiting",
    ]);
    expect(p).toMatchObject({ percent: 0, ahead: 2, elapsed: 0, left: null });
  });

  test("while the history is read, only that step runs, and its share grows with the time against the estimate", () => {
    const p = progressOf(row(), build(), 0, 600, T);
    expect(p.steps.map((s) => s.id)).toEqual(["history", "code", "lines", "hotspots", "github"]);
    expect(p.steps.map((s) => s.state)).toEqual([
      "running",
      "waiting",
      "waiting",
      "waiting",
      "waiting",
    ]);
    expect(p.steps[0]).toMatchObject({ percent: 22, found: null, seconds: null });
    expect(p).toMatchObject({ elapsed: 60, left: 540, percent: 10 });
  });

  test("a step never runs past its share: a slow read stops short of the next step and the time left is not known", () => {
    const p = progressOf(row(), build(), 0, 30, T);
    expect(p.percent).toBe(43);
    expect(p.steps[0]?.percent).toBe(95);
    expect(p.left).toBeNull();
  });

  test("once the Report without lines is published, the history and the code are done with what they found and how long the read took, and lines over time run", () => {
    const p = progressOf(
      row({ reportKey: "r", reportAt: T - 10, reportLines: false, reportStats: stats }),
      build({ step: "reading" }),
      0,
      600,
      T,
    );
    expect(p.steps.map((s) => s.state)).toEqual(["done", "done", "running", "waiting", "waiting"]);
    expect(p.steps[0]).toMatchObject({ found: { commits: 1438, people: 9 }, seconds: 50 });
    expect(p.steps[1]).toMatchObject({ found: { codeLines: 41_000 }, seconds: null });
    expect(p.percent).toBe(45);
    expect(p.steps[2]?.percent).toBe(0);
  });

  test("a Report from before this Build does not count as this Build's", () => {
    const p = progressOf(
      row({ reportKey: "r", reportAt: T - 9000, reportLines: true, reportStats: stats }),
      build({ step: "reading" }),
      0,
      null,
      T,
    );
    expect(p.steps.map((s) => s.state)).toEqual([
      "running",
      "waiting",
      "waiting",
      "waiting",
      "waiting",
    ]);
    expect(p.percent).toBe(0);
  });

  test("a finished Build is whole, and GitHub's pull requests and releases come after it", () => {
    const p = progressOf(
      row({ reportKey: "r", reportAt: T - 5, reportLines: true, reportStats: stats }),
      build({ state: "done", step: null, finishedAt: T - 5 }),
      0,
      600,
      T,
    );
    expect(p.steps.map((s) => s.state)).toEqual(["done", "done", "done", "done", "running"]);
    expect(p.steps[1]?.found).toEqual({ codeLines: 41_000 });
    expect(p).toMatchObject({ percent: 100, elapsed: 55, left: null });
  });
});

describe("how long a Build takes", () => {
  test("the median of finished Builds of a like size, else seconds a kilobyte times the size, else unknown", async () => {
    const deps = await testDeps();
    expect(await expectedSeconds(deps.db, 1000)).toBeNull();
    const sizes = [
      [1000, 40],
      [1200, 60],
      [900, 50],
      [100_000, 900],
    ] as const;
    await deps.db
      .insert(repositories)
      .values(
        sizes.map(([kb], i) => ({ id: `acme/r${i}`, owner: "acme", name: `r${i}`, sizeKb: kb })),
      );
    await deps.db
      .insert(builds)
      .values(
        sizes.map(([, s], i) => ({
          id: `b${i}`,
          repoId: `acme/r${i}`,
          state: "done",
          seconds: s,
          requestedAt: now() - 100,
          finishedAt: now() - i,
        })),
      );
    expect(await expectedSeconds(deps.db, 1100)).toBe(50);
    expect(await expectedSeconds(deps.db, 20_000)).toBe(900);
  });

  test("a repository's last Build, with the queued Builds ahead of it", async () => {
    const deps = await testDeps();
    await deps.db.insert(repositories).values([
      { id: "acme/rocket", owner: "acme", name: "rocket", sizeKb: 10, factsAt: now(), facts: "{}" },
      { id: "acme/fuel", owner: "acme", name: "fuel", sizeKb: 10, factsAt: now(), facts: "{}" },
    ]);
    await deps.db.insert(builds).values([
      { id: "a", repoId: "acme/fuel", state: "queued", requestedAt: now() - 30 },
      { id: "b", repoId: "acme/rocket", state: "queued", requestedAt: now() - 10 },
    ]);
    expect(await buildProgress(deps, viewer(), "acme", "rocket")).toMatchObject({
      state: "queued",
      ahead: 1,
      percent: 0,
    });
  });
});
