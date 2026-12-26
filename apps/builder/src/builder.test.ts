import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { readManifest, type LiveIndex, type Loaded } from "@commitscape/server";
import { ensureClone, failure, gitEnv, writeGraph } from "./clone";
import type { Config } from "./config";
import { peakMb } from "./admission";
import { cacheDir, cacheFor, holdingRepo, prune, repoDir, scratchDir } from "./disk";
import { readEvents } from "./engine";
import { flagOf, writeBuilt, type FakeBuild } from "./fake";
import {
  build,
  BUILD_ATTEMPTS,
  cloneLimitOf,
  run,
  timeLimitOf,
  type BuildTarget,
  type Deps,
  type Made,
  type Ran,
  type RunOptions,
} from "./run";

const cfg = (work: string, over: Partial<Config> = {}): Config => ({
  bin: "commitscape",
  threads: undefined,
  linesBudget: 120,
  nice: 10,
  work,
  concurrency: 1,
  maxMb: undefined,
  timeLimit: 60,
  cloneLimit: 120,
  largeMb: 1500,
  largeConcurrency: 1,
  logins: 300,
  diskGb: 20,
  cacheGb: 5,
  engineMemoryMb: 1200,
  bulkFiles: 50,
  moreLinesBudget: 600,
  gitBase: undefined,
  ...over,
});
const req = (over: Partial<BuildTarget> = {}): BuildTarget => ({
  id: "build-0001",
  repo: "acme/rocket",
  owner: "acme",
  name: "rocket",
  sizeKb: 10 * 1024,
  private: false,
  token: null,
  seed: false,
  ...over,
});

const ok: Ran = { code: 0, stderr: "", timedOut: false };
const signatures = [{ email: "ada@example.com", name: "Ada", commits: 3, sha: "a".repeat(40) }];

type Call = {
  cmd: string;
  args: string[];
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
  opts: RunOptions;
};

function fake(
  answer: (call: Call) => Ran | Promise<Ran> = () => ok,
  built: FakeBuild = {},
  live: LiveIndex | null = null,
) {
  const calls: Call[] = [];
  const said: string[] = [];
  const published: string[] = [];
  const seen: Record<string, string>[] = [];
  const loads: { full: boolean; lines: boolean }[] = [];
  const index = { live };
  const deps: Deps = {
    run: async (cmd, args, env, timeoutMs, opts = {}) => {
      const call = { cmd, args, env, timeoutMs, opts };
      calls.push(call);
      const ran = await answer(call);
      if (ran.code !== 0) return ran;
      if (cmd === "git" && args[0] === "clone")
        await mkdir(join(args.at(-1) ?? "", ".git"), { recursive: true });
      if (args[0] === "signatures")
        await writeFile(flagOf(args, "--out") ?? "", JSON.stringify(signatures));
      if (args[0] === "build") {
        const accounts = flagOf(args, "--accounts");
        if (accounts)
          seen.push(JSON.parse(await readFile(accounts, "utf8")) as Record<string, string>);
        await writeBuilt(args, built);
      }
      return ran;
    },
    progress: async (step) => void said.push(step),
    prefetch: async () => 0,
    accounts: async (list) => Object.fromEntries(list.map((s) => [s.email, "ada"])),
    index: {
      live: async () => index.live,
      load: async (dir): Promise<Loaded> => {
        const m = await readManifest(dir);
        loads.push({ full: m.full, lines: m.lines_mainline });
        index.live = {
          id: 1,
          lineage: m.lineage,
          kept: true,
          frontier: m.frontier,
          lines: m.lines_mainline,
          linesLeft: m.lines_left,
          head: m.head,
          pack: null,
          mark: m.mark,
          buildFormat: null,
          commits: m.total,
        };
        return {
          si: 1,
          full: m.full,
          commits: m.commits,
          total: m.total,
          mainline: 0,
          lines: 0,
          seconds: 0,
        };
      },
    },
    publish: async (made: Made) => {
      published.push(made.phase);
      return true;
    },
  };
  return { deps, calls, said, published, seen, loads, index };
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

const isShallow = (c: Call) => c.args.includes("--depth");
const isClone = (c: Call) => c.args[0] === "clone" && !isShallow(c);
const isVersions = (c: Call) => c.args.includes("--filter=blob:limit=1g");

const commands = (calls: Call[]) =>
  calls.map((c) =>
    c.cmd === "git"
      ? `git ${c.args[0]}${c.args.includes("--filter=blob:none") ? " blobless" : ""}${isShallow(c) ? " shallow" : ""}`
      : c.args[0],
  );
const builds = (calls: Call[]) => calls.filter((c) => c.args[0] === "build");

test("a Build brings its State back before the engine first runs and keeps it after it published; a private repository's is never kept", async () => {
  for (const isPrivate of [false, true]) {
    const work = await mkdtemp(join(tmpdir(), "builder-"));
    const order: string[] = [];
    const f = fake((c) => {
      if (c.cmd === "commitscape") order.push(c.args[0] ?? "");
      return ok;
    });
    f.deps.state = {
      restore: async (root) => {
        await pause(50);
        order.push(`restore ${root === cacheDir(cfg(work), "acme", "rocket") ? "cache" : root}`);
        return { restored: true, bytes: 1 };
      },
      save: async (root) => {
        order.push(`save ${root === cacheDir(cfg(work), "acme", "rocket") ? "cache" : root}`);
        return { uploaded: 1, sent: 1, bytes: 1 };
      },
    };
    const publish = f.deps.publish;
    f.deps.publish = async (made) => {
      order.push(`publish ${made.phase}`);
      return publish(made);
    };
    await build(req({ private: isPrivate, token: isPrivate ? "t" : null }), cfg(work), f.deps);
    expect(order).toEqual(
      isPrivate
        ? ["signatures", "build", "publish quick", "build", "publish full"]
        : [
            "restore cache",
            "signatures",
            "build",
            "publish quick",
            "build",
            "publish full",
            "save cache",
          ],
    );
  }
});

test("a State is saved or brought back only while nothing else holds its repository, from this job or another", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  let busy = 0;
  const seen: number[] = [];
  const f = fake(async (c) => {
    if (c.cmd !== "commitscape") return ok;
    busy += 1;
    await pause(40);
    busy -= 1;
    return ok;
  });
  const holdSave = async () => {
    seen.push(busy);
    await pause(30);
    seen.push(busy);
    return { uploaded: 0, sent: 0, bytes: 0 };
  };
  f.deps.state = { restore: async () => ({ restored: false, bytes: 0 }), save: holdSave };
  const home = repoDir(cfg(work), "acme", "rocket");
  const building = build(req(), cfg(work), f.deps);
  await pause(20);
  const elsewhere = [
    holdingRepo(home, holdSave),
    pause(60).then(() => holdingRepo(home, holdSave)),
  ];
  await Promise.all([building, ...elsewhere]);
  expect(builds(f.calls)).toHaveLength(2);
  expect(seen).toHaveLength(6);
  expect(seen.every((n) => n === 0)).toBe(true);
});

test("a fork's count of lines starts from the line store its parent's cache holds on this disk, and nothing else's", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const parent = join(cacheDir(cfg(work), "upstream", "rocket"), "key-0123");
  await mkdir(parent, { recursive: true });
  await writeFile(join(parent, "lines"), "commitscape lines 1\n");
  const seeded = (calls: Call[]) =>
    builds(calls).map((c) => flagOf(c.args, "--lines-from") ?? null);
  const copied: string[] = [];
  const fork = fake(async (c) => {
    const from = flagOf(c.args, "--lines-from");
    if (from) copied.push(await readFile(from, "utf8"));
    return ok;
  });
  await build(req({ forkOf: "upstream/rocket" }), cfg(work), fork.deps);
  expect(seeded(fork.calls)).toEqual([
    null,
    join(scratchDir(cfg(work), "build-0001"), "lines-from"),
  ]);
  expect(copied).toEqual(["commitscape lines 1\n"]);
  for (const forkOf of ["upstream/missing", "../caches/x", null]) {
    const other = fake();
    await build(req({ forkOf }), cfg(work), other.deps);
    expect(seeded(other.calls).length).toBeGreaterThan(0);
    expect(seeded(other.calls).every((f) => f === null)).toBe(true);
  }
});

test("a repository ready to be lean is read from a blobless clone without files, fetching only what its Build reads, and its full clone is let go", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const live: LiveIndex = {
    id: 1,
    lineage: "7",
    kept: true,
    frontier: ["f".repeat(40)],
    lines: true,
    linesLeft: 0,
    head: "f".repeat(40),
    pack: "p",
    mark: null,
    buildFormat: null,
    commits: 0,
  };
  const f = fake(() => ok, {}, live);
  const asked: string[][] = [];
  f.deps.prefetch = async (dir, _env, frontier) => {
    asked.push([dir, ...frontier]);
    return 3;
  };
  const home = join(work, "repos", "acme", "rocket");
  await mkdir(join(home, "full", ".git"), { recursive: true });
  const outcome = await build(req({ lean: true, hasLines: true }), cfg(work), f.deps);
  expect(outcome).toMatchObject({ published: "full" });
  const clone = f.calls.find((c) => c.cmd === "git" && c.args[0] === "clone");
  expect(clone?.args).toEqual(expect.arrayContaining(["--filter=blob:none", "--no-checkout"]));
  expect(clone?.args.at(-1)).toBe(join(home, ".lean.cloning"));
  expect(asked).toEqual([[join(home, "lean"), "f".repeat(40)]]);
  expect(builds(f.calls).map((c) => c.args.at(-1))).toEqual([join(home, "lean")]);
  expect(existsSync(join(home, "full"))).toBe(false);
  expect(existsSync(join(home, "lean", ".git"))).toBe(true);
});

test("a retry, or a repository not ready, reads the full clone as before", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const f = fake();
  f.deps.prefetch = async () => {
    throw new Error("not expected");
  };
  await build(req({ lean: true, attempt: 2 }), cfg(work), f.deps);
  await build(req({ id: "build-0002" }), cfg(work), f.deps);
  expect(
    f.calls
      .filter((c) => c.cmd === "git" && c.args[0] === "clone")
      .every((c) => !c.args.includes("--filter=blob:none")),
  ).toBe(true);
});

test("git's failures in the Site's words", () => {
  expect(
    failure(
      "remote: Repository not found.\nfatal: repository 'https://github.com/a/b.git/' not found",
    ),
  ).toBe("not_found");
  expect(
    failure("fatal: could not read Username for 'https://github.com': terminal prompts disabled"),
  ).toBe("private");
  expect(failure("disk full")).toBe("error");
});

test("a cold Build clones quickly without file contents and only then fetches them into that clone, publishes the quick Stored Index first, then fills its lines in", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const f = fake(async (c) => {
    if (isClone(c)) await pause(50);
    if (isVersions(c)) await pause(300);
    return ok;
  });
  const outcome = await build(req(), cfg(work, { threads: 2 }), f.deps);
  expect(outcome).toMatchObject({ published: "full", resumable: false, kind: "cold" });
  expect(outcome.failure).toBeUndefined();
  const clones = f.calls.filter(isClone);
  expect(clones.map((c) => c.args.at(-2))).toEqual(["https://github.com/acme/rocket.git"]);
  expect(clones[0]?.args).toEqual(expect.arrayContaining(["--filter=blob:none", "--no-checkout"]));
  const versions = f.calls.filter(isVersions);
  expect(versions.map((c) => c.args.slice(0, 3))).toEqual([
    ["-c", "remote.origin.url=https://github.com/acme/rocket.git", "fetch"],
  ]);
  expect(commands(f.calls).slice(0, 4)).toEqual([
    "git clone shallow",
    "git clone blobless",
    "git for-each-ref",
    "git ls-tree",
  ]);
  const quick = join(work, "repos", "acme", "rocket", "lean");
  const graphs = f.calls.filter((c) => c.args[0] === "commit-graph");
  expect(graphs.map((c) => c.env.GIT_DIR)).toEqual([join(quick, ".git")]);
  expect(graphs[0]?.args).toEqual(["commit-graph", "write", "--reachable", "--no-progress"]);
  expect(f.calls.indexOf(graphs[0] as Call)).toBeGreaterThan(
    f.calls.findIndex((c) => c.args[0] === "build"),
  );
  expect(f.calls.find((c) => c.args[0] === "signatures")?.args.at(-1)).toBe(quick);
  const [first, second] = builds(f.calls);
  expect(first?.args).toEqual(
    expect.arrayContaining(["--no-lines", "--offline", "--accounts", "--events", "--out"]),
  );
  expect(first?.args).not.toContain("--after");
  expect(first?.args.at(-1)).toBe(quick);
  expect(second?.args).not.toContain("--no-lines");
  expect(flagOf(second?.args ?? [], "--lines-budget")).toBe("120");
  expect(flagOf(second?.args ?? [], "--lineage")).toBe("7");
  expect(flagOf(second?.args ?? [], "--since")).toBe(`${"a".repeat(40)}.-.-.0`);
  expect(second?.args.at(-1)).toBe(quick);
  for (const call of f.calls.filter((c) => c.cmd !== "git")) {
    expect(flagOf(call.args, "--cache-dir")).toBe(join(work, "caches", "acme", "rocket"));
    expect(flagOf(call.args, "--cache-key")).toBe("acme/rocket");
    expect(call.opts.nice).toBe(10);
    expect(call.env.COMMITSCAPE_THREADS).toBe("2");
  }
  expect(
    f.calls.filter((c) => c.cmd === "git").every((c) => c.env.COMMITSCAPE_THREADS === undefined),
  ).toBe(true);
  expect([...clones, ...versions].map((c) => [c.opts.nice, c.opts.lane])).toEqual([
    [undefined, "first"],
    [15, undefined],
  ]);
  expect(first?.opts.lane).toBe("first");
  expect(second?.opts.lane).toBe("next");
  expect(f.seen).toEqual([{ "ada@example.com": "ada" }, { "ada@example.com": "ada" }]);
  expect(f.loads).toEqual([
    { full: true, lines: false },
    { full: false, lines: true },
  ]);
  expect(f.published).toEqual(["quick", "full"]);
  expect(outcome.made?.manifest.lines_left).toBe(0);
  expect(f.said[0]).toBe("cloning");
  expect(await readdir(join(work, "repos", "acme", "rocket"))).toEqual(["lean"]);
  expect(await readdir(join(work, "jobs"))).toEqual([]);
  expect((await readdir(work)).sort()).toEqual(["caches", "jobs", "repos"]);
});

test("a warm Build brings the kept clone up to date and goes straight to the full build", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const full = join(work, "repos", "acme", "rocket", "full");
  await mkdir(join(full, ".git"), { recursive: true });
  const f = fake(
    () => ok,
    {},
    {
      id: 1,
      lineage: "7",
      kept: true,
      frontier: ["b".repeat(40)],
      lines: true,
      linesLeft: 0,
      head: "b".repeat(40),
      pack: "packs/acme/rocket/1/b-lines.pack",
      mark: null,
      buildFormat: null,
      commits: 0,
    },
  );
  const outcome = await build(req(), cfg(work), f.deps);
  expect(outcome).toMatchObject({ published: "full", kind: "warm" });
  expect(commands(f.calls)).toEqual([
    "git rev-parse",
    "git fetch",
    "git reset",
    "signatures",
    "build",
  ]);
  const fetch = f.calls[1];
  expect(fetch?.env.GIT_DIR).toBe(join(full, ".git"));
  expect(fetch?.env.GIT_WORK_TREE).toBe(full);
  expect(fetch?.env.GIT_CONFIG_KEY_0).toBe("fetch.writeCommitGraph");
  expect(fetch?.args).toEqual(["fetch", "--quiet", "--prune", "--tags", "origin"]);
  expect(builds(f.calls)[0]?.args.at(-1)).toBe(full);
  expect(builds(f.calls)[0]?.args).toEqual(
    expect.arrayContaining(["--lines-budget", "--after", "--lineage"]),
  );
  expect(f.published).toEqual(["full"]);
});

test("a cold Build of a repository whose Stored Index has lines skips the quick phase, and so does one whose Report has them", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const f = fake(
    () => ok,
    {},
    {
      id: 1,
      lineage: "7",
      kept: true,
      frontier: ["b".repeat(40)],
      lines: true,
      linesLeft: 3,
      head: "b".repeat(40),
      pack: null,
      mark: null,
      buildFormat: null,
      commits: 0,
    },
  );
  expect(await build(req(), cfg(work), f.deps)).toMatchObject({ published: "full", kind: "cold" });
  expect(commands(f.calls).sort()).toEqual([
    "build",
    "git clone",
    "git for-each-ref",
    "signatures",
  ]);
  expect(f.published).toEqual(["full"]);

  const reported = fake();
  await build(
    req({ id: "build-0002", name: "other", repo: "acme/other", hasLines: true }),
    cfg(work),
    reported.deps,
  );
  expect(commands(reported.calls)).not.toContain("git clone blobless");
  expect(reported.published).toEqual(["full"]);
});

async function served(filters: boolean) {
  const base = await mkdtemp(join(tmpdir(), "served-"));
  const origin = join(base, "acme", "rocket.git");
  await mkdir(origin, { recursive: true });
  const git = (dir: string, ...args: string[]) =>
    execFileSync("git", ["-C", dir, ...args], {
      encoding: "utf8",
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_SYSTEM: "/dev/null",
        GIT_AUTHOR_NAME: "A",
        GIT_AUTHOR_EMAIL: "a@x",
        GIT_COMMITTER_NAME: "A",
        GIT_COMMITTER_EMAIL: "a@x",
      },
    });
  git(origin, "init", "--quiet", "-b", "main");
  if (filters)
    for (const key of ["allowFilter", "allowAnySHA1InWant"])
      git(origin, "config", `uploadpack.${key}`, "true");
  const commit = async (text: string, branch = "main") => {
    if (branch !== "main") git(origin, "checkout", "--quiet", "-B", branch);
    await writeFile(join(origin, "a.txt"), text);
    git(origin, "add", ".");
    git(origin, "commit", "--quiet", "-m", text);
    const blob = git(origin, "rev-parse", "HEAD:a.txt").trim();
    if (branch !== "main") git(origin, "checkout", "--quiet", "main");
    return blob;
  };
  const branch = (name: string, commits: number) => {
    const from = `from ${git(origin, "rev-parse", "main").trim()}\n`;
    const said = Array.from(
      { length: commits },
      (_, i) =>
        `commit refs/heads/${name}\ncommitter A <a@x> ${i + 1} +0000\ndata 1\nx\n${i === 0 ? from : ""}M 100644 inline a.txt\ndata ${`${name} ${i}`.length}\n${name} ${i}\n`,
    );
    execFileSync("git", ["-C", origin, "fast-import", "--quiet"], { input: said.join("") });
    return git(origin, "rev-parse", `${name}:a.txt`).trim();
  };
  const old = await commit("one");
  await commit("two");
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const home = repoDir(cfg(work), "acme", "rocket");
  const building = (over: Partial<BuildTarget> = {}, answer?: Parameters<typeof fake>[0]) => {
    const f = fake(answer);
    const engine = f.deps.run;
    f.deps.run = async (cmd, args, env, timeoutMs, opts) => {
      const ran = await engine(cmd === "git" ? "real git" : cmd, args, env, timeoutMs, opts);
      return cmd === "git" ? run(cmd, args, env, timeoutMs, opts) : ran;
    };
    f.deps.prefetch = async () => 0;
    const clones = () =>
      f.calls
        .filter((c) => c.cmd === "real git" && isClone(c))
        .map((c) => c.args.includes("--filter=blob:none"));
    const fetches = () => f.calls.filter((c) => c.cmd === "real git" && isVersions(c)).length;
    const read = () => builds(f.calls).map((c) => c.args.at(-1));
    const done = build(req(over), cfg(work, { gitBase: `file://${base}` }), f.deps);
    return { f, clones, fetches, read, done };
  };
  const holds = (dir: string, blob: string) => {
    try {
      execFileSync("git", ["-C", dir, "cat-file", "-e", blob], {
        env: { ...process.env, GIT_NO_LAZY_FETCH: "1" },
        stdio: "ignore",
      });
      return true;
    } catch {
      return false;
    }
  };
  return { work, home, lean: join(home, "lean"), old, commit, branch, building, holds, git };
}

const LARGE_KB = 100 * 1024;
const given = async (lean: string) =>
  JSON.parse(await readFile(join(lean, ".git", "versions.json"), "utf8")) as {
    all: boolean;
    packs: string[];
  };
const counted = (left: number): LiveIndex => ({
  id: 1,
  lineage: "7",
  kept: true,
  frontier: ["f".repeat(40)],
  lines: true,
  linesLeft: left,
  head: "f".repeat(40),
  pack: "p",
  mark: null,
  buildFormat: null,
  commits: 3,
});

test("a server that ignores the filter sends one clone, which is kept as the full one, and is never asked for a blobless one again", async () => {
  const s = await served(false);
  const cold = s.building();
  expect(await cold.done).toMatchObject({ published: "full", kind: "cold" });
  expect(cold.clones()).toEqual([true]);
  expect(await readdir(s.home)).toEqual(["full"]);
  const full = join(s.home, "full");
  expect(s.holds(full, s.old)).toBe(true);
  expect(s.git(full, "config", "--local", "--list")).not.toMatch(/promisor|partialclone/i);
  expect(
    (await readdir(join(full, ".git", "objects", "pack"))).filter((n) => n.endsWith(".promisor")),
  ).toEqual([]);
  expect(cold.f.published).toEqual(["quick", "full"]);
  expect(
    cold.f.calls.filter((c) => c.cmd === "commitscape").map((c) => [c.args[0], c.args.at(-1)]),
  ).toEqual([
    ["signatures", full],
    ["build", full],
    ["build", full],
  ]);

  const newer = await s.commit("three");
  const lean = s.building({ id: "build-0002", lean: true, hasLines: true });
  expect(await lean.done).toMatchObject({ published: "full", kind: "warm" });
  expect(lean.clones()).toEqual([]);
  expect(s.holds(full, newer)).toBe(true);
});

test("a server that keeps to the filter gives one blobless clone, which its lines are counted from once it was given every file version, until all is counted", async () => {
  const s = await served(true);
  const other = await s.commit("other", "next");
  const cold = s.building();
  expect(await cold.done).toMatchObject({ published: "full", kind: "cold" });
  expect([cold.clones(), cold.fetches()]).toEqual([[true], 1]);
  expect(cold.read()).toEqual([s.lean, s.lean]);
  expect(await readdir(s.home)).toEqual(["lean"]);
  const head = s.git(s.lean, "rev-parse", "HEAD:a.txt").trim();
  expect([head, s.old, other].map((blob) => s.holds(s.lean, blob))).toEqual([true, true, true]);
  const { all, packs } = await given(s.lean);
  expect([all, packs.length]).toEqual([true, 1]);

  const ready = s.building({ id: "build-0002", lean: true, hasLines: true });
  expect(await ready.done).toMatchObject({ published: "full", kind: "warm" });
  expect([ready.clones(), ready.fetches(), ready.read()]).toEqual([[], 0, [s.lean]]);
  expect([head, s.old].map((blob) => s.holds(s.lean, blob))).toEqual([true, false]);
  expect(existsSync(join(s.lean, ".git", "versions.json"))).toBe(false);
});

test("a large repository's other branches wait for the quiet Build that counts them, and a Build before it reads the clone it has", async () => {
  const s = await served(true);
  const other = s.branch("next", 1001);
  const cold = s.building({ sizeKb: LARGE_KB });
  expect(await cold.done).toMatchObject({ published: "full", kind: "cold" });
  expect([cold.clones(), cold.fetches(), cold.read()]).toEqual([[true], 1, [s.lean, s.lean]]);
  expect((await readdir(s.home)).sort()).toEqual(["lean", "versions"]);
  expect([s.old, other].map((blob) => s.holds(s.lean, blob))).toEqual([true, false]);
  expect((await given(s.lean)).all).toBe(false);

  const soon = s.building({ id: "build-0002", sizeKb: LARGE_KB, hasLines: true });
  soon.f.index.live = counted(1);
  expect(await soon.done).toMatchObject({ published: "full", kind: "warm" });
  expect([soon.clones(), soon.fetches(), soon.read()]).toEqual([[], 0, [s.lean]]);

  const half = s.building({ id: "build-0003", sizeKb: LARGE_KB, hasLines: true, more: true });
  half.f.index.live = { ...counted(9), lines: false };
  expect(await half.done).toMatchObject({ published: "full" });
  expect([half.clones(), half.fetches(), half.read()]).toEqual([[], 0, [s.lean]]);
  expect(s.holds(s.lean, other)).toBe(false);

  const newer = await s.commit("three");
  const quiet = s.building({ id: "build-0004", sizeKb: LARGE_KB, hasLines: true, more: true });
  quiet.f.index.live = counted(1);
  expect(await quiet.done).toMatchObject({ published: "full" });
  expect([quiet.clones(), quiet.fetches(), quiet.read()]).toEqual([[], 1, [s.lean]]);
  expect([s.old, newer, other].map((blob) => s.holds(s.lean, blob))).toEqual([true, true, true]);
  expect(await readdir(s.home)).toEqual(["lean"]);
  const { all, packs } = await given(s.lean);
  expect([all, packs.length]).toEqual([true, 2]);

  const ready = s.building({
    id: "build-0005",
    sizeKb: LARGE_KB,
    hasLines: true,
    lean: true,
  });
  expect(await ready.done).toMatchObject({ published: "full" });
  expect([s.old, other].map((blob) => s.holds(s.lean, blob))).toEqual([false, false]);
  expect(await readdir(s.home)).toEqual(["lean"]);
});

test("a large repository with few commits on its other branches only is given what they changed at once", async () => {
  const s = await served(true);
  const other = await s.commit("other", "next");
  const cold = s.building({ sizeKb: LARGE_KB });
  expect(await cold.done).toMatchObject({ published: "full", kind: "cold" });
  expect([cold.clones(), cold.fetches()]).toEqual([[true], 1]);
  expect([s.old, other].map((blob) => s.holds(s.lean, blob))).toEqual([true, true]);
  const { all, packs } = await given(s.lean);
  expect([all, packs.length]).toEqual([true, 1]);
});

test("a push before HEAD's files were cloned leaves no commit in the blobless clone whose history it lacks", async () => {
  const s = await served(true);
  const cold = s.building({}, async (c) => {
    if (isShallow(c)) {
      for (let i = 0; i < 100 && !existsSync(join(s.lean, ".git")); i++) await pause(50);
      await s.commit("three");
    }
    return ok;
  });
  expect(await cold.done).toMatchObject({ published: "full", kind: "cold" });
  const ready = s.building({ id: "build-0002", lean: true, hasLines: true });
  expect(await ready.done).toMatchObject({ published: "full", kind: "warm" });
  const log = execFileSync("git", ["-C", s.lean, "log", "--format=%s"], {
    encoding: "utf8",
    env: { ...process.env, GIT_NO_LAZY_FETCH: "1" },
  });
  expect(log.trim().split("\n")).toEqual(["three", "two", "one"]);
});

test("a push between the clone and its file versions leaves the Build at the head it began with, and the packs that hold the push stay", async () => {
  const s = await served(true);
  const other = s.branch("next", 1001);
  let newer = "";
  const cold = s.building({ sizeKb: LARGE_KB }, async (c) => {
    if (isVersions(c) && !newer) newer = await s.commit("three");
    return ok;
  });
  expect(await cold.done).toMatchObject({ published: "full", kind: "cold" });
  expect(s.git(s.lean, "log", "-1", "--format=%s").trim()).toBe("two");
  expect([s.old, newer].map((blob) => s.holds(s.lean, blob))).toEqual([true, true]);
  expect(await given(s.lean)).toEqual({ all: false, packs: [] });

  const quiet = s.building({ id: "build-0002", sizeKb: LARGE_KB, hasLines: true, more: true });
  quiet.f.index.live = counted(1);
  expect(await quiet.done).toMatchObject({ published: "full" });
  expect(s.holds(s.lean, other)).toBe(true);
  expect(await given(s.lean)).toEqual({ all: true, packs: [] });

  const ready = s.building({ id: "build-0003", lean: true, hasLines: true });
  expect(await ready.done).toMatchObject({ published: "full", kind: "warm" });
  expect(s.git(s.lean, "log", "-1", "--format=%s").trim()).toBe("three");
  expect(s.holds(s.lean, s.old)).toBe(true);
});

test("a Build asks for the logins of the authors of new commits git tells of while the engine walks the history, and then for what the engine says", async () => {
  const s = await served(true);
  const order: string[] = [];
  const asked: string[][] = [];
  const building = (over: Partial<BuildTarget>) => {
    const b = s.building(over, async (c) => {
      if (c.args[0] !== "signatures") return ok;
      await pause(400);
      order.push("walked");
      return ok;
    });
    b.f.deps.accounts = async (list) => {
      asked.push(list.map((x) => `${x.email} ${x.commits}`));
      order.push("asked");
      return Object.fromEntries(list.map((x) => [x.email, "ada"]));
    };
    return b;
  };
  expect(await building({}).done).toMatchObject({ published: "full" });
  expect(order).toEqual(["asked", "walked", "asked"]);
  expect(asked).toEqual([["a@x 2"], ["ada@example.com 3"]]);

  const head = s.git(s.lean, "rev-parse", "HEAD").trim();
  await s.commit("three");
  const warm = building({ id: "build-0002", hasLines: true });
  warm.f.deps.index.live = async () => ({
    id: 1,
    lineage: "one",
    kept: false,
    frontier: [head],
    lines: true,
    linesLeft: 0,
    head,
    pack: null,
    mark: null,
    buildFormat: null,
    commits: 2,
  });
  expect(await warm.done).toMatchObject({ published: "full", kind: "warm" });
  expect(asked.slice(2)).toEqual([["a@x 1"], ["ada@example.com 3"]]);
});

test("a Build that died before its clone was given the file versions is gone on from: the clone it kept is used", async () => {
  const s = await served(true);
  await s.building().done;
  await rm(join(s.lean, ".git", "versions.json"));
  const newer = await s.commit("three");
  const again = s.building({ id: "build-0002" });
  expect(await again.done).toMatchObject({ published: "full", kind: "cold" });
  expect([again.clones(), again.fetches()]).toEqual([[], 1]);
  expect(await readdir(s.home)).toEqual(["lean"]);
  expect(s.holds(s.lean, newer)).toBe(true);
  expect((await given(s.lean)).all).toBe(true);
});

test("the file versions are asked for once the quick clone's bytes are in, while git still works on them", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const order: string[] = [];
  const f = fake(async (c) => {
    if (!isClone(c) && !isVersions(c)) return ok;
    const name = isClone(c) ? "clone" : "versions";
    order.push(`${name} starts`);
    c.opts.onStderr?.("Receiving objects:  99% (99/100)\rReceiving obj");
    c.opts.onStderr?.("ects: 100% (100/100), done.\nResolving deltas:   0% (0/9)");
    await pause(name === "clone" ? 100 : 200);
    order.push(`${name} ends`);
    return ok;
  });
  expect(await build(req(), cfg(work), f.deps)).toMatchObject({ published: "full" });
  expect(order).toEqual(["clone starts", "versions starts", "clone ends", "versions ends"]);
  expect(f.calls.filter((c) => isClone(c) || isVersions(c)).map((c) => c.opts.nice)).toEqual([
    undefined,
    15,
  ]);
  expect(f.published).toEqual(["quick", "full"]);
});

test("file versions that could not be fetched leave the quick Report published, and the Build says why", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const f = fake((c) =>
    isVersions(c)
      ? { code: 128, stderr: "fatal: remote error: filter not supported", timedOut: false }
      : ok,
  );
  expect(await build(req(), cfg(work), f.deps)).toMatchObject({
    published: "quick",
    failure: { reason: "error", detail: "fatal: remote error: filter not supported" },
  });
  expect(f.published).toEqual(["quick"]);
});

test("two Builds of one repository run one after the other, and what one makes of its pack ends before its folder goes", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const order: string[] = [];
  const one = (id: string) => {
    const f = fake();
    f.deps.written = async ({ phase, dir }) => {
      await pause(40);
      order.push(`${id} ${phase} ${existsSync(join(dir, "pack.bin")) ? "drawn" : "lost"}`);
    };
    f.deps.index.load = async () => {
      throw new Error("COPY failed");
    };
    return build(req({ id }), cfg(work), f.deps).then(() => order.push(`${id} ends`));
  };
  await Promise.all([one("build-0001"), one("build-0002")]);
  expect(order.indexOf("build-0001 ends")).toBeLessThan(
    order.findIndex((o) => o.startsWith("build-0002")),
  );
  expect(order.filter((o) => o.includes("lost"))).toEqual([]);
  expect(order.filter((o) => o.includes("drawn")).length).toBeGreaterThan(1);
});

test("a fork's Build does not wait for its parent's to end", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const parent = join(cacheDir(cfg(work), "upstream", "rocket"), "key-0123");
  await mkdir(parent, { recursive: true });
  await writeFile(join(parent, "lines"), "commitscape lines 1\n");
  let end = () => {};
  const held = holdingRepo(
    repoDir(cfg(work), "upstream", "rocket"),
    () => new Promise<void>((r) => (end = r)),
  );
  const f = fake();
  await build(req({ forkOf: "upstream/rocket" }), cfg(work), f.deps);
  expect(flagOf(builds(f.calls).at(-1)?.args ?? [], "--lines-from")).toBeTruthy();
  end();
  await held;
});

test("git data is read from the kept clone beside a first Build's line pass and after a warm Build's Report, and its failure leaves the Build published", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  let gitStarted = false;
  let builtAfterGit = false;
  const f = fake(async (c) => {
    if (c.args[0] === "build" && !c.args.includes("--no-lines")) {
      await pause(100);
      builtAfterGit = gitStarted;
    }
    return ok;
  });
  const dirs: string[] = [];
  const outcome = await build(req(), cfg(work), {
    ...f.deps,
    git: async (dir) => {
      gitStarted = true;
      dirs.push(dir);
      await pause(50);
    },
  });
  expect(outcome).toMatchObject({ published: "full" });
  expect(dirs).toEqual([join(work, "repos", "acme", "rocket", "lean")]);
  expect(builtAfterGit).toBe(true);

  const broken = fake();
  const logged: string[] = [];
  const failed = await build(req({ id: "build-0002" }), cfg(work), {
    ...broken.deps,
    log: (line) => void logged.push(line),
    git: async () => {
      throw new Error("git is gone");
    },
  });
  expect(failed).toMatchObject({ published: "full" });
  expect(logged).toContain("git data of acme/rocket: git is gone");

  const warm = fake();
  let before: string[] = [];
  await build(req({ id: "build-0004" }), cfg(work), {
    ...warm.deps,
    git: async () => void (before = [...warm.published]),
  });
  expect(before).toEqual(["full"]);

  const more = fake();
  let ran = false;
  await build(req({ id: "build-0003", more: true }), cfg(work), {
    ...more.deps,
    git: async () => void (ran = true),
  });
  expect(ran).toBe(false);
});

test("the full build's line pass stops at the lines budget and says how many commits are left", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const f = fake(() => ok, { left: 40 });
  const outcome = await build(req(), cfg(work, { linesBudget: 30 }), f.deps);
  expect(flagOf(builds(f.calls).at(-1)?.args ?? [], "--lines-budget")).toBe("30");
  expect(outcome.made).toMatchObject({
    phase: "full",
    manifest: { lines_left: 40, lines_mainline: true, lines: false },
  });
});

test("a quiet Build counting the lines left gets the longer budget, within the engine's time limit, so it publishes once", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const asked = async (over: Partial<Config>) => {
    const f = fake(() => ok);
    await build(req({ more: true }), cfg(work, { linesBudget: 30, ...over }), f.deps);
    return flagOf(builds(f.calls).at(-1)?.args ?? [], "--lines-budget");
  };
  expect(await asked({ moreLinesBudget: 600, timeLimit: 900 })).toBe("600");
  expect(await asked({ moreLinesBudget: 600, timeLimit: 300 })).toBe("180");
  expect(await asked({ moreLinesBudget: 600, timeLimit: 60 })).toBe("30");
});

test("a full build past its time leaves the quick one published, to be gone on from in the next attempt", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const slow = (c: Call): Ran =>
    c.args[0] === "build" && !c.args.includes("--no-lines")
      ? { code: null, stderr: "", timedOut: true }
      : ok;
  const f = fake(slow);
  const outcome = await build(req(), cfg(work, { timeLimit: 5, cloneLimit: 50 }), f.deps);
  expect(outcome).toMatchObject({
    published: "quick",
    failure: { reason: "timed_out", detail: "5 s" },
    resumable: true,
  });
  const clone = f.calls.find((c) => c.cmd === "git");
  expect(clone?.timeoutMs).toBeLessThanOrEqual(50_000);
  expect(clone?.timeoutMs).toBeGreaterThan(40_000);
  expect(builds(f.calls)[0]?.timeoutMs).toBe(5000);

  const last = fake(slow);
  expect(
    await build(req({ attempt: BUILD_ATTEMPTS }), cfg(work, { timeLimit: 5 }), last.deps),
  ).toMatchObject({
    published: null,
    failure: { reason: "timed_out", detail: "40 s" },
    resumable: false,
  });
  expect(commands(last.calls)).not.toContain("git clone blobless");
  expect([1, 2, 3, 4, 9].map((a) => timeLimitOf(cfg(work, { timeLimit: 900 }), a))).toEqual([
    900, 1800, 3600, 7200, 7200,
  ]);
  expect([1, 2].map((a) => cloneLimitOf(cfg(work, { cloneLimit: 1800 }), a))).toEqual([1800, 3600]);
});

test("a load that fails ends the phase, and the Build says why", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const f = fake();
  f.deps.index.load = async () => {
    throw new Error("COPY failed");
  };
  expect(await build(req(), cfg(work), f.deps)).toMatchObject({
    published: null,
    failure: { reason: "error", detail: "COPY failed" },
  });
  expect(f.published).toEqual([]);
});

test("a missing repository says not found, and one whose quick clone fails is still read in full", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const missing = fake((c) =>
    c.cmd === "git" ? { code: 128, stderr: "remote: Repository not found.", timedOut: false } : ok,
  );
  expect(await build(req(), cfg(work), missing.deps)).toMatchObject({
    published: null,
    failure: { reason: "not_found" },
  });
  expect(commands(missing.calls).filter((c) => !c.startsWith("git"))).toEqual([]);

  const flaky = fake((c) =>
    c.args.includes("--filter=blob:none")
      ? { code: 128, stderr: "fatal: early EOF", timedOut: false }
      : ok,
  );
  expect(await build(req({ id: "build-0002" }), cfg(work), flaky.deps)).toMatchObject({
    published: "full",
  });
  expect(flaky.published).toEqual(["full"]);
  expect(flaky.calls.find((c) => c.args[0] === "signatures")?.args.at(-1)).toBe(
    join(work, "repos", "acme", "rocket", "full"),
  );
});

test("without signatures the builds run without accounts", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const f = fake((c) =>
    c.args[0] === "signatures" ? { code: 2, stderr: "unknown command", timedOut: false } : ok,
  );
  expect(await build(req(), cfg(work), f.deps)).toMatchObject({ published: "full" });
  expect(builds(f.calls).every((c) => !c.args.includes("--accounts"))).toBe(true);
});

test("emails exist only while the Build runs: the signatures and accounts files go with its scratch folder", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const left: string[][] = [];
  const f = fake(async (c) => {
    if (c.args[0] === "build") left.push(await readdir(join(work, "jobs", "build-0001")));
    return ok;
  });
  await build(req(), cfg(work), f.deps);
  expect(left[0]).toContain("accounts.json");
  expect(left[0]).not.toContain("signatures.json");
  expect(existsSync(join(work, "jobs", "build-0001"))).toBe(false);
});

test("a Connected Repository is cloned with its token in git's environment only, and its folder is deleted unless a next attempt goes on from it", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const f = fake();
  await build(req({ private: true, token: "ghs_abc" }), cfg(work), f.deps);
  const clone = f.calls.find((c) => c.cmd === "git");
  const header =
    Object.entries(clone?.env ?? {}).find(
      ([, v]) => v === "http.https://github.com/.extraheader",
    )?.[0] ?? "";
  expect(header).toMatch(/^GIT_CONFIG_KEY_\d$/);
  const value = clone?.env[header.replace("KEY", "VALUE")] ?? "";
  expect(Buffer.from(value.replace("AUTHORIZATION: basic ", ""), "base64").toString()).toBe(
    "x-access-token:ghs_abc",
  );
  expect(clone?.env.GIT_CONFIG_COUNT).toBe("6");
  expect(f.calls.every((c) => !c.args.join(" ").includes("ghs_abc"))).toBe(true);
  expect(builds(f.calls).at(-1)?.args.at(-1)).toBe(join(work, "private", "build-0001", "lean"));
  expect(await readdir(join(work, "private"))).toEqual([]);

  const slow = fake((c) =>
    c.args[0] === "build" && !c.args.includes("--no-lines")
      ? { code: null, stderr: "", timedOut: true }
      : ok,
  );
  await build(req({ private: true, token: "ghs_abc" }), cfg(work), slow.deps);
  expect(await readdir(join(work, "private"))).toEqual(["build-0001"]);
  await build(
    req({ private: true, token: "ghs_abc", attempt: BUILD_ATTEMPTS }),
    cfg(work),
    slow.deps,
  );
  expect(await readdir(join(work, "private"))).toEqual([]);
});

test("a size limit refuses only when set, and a name that could be read as a flag never reaches a command", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const f = fake();
  expect(
    await build(req({ sizeKb: 4000 * 1024 }), cfg(work, { maxMb: 3000 }), f.deps),
  ).toMatchObject({ published: null, failure: { reason: "too_big", detail: "4000 MB" } });
  expect(await build(req({ owner: "-o" }), cfg(work), f.deps)).toMatchObject({
    failure: { reason: "not_found" },
  });
  expect(await build(req({ name: ".." }), cfg(work), f.deps)).toMatchObject({
    failure: { reason: "not_found" },
  });
  expect(f.calls).toEqual([]);
});

test("a clone is made whole beside its folder and moved in, given a commit-graph, brought up to date after, and a failed one leaves nothing", async () => {
  const root = await mkdtemp(join(tmpdir(), "clone-"));
  const origin = join(root, "origin");
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: origin,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "A",
        GIT_AUTHOR_EMAIL: "a@x",
        GIT_COMMITTER_NAME: "A",
        GIT_COMMITTER_EMAIL: "a@x",
      },
    });
  await mkdir(origin);
  git("init", "--quiet", "-b", "main");
  await writeFile(join(origin, "a.txt"), "one");
  git("add", ".");
  git("commit", "--quiet", "-m", "one");
  const dir = join(root, "repos", "acme", "rocket", "full");
  const how = {
    url: `file://${origin}`,
    dir,
    blobless: false,
    env: gitEnv(null),
    timeoutMs: 30_000,
  };
  expect(await ensureClone(run, how)).toMatchObject({ ok: true, fresh: true });
  expect(await readFile(join(dir, "a.txt"), "utf8")).toBe("one");
  await writeGraph(run, dir, how.env, how.timeoutMs);
  expect(
    existsSync(join(dir, ".git", "objects", "info", "commit-graph")) ||
      existsSync(join(dir, ".git", "objects", "info", "commit-graphs")),
  ).toBe(true);
  await writeFile(join(origin, "a.txt"), "two");
  git("commit", "--quiet", "-am", "two");
  expect(await ensureClone(run, how)).toMatchObject({ ok: true, fresh: false });
  expect(await readFile(join(dir, "a.txt"), "utf8")).toBe("two");
  const gone = join(root, "repos", "acme", "gone", "full");
  expect(
    await ensureClone(run, { ...how, url: `file://${root}/nothing`, dir: gone }),
  ).toMatchObject({ ok: false });
  expect(await readdir(join(root, "repos", "acme"))).toEqual(["gone", "rocket"]);
  expect(await readdir(join(root, "repos", "acme", "gone"))).toEqual([]);
});

test("commands see none of the Builder's secrets", async () => {
  process.env.DATABASE_URL = "postgres://u:a-secret@db/x";
  process.env.S3_SECRET_ACCESS_KEY = "s3-secret";
  process.env.GITHUB_APP_PRIVATE_KEY = "app-secret";
  process.env.GITHUB_TOKEN = "ghp_secret";
  process.env.SENTRY_DSN = "https://sentry-secret@example.com/1";
  process.env.POSTHOG_KEY = "phc_secret";
  process.env.COMMITSCAPE_SETTING = "kept";
  try {
    const ran = await run("sh", ["-c", "env"], { GIT_TERMINAL_PROMPT: "0" }, 5000);
    expect(ran.stdout).toContain("GIT_TERMINAL_PROMPT=0");
    expect(ran.stdout).toContain("PATH=");
    expect(ran.stdout).toContain("COMMITSCAPE_SETTING=kept");
    for (const secret of [
      "a-secret",
      "s3-secret",
      "app-secret",
      "ghp_secret",
      "sentry-secret",
      "phc_secret",
    ])
      expect(ran.stdout).not.toContain(secret);
  } finally {
    for (const k of [
      "DATABASE_URL",
      "S3_SECRET_ACCESS_KEY",
      "GITHUB_APP_PRIVATE_KEY",
      "GITHUB_TOKEN",
      "SENTRY_DSN",
      "POSTHOG_KEY",
      "COMMITSCAPE_SETTING",
    ])
      delete process.env[k];
  }
});

test("a command runs at the priority it is given and reads what it is handed", async () => {
  const niced = await run("sh", ["-c", "sleep 0.3; cut -d' ' -f19 /proc/$$/stat"], {}, 5000, {
    nice: 7,
  });
  expect(niced.stdout?.trim()).toBe("7");
  const fed = await run("cat", [], {}, 5000, { input: "abc\n" });
  expect(fed.stdout).toBe("abc\n");
});

test("the engine's timing events are read one line each, and a line that is not one is left out", async () => {
  const dir = await mkdtemp(join(tmpdir(), "events-"));
  const file = join(dir, "events");
  await writeFile(
    file,
    `${JSON.stringify({ span: "load", start_ms: 1, end_ms: 5, fields: { commits: 3 } })}\nnot json\n${JSON.stringify({ span: "pack", start_ms: 6, end_ms: 7 })}\n`,
  );
  expect(await readEvents(file)).toEqual([
    { span: "load", start_ms: 1, end_ms: 5, fields: { commits: 3 } },
    { span: "pack", start_ms: 6, end_ms: 7, fields: {} },
  ]);
  expect(await readEvents(join(dir, "none"))).toEqual([]);
});

test("the least recently used repository folders go first when the disk budget is passed", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  for (const [name, at] of [
    ["old", 1000],
    ["mid", 2000],
    ["new", 3000],
  ] as const) {
    const dir = join(work, "repos", "acme", name);
    await mkdir(join(dir, "full"), { recursive: true });
    await writeFile(join(dir, "full", "pack"), Buffer.alloc(1000));
    await utimes(dir, at, at);
  }
  expect(await prune(work, 2500)).toEqual([join(work, "repos", "acme", "old")]);
  expect(await prune(work, 5000)).toEqual([]);
  expect(await prune(work, 1500, [join(work, "repos", "acme", "mid")])).toEqual([
    join(work, "repos", "acme", "new"),
  ]);
});

test("a Build writes a pack of format 2 to 5 while the engine service reads no newer one", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const formats = async (format: number | undefined) => {
    const f = fake();
    if (format) f.deps.packFormat = async () => format;
    await build(req(), cfg(work), f.deps);
    return builds(f.calls).map((c) => flagOf(c.args, "--pack-format") ?? null);
  };
  expect((await formats(2)).every((f) => f === "2")).toBe(true);
  expect((await formats(3)).every((f) => f === "3")).toBe(true);
  expect((await formats(4)).every((f) => f === "4")).toBe(true);
  expect((await formats(5)).every((f) => f === "5")).toBe(true);
  expect((await formats(6)).every((f) => f === null)).toBe(true);
  expect((await formats(undefined)).every((f) => f === null)).toBe(true);
});

test("a cold Build keeps its quick blobless clone as the repository's lean clone instead of cloning again later; a private one keeps nothing", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const f = fake();
  await build(req(), cfg(work), f.deps);
  expect(existsSync(join(repoDir(cfg(work), "acme", "rocket"), "lean", ".git"))).toBe(true);
  expect(existsSync(join(work, "jobs", "build-0001"))).toBe(false);
  const again = fake();
  await build(req({ id: "build-0002", lean: true }), cfg(work), again.deps);
  expect(
    again.calls.filter((c) => c.cmd === "git" && c.args[0] === "clone").map((c) => c.args.at(-1)),
  ).toEqual([]);
  const secret = fake();
  await build(
    req({ id: "build-0003", repo: "acme/secret", name: "secret", private: true }),
    cfg(work),
    secret.deps,
  );
  expect(existsSync(join(repoDir(cfg(work), "acme", "secret"), "lean"))).toBe(false);
});

test("a Build whose cache has no column file for its generation yet asks the memory gate for what writing it takes", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const cache = join(cacheDir(cfg(work), "acme", "rocket"), "key-0123");
  await mkdir(cache, { recursive: true });
  await writeFile(join(cache, "index.current"), "00000000000000aa\n");
  const sized = { commits: 1_500_000, sizeKb: 10 * 1024 };
  const asked = async (live: LiveIndex | null) => {
    const f = fake(() => ok, {}, live);
    await build(req(), cfg(work), f.deps);
    return builds(f.calls).map((c) => c.opts.memoryMb);
  };
  const live = {
    id: 1,
    lineage: "7",
    kept: true,
    frontier: ["a".repeat(40)],
    lines: true,
    linesLeft: 0,
    head: "a".repeat(40),
    pack: "p",
    mark: null,
    buildFormat: 2,
    commits: 1_500_000,
  };
  expect(await asked(live)).toContain(peakMb("columns", sized));
  await writeFile(join(cache, "00000000000000aa.cols"), "");
  expect(await asked(live)).not.toContain(peakMb("columns", sized));
  expect(peakMb("columns", sized)).toBeGreaterThanOrEqual(498);
});

test("the first Build of a repository asks the memory gate for what reading its whole history takes, its signatures run too", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const cache = join(cacheDir(cfg(work), "acme", "rocket"), "key-0123");
  await mkdir(cache, { recursive: true });
  await writeFile(join(cache, "index.current"), "00000000000000aa\n");
  await writeFile(join(cache, "00000000000000aa.cols"), "");
  const f = fake();
  await build(req(), cfg(work), f.deps);
  const cold = peakMb("cold", { commits: 0, sizeKb: 10 * 1024 });
  const signed = f.calls.find((c) => c.args[0] === "signatures");
  expect(signed?.opts.memoryMb).toBe(cold);
  expect(builds(f.calls)[0]?.opts.memoryMb).toBe(cold);
});

test("a repository a job holds is never pruned, its clone or its cache, and two prunes at once each keep their own record of sizes", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  for (const folder of ["repos", "caches"]) {
    for (const name of ["held", "free"]) {
      const dir = join(work, folder, "acme", name);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, "x"), Buffer.alloc(1000));
      await utimes(dir, 1000, 1000);
    }
  }
  let release = () => {};
  const holding = holdingRepo(
    join(work, "repos", "acme", "held"),
    () => new Promise<void>((r) => (release = r)),
  );
  expect(await Promise.all([prune(work, 1e9), prune(work, 1e9, [], "caches")])).toEqual([[], []]);
  expect((await readdir(work)).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  expect(await prune(work, 0)).toEqual([join(work, "repos", "acme", "free")]);
  expect(await prune(work, 0, [], "caches")).toEqual([join(work, "caches", "acme", "free")]);
  release();
  await holding;
  expect(await prune(work, 0)).toEqual([join(work, "repos", "acme", "held")]);
  expect(JSON.parse(await readFile(join(work, "sizes.json"), "utf8"))).toBeTypeOf("object");
});

test("a cache unused for longer than the days a State is kept on disk goes even within the budget, unless a Build still needs it", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const day = 86_400;
  const at = Date.now() / 1000;
  for (const [name, age] of [
    ["stale", 8],
    ["kept", 8],
    ["fresh", 1],
  ] as const) {
    const dir = join(work, "caches", "acme", name);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "index.current"), "x");
    await utimes(dir, at - age * day, at - age * day);
  }
  expect(
    await prune(work, 1e12, [join(work, "caches", "acme", "kept")], "caches", 7 * day * 1000),
  ).toEqual([join(work, "caches", "acme", "stale")]);
  expect(await prune(work, 1e12, [], "caches")).toEqual([]);
});

test("a kept folder is measured again only once it was used after it was last measured", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const dir = join(work, "repos", "acme", "rocket");
  await mkdir(join(dir, "full"), { recursive: true });
  await writeFile(join(dir, "full", "pack"), Buffer.alloc(1000));
  await utimes(dir, 1000, 1000);
  expect(await prune(work, 5000)).toEqual([]);
  await writeFile(join(dir, "full", "pack"), Buffer.alloc(9000));
  await utimes(dir, 1000, 1000);
  expect(await prune(work, 5000)).toEqual([]);
  await utimes(dir, 2000, 2000);
  expect(await prune(work, 5000)).toEqual([dir]);
});

test("a public repository's cache lives apart from its clone, moved out of the clone's folder where older Builders kept it", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const cfg = { work } as Config;
  const old = join(repoDir(cfg, "acme", "rocket"), "cache");
  await mkdir(old, { recursive: true });
  await writeFile(join(old, "index.bin"), "kept");
  await mkdir(join(repoDir(cfg, "acme", "rocket"), "full"), { recursive: true });
  await writeFile(join(repoDir(cfg, "acme", "rocket"), "full", "pack"), Buffer.alloc(1000));
  const dir = await cacheFor(cfg, {
    isPrivate: false,
    owner: "acme",
    name: "rocket",
    home: repoDir(cfg, "acme", "rocket"),
  });
  expect(dir).toBe(cacheDir(cfg, "acme", "rocket"));
  expect(await readFile(join(dir, "index.bin"), "utf8")).toBe("kept");
  expect(existsSync(old)).toBe(false);
  expect(await prune(work, 0)).toEqual([repoDir(cfg, "acme", "rocket")]);
  expect(await readFile(join(dir, "index.bin"), "utf8")).toBe("kept");
  expect(
    await cacheFor(cfg, {
      isPrivate: false,
      owner: "acme",
      name: "fresh",
      home: repoDir(cfg, "acme", "fresh"),
    }),
  ).toBe(cacheDir(cfg, "acme", "fresh"));
});

test("a private repository's cache stays in the folder its job deletes", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  const home = join(work, "private", "job-1");
  expect(
    await cacheFor({ work } as Config, { isPrivate: true, owner: "acme", name: "secret", home }),
  ).toBe(join(home, "cache"));
  expect(existsSync(join(work, "caches"))).toBe(false);
});

test("caches are pruned on their own budget, least recently used first", async () => {
  const work = await mkdtemp(join(tmpdir(), "builder-"));
  for (const [name, at] of [
    ["old", 1000],
    ["new", 3000],
  ] as const) {
    const dir = join(work, "caches", "acme", name);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "index.bin"), Buffer.alloc(1000));
    await utimes(dir, at, at);
  }
  expect(await prune(work, 1500, [], "caches")).toEqual([join(work, "caches", "acme", "old")]);
  expect(await readdir(join(work, "caches", "acme"))).toEqual(["new"]);
});

test("a command's output is kept up to a megabyte, or as much as the caller asks for", async () => {
  const big = ["-c", "head -c 3000000 /dev/zero | tr '\\0' a"];
  const kept = await run("sh", big, {}, 10_000);
  expect(kept.stdout?.length).toBeGreaterThanOrEqual(1_000_000);
  expect(kept.stdout?.length).toBeLessThan(3_000_000);
  expect((await run("sh", big, {}, 10_000, { maxStdout: 4_000_000 })).stdout?.length).toBe(
    3_000_000,
  );
});

test("a command past its time is stopped with everything it started", async () => {
  const started = Date.now();
  const ran = await run("sh", ["-c", "sleep 30 & sleep 30"], {}, 300);
  expect(ran.timedOut).toBe(true);
  expect(Date.now() - started).toBeLessThan(5000);
});

test("the seed list is the most starred per language, each once", async () => {
  const { seedList } = await import("./seeds");
  const asked: string[] = [];
  const fetcher = (async (url: string) => {
    asked.push(decodeURIComponent(url));
    const both = [
      { id: 1, full_name: "a/one", stargazers_count: 900, size: 10 },
      { full_name: "b/two", stargazers_count: 500, size: 20 },
    ];
    return new Response(JSON.stringify({ items: url.includes("Rust") ? both : both.slice(0, 1) }));
  }) as unknown as typeof fetch;
  const list = await seedList(
    { languages: ["Rust", "Go"], perLanguage: 2, budget: 5, api: "http://gh", token: undefined },
    fetcher,
  );
  expect(list).toEqual([
    { owner: "a", name: "one", language: "Rust", stars: 900, sizeKb: 10, githubId: 1 },
    { owner: "b", name: "two", language: "Rust", stars: 500, sizeKb: 20 },
  ]);
  expect(asked[0]).toContain(
    'q=language:"Rust" archived:false fork:false&sort=stars&order=desc&per_page=2',
  );
});
