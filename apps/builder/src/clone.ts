import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { basename, dirname, join } from "node:path";
import type { BuildFailure } from "@commitscape/data";
import { peakMb } from "./admission";
import type { Config } from "./config";
import type { run as runCommand, RunOptions } from "./run";

export type Cloned =
  | { ok: true; fresh: boolean; seconds: number }
  | { ok: false; reason: BuildFailure; detail?: string };

const EVERY_CORE = 8;

/** The environment git runs in: no prompts, a commit-graph kept up to date on every fetch, a pack's deltas worked out on every core of a machine with few (git takes half of them), no reverse index written for a pack (no Build reads one, and a clone waits for it), and a private repository's token as a header, never in an argument, a URL or the clone's config. */
export function gitEnv(token: string | null): NodeJS.ProcessEnv {
  const config: [string, string][] = [
    ["fetch.writeCommitGraph", "true"],
    ["core.commitGraph", "true"],
    ["gc.auto", "0"],
    ["maintenance.auto", "false"],
    ["pack.writeReverseIndex", "false"],
    ["pack.threads", String(availableParallelism() <= EVERY_CORE ? availableParallelism() : 0)],
  ];
  if (token)
    config.push([
      "http.https://github.com/.extraheader",
      `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`,
    ]);
  const env: NodeJS.ProcessEnv = {
    GIT_TERMINAL_PROMPT: "0",
    GIT_CONFIG_COUNT: String(config.length),
  };
  config.forEach(([key, value], i) => {
    env[`GIT_CONFIG_KEY_${i}`] = key;
    env[`GIT_CONFIG_VALUE_${i}`] = value;
  });
  return env;
}

/** Where a repository is cloned from: GitHub, or the git base tests set. */
export function cloneUrl(cfg: Config, owner: string, name: string): string {
  return `${(cfg.gitBase ?? "https://github.com").replace(/\/$/, "")}/${owner}/${name}.git`;
}

export function failure(stderr: string): BuildFailure {
  if (
    /repository ['"]?[^\n]*['"]? not found|Repository not found|does not appear to be a git repository|\b404\b/i.test(
      stderr,
    )
  )
    return "not_found";
  if (
    /Authentication failed|could not read Username|terminal prompts disabled|\b403\b/i.test(stderr)
  )
    return "private";
  return "error";
}

const locks = new Map<string, Promise<unknown>>();

/** Whether anything holds or waits for the lock named `key`. */
export const isLocked = (key: string): boolean => locks.has(key);

/** Runs `fn` once every earlier call with the same key has finished. */
export function locked<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const before = locks.get(key) ?? Promise.resolve();
  const next = before.catch(() => {}).then(fn);
  const held = next.catch(() => {});
  locks.set(key, held);
  void held.then(() => {
    if (locks.get(key) === held) locks.delete(key);
  });
  return next;
}

const lastLine = (text: string) => text.trim().split("\n").at(-1);

const TAIL = 100;

export type Heard = "unfiltered" | "received";

/** Reads what `git clone --progress` says as it comes and tells one thing of it: that the server ignores the filter, or else that every object is in, while git still works out the deltas. */
export function hearing(told: (heard: Heard) => void): (text: string) => void {
  let tail = "";
  let done = false;
  return (text) => {
    if (done) return;
    const said = tail + text;
    tail = said.slice(-TAIL);
    const unfiltered = said.includes("filtering not recognized");
    done = unfiltered || said.includes("Receiving objects: 100%");
    if (done) told(unfiltered ? "unfiltered" : "received");
  };
}

/** Brings a kept clone up to date, or clones the repository afresh beside `dir` and moves it there once whole; `blobless` leaves file contents on GitHub, and `checkout: false` writes no files out, only moving the branch, so a blobless clone fetches none. `onHeard` is told what a new clone says of itself on the way. */
export async function ensureClone(
  run: typeof runCommand,
  how: {
    url: string;
    dir: string;
    blobless: boolean;
    env: NodeJS.ProcessEnv;
    timeoutMs: number;
    checkout?: boolean;
    sizeKb?: number;
    opts?: Pick<RunOptions, "nice" | "lane">;
    onHeard?: (heard: Heard) => void;
  },
): Promise<Cloned> {
  const checkout = how.checkout ?? true;
  const sized = { commits: 0, sizeKb: how.sizeKb ?? 0 };
  const started = Date.now();
  const left = () => Math.max(1000, how.timeoutMs - (Date.now() - started));
  const seconds = () => Math.round((Date.now() - started) / 100) / 10;
  const timedOut = {
    ok: false,
    reason: "timed_out",
    detail: `${Math.round(how.timeoutMs / 1000)} s`,
  } as const;
  if (existsSync(join(how.dir, ".git"))) {
    const inside = { ...how.env, GIT_DIR: join(how.dir, ".git"), GIT_WORK_TREE: how.dir };
    let ok = true;
    for (const args of [
      ["rev-parse", "--quiet", "--verify", "HEAD"],
      ["fetch", "--quiet", "--prune", "--tags", "origin"],
      ["reset", "--quiet", checkout ? "--hard" : "--soft", "origin/HEAD"],
    ]) {
      const ran = await run(
        "git",
        args,
        inside,
        left(),
        args[0] === "fetch" ? { ...how.opts, memoryMb: peakMb("fetch", sized) } : {},
      );
      if (ran.timedOut) return timedOut;
      if (ran.code !== 0) {
        ok = false;
        break;
      }
    }
    if (ok) return { ok: true, fresh: false, seconds: seconds() };
  }
  const parent = dirname(how.dir);
  const temp = join(parent, `.${basename(how.dir)}.cloning`);
  await mkdir(parent, { recursive: true });
  await rm(temp, { recursive: true, force: true });
  const args = [
    "clone",
    how.onHeard ? "--progress" : "--quiet",
    ...(how.blobless ? ["--filter=blob:none"] : []),
    ...(checkout ? [] : ["--no-checkout"]),
    "--",
    how.url,
    temp,
  ];
  const env = { ...how.env, GIT_CEILING_DIRECTORIES: parent };
  const ran = await run("git", args, how.onHeard ? { ...env, LC_ALL: "C" } : env, left(), {
    ...how.opts,
    ...(how.onHeard ? { onStderr: hearing(how.onHeard) } : {}),
    memoryMb: peakMb(how.blobless ? "blobless" : "clone", sized),
  });
  if (ran.timedOut || ran.code !== 0) {
    await rm(temp, { recursive: true, force: true });
    return ran.timedOut
      ? timedOut
      : { ok: false, reason: failure(ran.stderr), detail: lastLine(ran.stderr) };
  }
  await rm(how.dir, { recursive: true, force: true });
  await rename(temp, how.dir);
  return { ok: true, fresh: true, seconds: seconds() };
}

export const inClone = (dir: string, env: NodeJS.ProcessEnv) => ({
  ...env,
  GIT_DIR: join(dir, ".git"),
});

/** Writes a new clone's commit-graph, which every fetch then adds to: how far a branch is from the default one is asked of it, and no Build waits for it. */
export async function writeGraph(
  run: typeof runCommand,
  dir: string,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
): Promise<void> {
  await run(
    "git",
    ["commit-graph", "write", "--reachable", "--no-progress"],
    inClone(dir, env),
    timeoutMs,
  );
}

const UNFILTERED = "unfiltered";

/** Whether a kept clone is one its server sent whole though it was asked to leave file contents out, so asking for a blobless one would fetch everything again. */
export const isUnfiltered = (dir: string): boolean => existsSync(join(dir, ".git", UNFILTERED));

/** Makes an ordinary clone of one that was asked for blobless of a server that sent every file version anyway, so nothing takes it for a clone that lacks some. */
export async function makeOrdinary(
  run: typeof runCommand,
  dir: string,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
): Promise<void> {
  for (const key of [
    "remote.origin.promisor",
    "remote.origin.partialclonefilter",
    "extensions.partialclone",
  ])
    await run("git", ["config", "--local", "--unset-all", key], inClone(dir, env), timeoutMs);
  const packs = join(dir, ".git", "objects", "pack");
  for (const name of await readdir(packs).catch(() => []))
    if (name.endsWith(".promisor")) await rm(join(packs, name), { force: true });
  await writeFile(join(dir, ".git", UNFILTERED), "");
}

export type RemoteRefs = { head: string | null; refs: string };

/** What `git ls-remote <url> HEAD refs/heads/* refs/tags/*` printed, as the commit HEAD points at and one fingerprint of every branch and tag, annotated tags peeled too. */
export function refsOf(stdout: string): RemoteRefs {
  const lines = stdout.split("\n").filter((l) => /^[0-9a-f]{40,64}\t\S/.test(l));
  const head = lines.find((l) => l.endsWith("\tHEAD"))?.split("\t")[0] ?? null;
  return { head, refs: fingerprint(lines.filter((l) => /\trefs\/(heads|tags)\//.test(l))) };
}

const fingerprint = (refs: string[]) =>
  createHash("sha256")
    .update([...refs].sort().join("\n"))
    .digest("hex");

/** The commit a repository's HEAD points at on its remote and a fingerprint of all its branches and tags, asked in one `git ls-remote` without fetching anything; null when the remote cannot tell. */
export async function remoteRefs(
  run: typeof runCommand,
  url: string,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
): Promise<RemoteRefs | null> {
  const ran = await run(
    "git",
    ["ls-remote", "--", url, "HEAD", "refs/heads/*", "refs/tags/*"],
    env,
    timeoutMs,
    { maxStdout: 64 << 20 },
  );
  return ran.code === 0 && !ran.timedOut ? refsOf(ran.stdout ?? "") : null;
}

/** The fingerprint `remoteRefs` would give of the branches and tags a clone just made holds, so what the Report was read from is known without asking the remote; null when git cannot tell. A clone brought up to date may hold tags the remote has let go of, so only a new one is asked. */
export async function clonedRefs(
  run: typeof runCommand,
  dir: string,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
): Promise<string | null> {
  const ran = await run(
    "git",
    [
      "for-each-ref",
      "--format=%(objectname)%09%(refname)%09%(*objectname)",
      "refs/remotes/origin",
      "refs/tags",
    ],
    inClone(dir, env),
    timeoutMs,
    { maxStdout: 64 << 20 },
  );
  if (ran.code !== 0 || ran.timedOut) return null;
  const refs = (ran.stdout ?? "").split("\n").flatMap((line) => {
    const [sha = "", ref = "", peeled = ""] = line.split("\t");
    if (!ref || ref === "refs/remotes/origin/HEAD") return [];
    const name = ref.replace(/^refs\/remotes\/origin\//, "refs/heads/");
    return [`${sha}\t${name}`, ...(peeled ? [`${peeled}\t${name}^{}`] : [])];
  });
  return refs.length > 0 ? fingerprint(refs) : null;
}

/** The objects every ref of a clone points at, or only those `under` a prefix. */
export async function tipsOf(
  run: typeof runCommand,
  dir: string,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
  ...under: string[]
): Promise<string[]> {
  const ran = await run(
    "git",
    ["for-each-ref", "--format=%(objectname)", ...under],
    inClone(dir, env),
    timeoutMs,
    { maxStdout: 64 << 20 },
  );
  if (ran.code !== 0) return [];
  return [
    ...new Set(
      (ran.stdout ?? "")
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => /^[0-9a-f]{40,64}$/.test(l)),
    ),
  ];
}

/** Which of `ids` a clone lacks, asked without fetching them; null when git cannot tell. */
export async function missingIn(
  run: typeof runCommand,
  dir: string,
  ids: string[],
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
): Promise<string[] | null> {
  if (ids.length === 0) return [];
  const ran = await run(
    "git",
    ["cat-file", "--batch-check=%(objectname) %(objecttype)"],
    inClone(dir, { ...env, GIT_NO_LAZY_FETCH: "1" }),
    timeoutMs,
    { input: `${ids.join("\n")}\n`, maxStdout: 256 << 20 },
  );
  if (ran.code !== 0 || ran.timedOut) return null;
  return (ran.stdout ?? "")
    .split("\n")
    .flatMap((l) => (l.endsWith(" missing") ? [l.slice(0, -" missing".length)] : []));
}
