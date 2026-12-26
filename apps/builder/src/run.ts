import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rename, rm, utimes, writeFile } from "node:fs/promises";
import { setPriority } from "node:os";
import { join } from "node:path";
import type { BuildFailure, BuildStep } from "@commitscape/data";
import { appendable, type LiveIndex, type Loaded } from "@commitscape/server";
import { authorsIn, readSignatures, writeAccountsFile, type Signature } from "./accounts";
import { peakMb, type Lane } from "./admission";
import { giveShallow } from "./aside";
import {
  clonedRefs,
  cloneUrl,
  ensureClone,
  gitEnv,
  isUnfiltered,
  makeOrdinary,
  writeGraph,
  type Cloned,
} from "./clone";
import type { Config } from "./config";
import { cacheFor, holdingRepo, lineStoreOf, privateDir, repoDir, scratchDir } from "./disk";
import { readBuilt, readEvents, type Built } from "./engine";
import {
  dropVersions,
  fetchHead,
  fetchOtherVersions,
  fetchVersions,
  holdsTips,
  prefetch,
  versionsIn,
} from "./lean";
import { hasCache, writesColumns } from "./state";
import { engineSpans, Phases } from "./telemetry";

export type BuildTarget = {
  id: string;
  repo: string;
  owner: string;
  name: string;
  sizeKb: number;
  private: boolean;
  token: string | null;
  seed: boolean;
  attempt?: number;
  hasLines?: boolean;
  more?: boolean;
  lean?: boolean;
  forkOf?: string | null;
};

export type Phase = "quick" | "full";

export type Made = Built & {
  phase: Phase;
  dir: string;
  loaded: Loaded;
  before: LiveIndex | null;
  refs: string | null;
  seconds: number;
};

export type Written = Built & { phase: Phase; dir: string };

type Failed = { reason: BuildFailure; detail?: string };

export type Outcome = {
  published: Phase | null;
  seconds: number;
  failure?: Failed;
  resumable: boolean;
  kind: Phases["kind"];
  made: Made | null;
};

export const BUILD_ATTEMPTS = 4;

const CHECK_MS = 60_000;
export const BEHIND_READING = 15;

const doubled = (base: number, attempt: number) =>
  base * 2 ** (Math.min(Math.max(attempt, 1), BUILD_ATTEMPTS) - 1);

/** How long commitscape may take over one run in one attempt at a Build: the time limit, doubled for each attempt after the first. */
export function timeLimitOf(cfg: Config, attempt = 1): number {
  return doubled(cfg.timeLimit, attempt);
}

/** How long one clone may take in one attempt at a Build: the clone time limit, doubled for each attempt after the first. */
export function cloneLimitOf(cfg: Config, attempt = 1): number {
  return doubled(cfg.cloneLimit, attempt);
}

/** How long the queue lets one attempt at a Build run: its clone, its two runs of commitscape, its git data and the time to store what they wrote. */
/** The seconds a full build may count lines for: the person-facing budget, or for a quiet Build counting the lines left the longer one, kept two minutes inside the engine's time limit for the history walk and the export. */
export function linesBudgetOf(cfg: Config, binLimit: number, more: boolean): number {
  if (!more) return cfg.linesBudget;
  return Math.max(cfg.linesBudget, Math.min(cfg.moreLinesBudget, binLimit - 120));
}

export function jobLimitOf(cfg: Config, attempt = 1): number {
  return cloneLimitOf(cfg, attempt) + 2 * timeLimitOf(cfg, attempt) + (cfg.git?.seconds ?? 0) + 600;
}

export type Ran = { code: number | null; stderr: string; timedOut: boolean; stdout?: string };

export type RunOptions = {
  nice?: number;
  input?: string;
  maxStdout?: number;
  memoryMb?: number;
  lane?: Lane;
  onStderr?: (text: string) => void;
};

const PASSED = [
  "PATH",
  "HOME",
  "USER",
  "LANG",
  "LC_ALL",
  "TMPDIR",
  "TEMP",
  "TMP",
  "SYSTEMROOT",
  "PATHEXT",
  "USERPROFILE",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
];
export function passed(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(([k]) => PASSED.includes(k) || k.startsWith("COMMITSCAPE_")),
  );
}

export function lowered(pid: number, nice: number): boolean {
  try {
    setPriority(pid, nice);
    return true;
  } catch {
    return false;
  }
}

/** Runs a command with only safe environment variables, at a lower priority when `nice` is given, killing it and its children after `timeoutMs`. */
export type Runner = (
  cmd: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
  opts?: RunOptions,
) => Promise<Ran>;

export function run(
  cmd: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
  opts: RunOptions = {},
): Promise<Ran> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      env: { ...passed(), ...env },
      stdio: [opts.input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
      detached: true,
    });
    if (opts.nice !== undefined && child.pid) lowered(child.pid, opts.nice);
    let stderr = "";
    const most = opts.maxStdout ?? 1_000_000;
    const chunks: Buffer[] = [];
    let held = 0;
    child.stdout?.on("data", (d: Buffer) => {
      if (held >= most) return;
      chunks.push(d);
      held += d.length;
    });
    let timedOut = false;
    let settled = false;
    const finish = (code: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, stderr, timedOut, stdout: Buffer.concat(chunks).toString() });
    };
    child.stderr?.on("data", (d: Buffer) => {
      opts.onStderr?.(d.toString());
      stderr = (stderr + d.toString()).slice(-4000);
    });
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (child.pid) process.kill(-child.pid, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
      finish(null);
    }, timeoutMs);
    child.on("error", (e) => {
      stderr += String(e);
      finish(null);
    });
    child.on("close", (code) => finish(code));
    if (opts.input !== undefined) {
      child.stdin?.on("error", () => {});
      child.stdin?.end(opts.input);
    }
  });
}

export type IndexStore = {
  live: () => Promise<LiveIndex | null>;
  load: (dir: string) => Promise<Loaded>;
};

export type StateStore = {
  restore: (root: string) => Promise<{ restored: boolean; bytes: number }>;
  save: (root: string) => Promise<{ uploaded: number; sent: number; bytes: number }>;
};

export type Deps = {
  run: typeof run;
  state?: StateStore;
  prefetch?: typeof prefetch;
  progress: (step: BuildStep) => Promise<void>;
  accounts: (signatures: Signature[]) => Promise<Record<string, string>>;
  index: IndexStore;
  written?: (built: Written) => Promise<unknown>;
  publish: (made: Made) => Promise<boolean>;
  git?: (dir: string, env: NodeJS.ProcessEnv) => Promise<void>;
  log?: (line: string) => void;
  phases?: Phases;
  packFormat?: () => Promise<number>;
};

export const NAME = /^[A-Za-z0-9_.][A-Za-z0-9_.-]{0,99}$/;

type Step = { ok: true } | ({ ok: false } & Failed);
type Engined = { ok: true; made: Made } | ({ ok: false } & Failed);

const lastLine = (text: string) => text.trim().split("\n").at(-1);
const failed = (c: Cloned): Step =>
  c.ok ? { ok: true } : { ok: false, reason: c.reason, ...(c.detail ? { detail: c.detail } : {}) };

/** Reads a repository with as little work as it needs. Cold, with no clone kept and no Stored Index with lines: a clone without old file contents, kept as the repository's lean one and given the files at HEAD from a shallow clone made beside it, gives a Stored Index without Lines Changed to publish at once, and only once that clone's bytes are in are the file versions its lines are counted from fetched into it, at a lower priority, so the first has the network to itself and the cores when it wants them: those of the default branch and the tags, and of the other branches when the repository is small or few commits are on them only, else a quiet Build fetches and counts them later. A server that leaves nothing out has sent the full clone already, and nothing more is fetched. Warm, the kept clone is brought up to date and built once. The full build's line pass stops at the lines budget, and git data is read from the same clone beside it. A Build with no quick phase publishes in a few seconds, so its git data comes after its Report. The logins are asked from what git says of the authors of new commits while the engine walks the history. What a run wrote is handed to `written` while it is loaded, for what is made of its pack alone. */
export async function build(req: BuildTarget, cfg: Config, deps: Deps): Promise<Outcome> {
  const phases = deps.phases ?? new Phases();
  if (!NAME.test(req.owner) || !NAME.test(req.name) || req.name === "." || req.name === "..") {
    return {
      published: null,
      seconds: 0,
      failure: { reason: "not_found", detail: "not a repository name" },
      resumable: false,
      kind: phases.kind,
      made: null,
    };
  }
  const sizeMb = req.sizeKb / 1024;
  if (cfg.maxMb !== undefined && sizeMb > cfg.maxMb)
    return {
      published: null,
      seconds: 0,
      failure: { reason: "too_big", detail: `${Math.round(sizeMb)} MB` },
      resumable: false,
      kind: phases.kind,
      made: null,
    };
  const started = Date.now();
  const attempt = req.attempt ?? 1;
  const binLimit = timeLimitOf(cfg, attempt);
  const cloneLimit = cloneLimitOf(cfg, attempt) * 1000;
  const home = req.private ? privateDir(cfg, req.id) : repoDir(cfg, req.owner, req.name);
  const blobless = join(home, "lean");
  let lean = false;
  let others = false;
  let full = join(home, "full");
  const scratch = scratchDir(cfg, req.id);
  const env = gitEnv(req.token);
  const engineEnv: NodeJS.ProcessEnv = {
    ...env,
    ...(cfg.threads ? { COMMITSCAPE_THREADS: String(cfg.threads) } : {}),
  };
  const url = cloneUrl(cfg, req.owner, req.name);
  let cacheRoot = "";
  const cache = () => ["--cache-dir", cacheRoot, "--cache-key", req.repo];
  const state = req.private ? undefined : deps.state;
  let restoring: Promise<unknown> = Promise.resolve();
  let warm = false;
  const seconds = () => Math.round((Date.now() - started) / 100) / 10;
  let resumable = false;
  let quickMade: Made | null = null;
  let fullMade: Made | null = null;
  let fullCloned = false;
  let bytesIn = () => {};
  const received = new Promise<undefined>((resolve) => {
    bytesIn = () => resolve(undefined);
  });
  const beside: Promise<unknown>[] = [];

  const engine = async (
    phase: Phase,
    dir: string,
    accounts: string | null,
    refs: string | null,
  ): Promise<Engined> => {
    await restoring;
    const out = join(scratch, `${phase}.out`);
    const events = join(scratch, `${phase}.events`);
    await rm(out, { recursive: true, force: true });
    await rm(events, { force: true });
    const before = await deps.index.live();
    const kind =
      !before || !(await hasCache(cacheRoot))
        ? "cold"
        : phase === "full" && !before.lines
          ? "lines"
          : (await writesColumns(cacheRoot))
            ? "columns"
            : "build";
    const memoryMb = peakMb(kind, { commits: before?.commits ?? 0, sizeKb: req.sizeKb });
    const args = [
      "build",
      ...(phase === "quick"
        ? ["--no-lines"]
        : ["--lines-budget", String(linesBudgetOf(cfg, binLimit, !!req.more))]),
      "--offline",
      "--max-changeset-size",
      String(cfg.bulkFiles),
      ...cache(),
      "--events",
      events,
      "--out",
      out,
    ];
    if (accounts) args.push("--accounts", accounts);
    const seed =
      phase === "full" && req.forkOf
        ? await lineStoreOf(cfg, req.forkOf, join(scratch, "lines-from"))
        : null;
    if (seed) args.push("--lines-from", seed);
    const format = await deps.packFormat?.();
    if (format !== undefined && format < 6) args.push("--pack-format", String(format));
    if (appendable(before)) {
      const frontier = join(scratch, `${phase}.frontier`);
      await writeFile(frontier, before.frontier.join("\n"));
      args.push(
        "--after",
        frontier,
        "--lineage",
        before.lineage,
        ...(before.mark ? ["--since", before.mark] : []),
      );
    }
    args.push("--", dir);
    const t = Date.now();
    const ran = await phases.time(`build ${phase}`, "engine", async () => {
      const done = await deps.run(cfg.bin, args, engineEnv, binLimit * 1000, {
        nice: cfg.nice,
        memoryMb,
        lane: phase === "quick" ? "first" : "next",
      });
      engineSpans(await readEvents(events));
      return done;
    });
    const took = Math.round((Date.now() - t) / 100) / 10;
    if (ran.timedOut) return { ok: false, reason: "timed_out", detail: `${binLimit} s` };
    if (ran.code !== 0)
      return {
        ok: false,
        reason: "error",
        ...(ran.stderr ? { detail: lastLine(ran.stderr) } : {}),
      };
    try {
      const built = await readBuilt(out);
      if (deps.written)
        beside.push(deps.written({ ...built, phase, dir: out }).catch(() => undefined));
      const loaded = await phases.time(`load ${phase}`, "db", () => deps.index.load(out));
      deps.log?.(
        `index of ${req.owner}/${req.name}: ${loaded.full ? "loaded" : "appended"} ${loaded.commits} of ${loaded.total} commits, ${loaded.mainline} moved on the Mainline, ${loaded.lines} given lines, in ${loaded.seconds.toFixed(1)} s`,
      );
      return { ok: true, made: { ...built, phase, dir: out, loaded, before, refs, seconds: took } };
    } catch (e) {
      return { ok: false, reason: "error", detail: (e as Error).message };
    }
  };

  const accountsFrom = async (dir: string, lane: Lane): Promise<string | null> => {
    const ahead = phases
      .time("logins ahead", "http.client", async () => {
        const known = (await deps.index.live())?.frontier ?? [];
        const authors = await authorsIn(dir, env, CHECK_MS, known);
        if (authors.length > 0) await deps.accounts(authors);
      })
      .catch(() => undefined);
    await restoring;
    const events = join(scratch, "signatures.events");
    const signatures = await phases.time("signatures", "engine", async () => {
      const live = await deps.index.live();
      const kind = live && (await hasCache(cacheRoot)) ? "signatures" : "cold";
      const sized = { commits: live?.commits ?? 0, sizeKb: req.sizeKb };
      const found = await readSignatures(deps.run, {
        bin: cfg.bin,
        dir,
        scratch,
        cache: cache(),
        env: engineEnv,
        timeoutMs: binLimit * 1000,
        nice: cfg.nice,
        memoryMb: peakMb(kind, sized),
        lane,
        events,
        ...(deps.log ? { log: deps.log } : {}),
      });
      engineSpans(await readEvents(events));
      return found;
    });
    if (!signatures) return null;
    try {
      return await writeAccountsFile(
        scratch,
        await phases.time("logins", "http.client", async () => {
          await ahead;
          return deps.accounts(signatures);
        }),
      );
    } catch (e) {
      deps.log?.(`accounts: ${(e as Error).message}`);
      return null;
    }
  };

  const fetchingVersions = {
    url,
    into: join(home, "versions"),
    sizeKb: req.sizeKb,
    env,
    timeoutMs: cloneLimit,
    opts: { nice: BEHIND_READING },
  };
  const leanClone = async (): Promise<Cloned> => {
    const c = await ensureClone(deps.run, {
      url,
      dir: full,
      blobless: true,
      checkout: false,
      env,
      timeoutMs: cloneLimit,
      sizeKb: req.sizeKb,
    });
    if (!c.ok) return c;
    if (others) {
      const got = await fetchOtherVersions(deps.run, { ...fetchingVersions, lean: full });
      return got.ok ? { ...got, fresh: false } : got;
    }
    const live = await deps.index.live();
    const fetched = await (deps.prefetch ?? prefetch)(
      full,
      env,
      live?.frontier ?? [],
      cloneLimit,
      cfg.bulkFiles,
    );
    deps.log?.(
      `clone of ${req.owner}/${req.name}: blobless, ${fetched} file versions fetched for this Build`,
    );
    return c;
  };
  const headClone = async (): Promise<string | null> => {
    const dir = join(scratch, "head");
    const ran = await deps.run(
      "git",
      ["clone", "--quiet", "--depth", "1", "--no-tags", "--no-checkout", "--", url, dir],
      { ...env, GIT_CEILING_DIRECTORIES: scratch },
      cloneLimit,
      { memoryMb: peakMb("blobless", { commits: 0, sizeKb: req.sizeKb }), lane: "first" },
    );
    return ran.code === 0 && !ran.timedOut ? dir : null;
  };
  const quickClone = async (): Promise<Cloned> => {
    let unfiltered = false;
    const kept = existsSync(join(blobless, ".git"));
    const cloning = ensureClone(deps.run, {
      url,
      dir: blobless,
      blobless: true,
      checkout: false,
      env,
      timeoutMs: cloneLimit,
      sizeKb: req.sizeKb,
      opts: { lane: "first" },
      onHeard: (heard) => {
        if (heard === "unfiltered") unfiltered = true;
        else bytesIn();
      },
    });
    const head = kept ? null : headClone().catch(() => null);
    if (head) beside.push(head);
    const c = await cloning;
    if (!c.ok) return c;
    if (!unfiltered && !isUnfiltered(blobless)) {
      const shallow = await head;
      if (shallow && (await holdsTips(deps.run, blobless, shallow, env, CHECK_MS)))
        await giveShallow(shallow, blobless);
      await fetchHead(deps.run, blobless, env, cloneLimit);
      return c;
    }
    await makeOrdinary(deps.run, blobless, env, CHECK_MS);
    await rm(full, { recursive: true, force: true });
    await rename(blobless, full);
    deps.log?.(
      `clone of ${req.owner}/${req.name}: its server sent every file version though asked not to, so it is the full clone too`,
    );
    return c;
  };
  const fullClone = () =>
    lean
      ? leanClone()
      : ensureClone(deps.run, {
          url,
          dir: full,
          blobless: false,
          checkout: existsSync(join(full, ".git", "index")),
          env,
          timeoutMs: cloneLimit,
          sizeKb: req.sizeKb,
        });
  const versions = async (quickDone: Promise<Cloned | null>): Promise<Cloned> => {
    const got = await fetchVersions(deps.run, {
      ...fetchingVersions,
      lean: quickDone.then((c) => (c?.ok ? blobless : null)),
    });
    const quick = await quickDone;
    if (!quick?.ok) return fullClone();
    if (!got.ok) return got;
    full = blobless;
    return { ...got, fresh: quick.fresh };
  };

  const refsOf = async (c: Cloned, dir: string): Promise<string | null> =>
    c.ok && c.fresh ? clonedRefs(deps.run, dir, env, CHECK_MS) : null;

  const guarded = (fn: () => Promise<Step>): Promise<Step> =>
    fn().catch((e: unknown) => ({ ok: false, reason: "error", detail: (e as Error).message }));

  return holdingRepo(home, async () => {
    try {
      cacheRoot = await cacheFor(cfg, {
        isPrivate: !!req.private,
        owner: req.owner,
        name: req.name,
        home,
      });
      const live = await deps.index.live();
      const given = versionsIn(blobless);
      const ready = !req.private && !!req.lean && attempt === 1;
      others = !!given && !given.all && !!req.more && !!live?.lines;
      lean = !isUnfiltered(full) && (ready || !!given);
      if (lean) full = blobless;
      if (lean && ready) {
        await dropVersions(blobless);
        await rm(fetchingVersions.into, { recursive: true, force: true });
      }
      warm = existsSync(join(full, ".git"));
      phases.kind = warm ? "warm" : "cold";
      await rm(scratch, { recursive: true, force: true });
      await mkdir(scratch, { recursive: true });
      await mkdir(home, { recursive: true });
      await utimes(home, new Date(), new Date());
      if (state) {
        restoring = phases
          .time("restore state", "state", () => state.restore(cacheRoot))
          .then(
            (r) =>
              r.restored &&
              deps.log?.(
                `state of ${req.owner}/${req.name}: restored ${Math.round(r.bytes / 1e6)} MB from R2`,
              ),
          )
          .catch((e: unknown) =>
            deps.log?.(`state of ${req.owner}/${req.name} not restored: ${(e as Error).message}`),
          );
      }
      const quickWanted = attempt === 1 && !warm && !req.hasLines && !live?.lines;
      await deps.progress("cloning");
      const cloned = (name: string, clone: () => Promise<Cloned>): Promise<Cloned> =>
        phases.time(name, "git.clone", clone).catch((e: unknown): Cloned => ({
          ok: false,
          reason: "error",
          detail: (e as Error).message,
        }));
      const quickDone: Promise<Cloned | null> = quickWanted
        ? cloned("clone quick", quickClone)
        : Promise.resolve(null);
      const whole = () => quickWanted && isUnfiltered(full);
      const fullDone = Promise.race([received, quickDone]).then((c) =>
        cloned("clone full", async () => {
          if (c?.ok && whole()) return c;
          return c === undefined || c?.ok ? versions(quickDone) : fullClone();
        }),
      );
      void fullDone.then(() => {
        fullCloned = true;
      });
      const quickRefs = quickDone.then((c) => (c ? refsOf(c, whole() ? full : blobless) : null));
      const accounts = quickDone.then(async (c) => {
        if (c?.ok) return accountsFrom(whole() ? full : blobless, "first");
        return (await fullDone).ok ? accountsFrom(full, "next") : null;
      });

      const quickPhase = guarded(async () => {
        const c = await quickDone;
        if (!c) return { ok: false, reason: "error", detail: "no quick phase" };
        if (!c.ok) return failed(c);
        const file = await accounts;
        await deps.progress("reading");
        const done = await engine("quick", whole() ? full : blobless, file, await quickRefs);
        if (!done.ok) return done;
        await deps.progress("uploading");
        if (await phases.time("publish quick", "publish", () => deps.publish(done.made)))
          quickMade = done.made;
        await deps.progress(fullCloned ? "reading" : "cloning");
        return { ok: true };
      });

      const graphed = quickPhase.then(async () => {
        if (quickWanted && existsSync(join(blobless, ".git")))
          await writeGraph(deps.run, blobless, env, cloneLimit).catch(() => undefined);
      });

      const fullPhase = guarded(async () => {
        const c = await fullDone;
        if (!c.ok) return failed(c);
        deps.log?.(
          `clone of ${req.owner}/${req.name}: ${c.fresh ? "cloned" : "brought up to date"} in ${c.seconds} s`,
        );
        const refs = await refsOf(c, full);
        const git = deps.git;
        const readGit = async () => {
          if (!git || req.more) return;
          await phases
            .time("git data", "git", async () => {
              if (full === blobless) await graphed;
              else if (c.fresh) await writeGraph(deps.run, full, env, cloneLimit);
              await git(full, env);
            })
            .catch((e: unknown) =>
              deps.log?.(`git data of ${req.owner}/${req.name}: ${(e as Error).message}`),
            );
        };
        const gitData = quickWanted ? quickPhase.then(readGit) : null;
        try {
          await quickPhase;
          const file = await accounts;
          await deps.progress("reading");
          const done = await engine("full", full, file, refs);
          if (!done.ok) return done;
          await deps.progress("uploading");
          if (await phases.time("publish full", "publish", () => deps.publish(done.made)))
            fullMade = done.made;
          return { ok: true };
        } finally {
          await (gitData ?? readGit());
        }
      });

      const [, f] = await Promise.all([quickPhase, fullPhase, graphed]);
      const made = fullMade ?? quickMade;
      if (state && made) {
        await phases
          .time("save state", "state", () => state.save(cacheRoot))
          .then((s) =>
            deps.log?.(
              `state of ${req.owner}/${req.name}: ${s.uploaded} new chunks, ${Math.round(s.sent / 1e6)} MB sent, ${Math.round(s.bytes / 1e6)} MB kept`,
            ),
          )
          .catch((e: unknown) =>
            deps.log?.(`state of ${req.owner}/${req.name} not saved: ${(e as Error).message}`),
          );
      }
      const published: Phase | null = fullMade ? "full" : quickMade ? "quick" : null;
      if (f.ok && lean && fullMade) await rm(join(home, "full"), { recursive: true, force: true });
      if (f.ok) return { published, seconds: seconds(), resumable: false, kind: phases.kind, made };
      resumable = f.reason === "timed_out" && attempt < BUILD_ATTEMPTS;
      return {
        published,
        seconds: seconds(),
        failure: { reason: f.reason, ...(f.detail ? { detail: f.detail } : {}) },
        resumable,
        kind: phases.kind,
        made,
      };
    } catch (e) {
      return {
        published: null,
        seconds: seconds(),
        failure: { reason: "error", detail: (e as Error).message },
        resumable: false,
        kind: phases.kind,
        made: null,
      };
    } finally {
      await Promise.all(beside);
      await rm(scratch, { recursive: true, force: true });
      if (req.private && !resumable) await rm(home, { recursive: true, force: true });
      else await utimes(home, new Date(), new Date()).catch(() => undefined);
    }
  });
}
