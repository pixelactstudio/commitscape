import { readFileSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { peakMb } from "./admission";
import { givePacks, packsIn, PACK_PARTS } from "./aside";
import { failure, inClone, missingIn, tipsOf, type Cloned } from "./clone";
import { git, type Git } from "./gitdata/exec";
import type { RunOptions, Runner } from "./run";

const ZERO = /^0+$/;
const FETCHED_AT_ONCE = 20_000;
const PATHS_AT_ONCE = 500;

export const blobOf = (mode: string, oid: string) =>
  mode !== "160000" && mode !== "000000" && !ZERO.test(oid) ? oid : null;

/** Runs git in a clone and hands over what it prints line by line, as it comes; throws when it failed or ran out of time. */
export async function eachLine(
  g: Git,
  args: string[],
  onLine: (line: string) => void,
  opts: { input?: string; separator?: string } = {},
): Promise<void> {
  const separator = opts.separator ?? "\n";
  const decoder = new StringDecoder("utf8");
  let rest = "";
  const take = (text: string) => {
    const parts = (rest + text).split(separator);
    rest = parts.pop() ?? "";
    for (const part of parts) if (part) onLine(part);
  };
  const ran = await git(g, args, {
    ...(opts.input === undefined ? {} : { input: opts.input }),
    onData: (d) => take(decoder.write(d)),
  });
  take(decoder.end());
  if (rest) onLine(rest);
  if (ran.code !== 0 || ran.timedOut)
    throw new Error(
      `git ${args[0]} failed${ran.timedOut ? ": out of time" : `: ${ran.err.trim().split("\n").at(-1) ?? ""}`}`,
    );
}

async function lines(g: Git, args: string[], input?: string): Promise<string[]> {
  const out: string[] = [];
  await eachLine(g, args, (l) => out.push(l), input === undefined ? {} : { input });
  return out;
}

/** Which of `oids` the clone does not hold, asked without fetching any. */
export async function missingBlobs(g: Git, oids: string[]): Promise<string[]> {
  if (oids.length === 0) return [];
  const missing: string[] = [];
  await eachLine(
    { ...g, env: { ...g.env, GIT_NO_LAZY_FETCH: "1" } },
    ["cat-file", "--batch-check=%(objectname) %(objecttype)"],
    (l) => l.endsWith(" missing") && missing.push(l.slice(0, -" missing".length)),
    { input: `${oids.join("\n")}\n` },
  );
  return missing;
}

/** The file versions a Build of a blobless clone reads that it does not hold: every file at HEAD, which the head pass reads, and both sides of each file the commits since `frontier` changed, which the line pass reads, leaving out commits that change more than twice `bulkFiles` paths. Those are Bulk Commits, never counted: without renames paired, a commit of `bulkFiles` changes shows at most twice as many paths. */
export async function neededBlobs(
  g: Git,
  frontier: string[],
  bulkFiles: number,
): Promise<string[]> {
  const bulk = 2 * bulkFiles;
  const wanted = new Set<string>();
  await eachLine(g, ["ls-tree", "-r", "--full-tree", "HEAD"], (l) => {
    const [mode = "", , oid = ""] = l.split("\t")[0]?.split(" ") ?? [];
    const blob = blobOf(mode, oid);
    if (blob) wanted.add(blob);
  });
  const commits = await lines(
    g,
    ["rev-list", "--no-merges", "--all", "--stdin"],
    frontier.map((f) => `^${f}\n`).join(""),
  );
  let current: string[] = [];
  const settle = () => {
    if (current.length <= bulk) for (const b of current) wanted.add(b);
    current = [];
  };
  if (commits.length > 0) {
    await eachLine(
      g,
      ["diff-tree", "--stdin", "-r", "--no-renames", "--raw", "--no-abbrev"],
      (l) => {
        if (!l.startsWith(":")) {
          settle();
          return;
        }
        const [oldMode = "", newMode = "", oldOid = "", newOid = ""] =
          l.slice(1).split("\t")[0]?.split(" ") ?? [];
        for (const b of [blobOf(oldMode, oldOid), blobOf(newMode, newOid)]) if (b) current.push(b);
      },
      { input: `${commits.join("\n")}\n` },
    );
    settle();
  }
  return missingBlobs(g, [...wanted]);
}

/** Every version the history holds of the paths HEAD changed since `since`, which blame reads when it walks those files back, that the clone does not hold. */
export async function historyBlobs(g: Git, since: string): Promise<string[]> {
  const paths: string[] = [];
  await eachLine(
    g,
    ["diff", "--name-only", "--no-renames", "-z", since, "HEAD"],
    (p) => paths.push(p),
    { separator: "\0" },
  );
  const wanted = new Set<string>();
  for (let i = 0; i < paths.length; i += PATHS_AT_ONCE) {
    await eachLine(
      g,
      [
        "log",
        "--all",
        "--format=",
        "--raw",
        "--no-renames",
        "--no-abbrev",
        "--",
        ...paths.slice(i, i + PATHS_AT_ONCE),
      ],
      (l) => {
        if (!l.startsWith(":")) return;
        const [oldMode = "", newMode = "", oldOid = "", newOid = ""] =
          l.slice(1).split("\t")[0]?.split(" ") ?? [];
        for (const b of [blobOf(oldMode, oldOid), blobOf(newMode, newOid)]) if (b) wanted.add(b);
      },
    );
  }
  return missingBlobs(g, [...wanted]);
}

/** Fetches the given file versions from the clone's remote by their ids, many to a request, each request tried twice. */
export async function fetchBlobs(g: Git, oids: string[]): Promise<void> {
  for (let i = 0; i < oids.length; i += FETCHED_AT_ONCE) {
    const chunk = oids.slice(i, i + FETCHED_AT_ONCE);
    const fetch = () =>
      lines(
        g,
        [
          "-c",
          "fetch.negotiationAlgorithm=noop",
          "fetch",
          "--quiet",
          "--no-tags",
          "--no-write-fetch-head",
          "--no-write-commit-graph",
          "--recurse-submodules=no",
          "--filter=blob:none",
          "--stdin",
          "origin",
        ],
        `${chunk.join("\n")}\n`,
      );
    await fetch().catch(fetch);
  }
}

/** Fetches into a blobless clone the files at HEAD it lacks, all the quick phase reads of them. */
export async function fetchHead(
  run: Runner,
  dir: string,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  const tree = await run(
    "git",
    ["ls-tree", "-r", "--full-tree", "HEAD"],
    { ...env, GIT_DIR: join(dir, ".git") },
    timeoutMs,
    { maxStdout: 1 << 30 },
  );
  if (tree.code !== 0) throw new Error("the files at HEAD could not be listed");
  const wanted = new Set<string>();
  for (const line of (tree.stdout ?? "").split("\n")) {
    const [mode = "", , oid = ""] = line.split("\t")[0]?.split(" ") ?? [];
    const blob = oid && blobOf(mode, oid);
    if (blob) wanted.add(blob);
  }
  const missing = await missingIn(run, dir, [...wanted], env, timeoutMs);
  if (!missing) throw new Error("which files the clone lacks could not be told");
  await fetchBlobs({ dir, env, deadline }, missing);
}

/** Fetches into a blobless clone the file versions its Build reads that it lacks, and says how many. */
export async function prefetch(
  dir: string,
  env: NodeJS.ProcessEnv,
  frontier: string[],
  timeoutMs: number,
  bulkFiles: number,
  nice?: number,
): Promise<number> {
  const g = { dir, env, deadline: Date.now() + timeoutMs, ...(nice ? { nice } : {}) };
  const needed = await neededBlobs(g, frontier, bulkFiles);
  await fetchBlobs(g, needed);
  return needed.length;
}

const VERSIONS = "versions.json";
const DEFAULT = ["+HEAD:refs/remotes/origin/HEAD", "+refs/tags/*:refs/tags/*"];
const BRANCHES = ["+refs/heads/*:refs/remotes/origin/*"];
const SMALL_KB = 50 * 1024;
const FEW = 1000;

type Versions = { all: boolean; packs: string[] };

/** Whether a clone holds every commit the refs of another one point at, so taking that one's packs brings it no commit whose history it lacks. */
export async function holdsTips(
  run: Runner,
  dir: string,
  other: string,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
): Promise<boolean> {
  const tips = await tipsOf(run, other, env, timeoutMs);
  return (await missingIn(run, dir, tips, env, timeoutMs))?.length === 0;
}

/** What a blobless clone was given of its history's file versions: those of `all` branches, or of the default one and the tags, and the packs that can go once nothing needs them; null when it was given none. */
export function versionsIn(dir: string): Versions | null {
  try {
    return JSON.parse(readFileSync(join(dir, ".git", VERSIONS), "utf8")) as Versions;
  } catch {
    return null;
  }
}

type Fetching = {
  url: string;
  into: string;
  sizeKb: number;
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
  opts?: Pick<RunOptions, "nice" | "lane">;
};

function fetching(run: Runner, how: Fetching): (refs: string[]) => Promise<Cloned> {
  const started = Date.now();
  return async (refs) => {
    const ran = await run(
      "git",
      [
        "-c",
        `remote.origin.url=${how.url}`,
        "fetch",
        "--quiet",
        "--no-tags",
        "--no-write-fetch-head",
        "--no-write-commit-graph",
        "--filter=blob:limit=1g",
        "origin",
        ...refs,
      ],
      inClone(how.into, how.env),
      Math.max(1000, started + how.timeoutMs - Date.now()),
      { ...how.opts, memoryMb: peakMb("clone", { commits: 0, sizeKb: how.sizeKb }) },
    );
    if (ran.timedOut)
      return { ok: false, reason: "timed_out", detail: `${Math.round(how.timeoutMs / 1000)} s` };
    const detail = ran.stderr.trim().split("\n").at(-1);
    return ran.code === 0
      ? { ok: true, fresh: true, seconds: Math.round((Date.now() - started) / 100) / 10 }
      : { ok: false, reason: failure(ran.stderr), ...(detail ? { detail } : {}) };
  };
}

async function give(run: Runner, how: Fetching, lean: string, all: boolean): Promise<void> {
  const known =
    versionsIn(lean)?.packs.length !== 0 &&
    (await holdsTips(run, lean, how.into, how.env, how.timeoutMs));
  const packs = known ? [...(await packsIn(how.into))] : [];
  await givePacks(how.into, new Set(), lean);
  await writeFile(join(lean, ".git", VERSIONS), JSON.stringify({ all, packs } satisfies Versions));
  if (all) await rm(how.into, { recursive: true, force: true });
}

/** Gives the blobless clone `lean` tells of, once it is made, every file version of its default branch and its tags, fetched beside it into the repository `into`, and those of its other branches too, with them when the repository is small, by their ids when few commits are on those only. Otherwise `into` stays, for `fetchOtherVersions` to ask only for what it lacks. */
export async function fetchVersions(
  run: Runner,
  how: Fetching & { lean: Promise<string | null>; bulkFiles: number },
): Promise<Cloned> {
  const small = how.sizeKb < SMALL_KB;
  await rm(how.into, { recursive: true, force: true });
  await run("git", ["init", "--quiet", "--", how.into], how.env, how.timeoutMs);
  const others = how.lean
    .then((dir) => small || (!!dir && fetchFew(run, dir, how)))
    .catch(() => false);
  const got = await fetching(run, how)(small ? [...DEFAULT, ...BRANCHES] : DEFAULT);
  const [lean, all] = await Promise.all([how.lean, others]);
  if (got.ok && lean) await give(run, how, lean, all);
  return got;
}

/** Gives a blobless clone the file versions its other branches hold that `fetchVersions` left out. */
export async function fetchOtherVersions(
  run: Runner,
  how: Fetching & { lean: string },
): Promise<Cloned> {
  await run("git", ["init", "--quiet", "--", how.into], how.env, how.timeoutMs);
  const got = await fetching(run, how)([...DEFAULT, ...BRANCHES]);
  if (got.ok) await give(run, how, how.lean, true);
  return got;
}

async function fetchFew(
  run: Runner,
  lean: string,
  how: Fetching & { bulkFiles: number },
): Promise<boolean> {
  const { env, timeoutMs, opts } = how;
  const args = ["--count", "--remotes", "--not", "refs/remotes/origin/HEAD", "--tags"];
  const ran = await run("git", ["rev-list", ...args], inClone(lean, env), timeoutMs, opts);
  const commits = ran.code === 0 ? Number(ran.stdout) : Number.NaN;
  if (commits > 0 && commits <= FEW) {
    const tags = await tipsOf(run, lean, env, timeoutMs, "refs/tags");
    const frontier = ["refs/remotes/origin/HEAD", ...tags];
    await prefetch(lean, env, frontier, timeoutMs, how.bulkFiles, opts?.nice);
  }
  return commits <= FEW;
}

/** Lets go of the file versions a blobless clone was given, once every line is counted: what a later Build reads of them it fetches by id. Those of a clone whose packs hold commits it had not seen stay. */
export async function dropVersions(dir: string): Promise<void> {
  const given = versionsIn(dir);
  if (!given || given.packs.length === 0) return;
  for (const name of given.packs)
    for (const part of [...PACK_PARTS].reverse())
      await rm(join(dir, ".git", "objects", "pack", name + part), { force: true });
  await rm(join(dir, ".git", VERSIONS), { force: true });
}
