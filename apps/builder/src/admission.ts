import type { RunOptions, Runner } from "./run";

/** What an engine run does, as far as its memory goes. */
export type EngineRun =
  | "build"
  | "columns"
  | "lines"
  | "cold"
  | "signatures"
  | "surviving"
  | "screens"
  | "atlas"
  | "atlas-best"
  | "clone"
  | "blobless"
  | "fetch"
  | "gather";

/** What is known of a repository before a run starts: its commits from its live Stored Index (0 when it has none) and its size on GitHub. */
export type Sized = { commits: number; sizeKb: number };

const UNKNOWN_MB = 256;

/** About how many MB of memory an engine run takes at its peak, a little over what was measured on two threads (2026-10-27: linux, 1.5M commits, and facebook/react, 22k): a warm build 94–170 MB on linux and 9–38 on react, and 448 on linux with 25,035 new commits and 198 on rust with 6,135 (2026-12-25), the first one that writes the Index's column file 498 on linux, the first one that counts lines 204 on rust on four threads (2026-12-25), a cold one on four threads 1193 on linux, 583 on rust and 314 on react (2026-12-25), everyone's Surviving Lines on four threads 338, 188 and 75, and 286 on rust and 134 on react in a blobless clone that holds every version (2026-12-25), the standard screens 276 on four threads (2026-12-25), the Atlas on four threads 186 on linux, 100 on rust and 15 on react at brotli quality 5, and 540, 303 and 79 at quality 11 (2026-12-25). A cold run knows no commit count yet, so it goes by the repository's size, as git's runs do: a whole clone (on four threads 211 MB on react, 785 on rust and 2015 on linux, `git index-pack` holding every object it receives), a blobless one (commits and trees only: 72, 578 and 2218, 2026-12-25) and a fetch into a kept clone. A gather reads the manifests' history from the Index and holds what the registries and GitHub answered (2026-12-25: 35 on hexyl, 337 on react, 714 on rust, 1226 on linux). */
export function peakMb(kind: EngineRun, repo: Sized): number {
  const thousands = repo.commits / 1000;
  const sizeMb = repo.sizeKb / 1024;
  const mb = {
    build: 110 + 0.25 * thousands,
    columns: 64 + 0.3 * thousands,
    lines: 110 + 0.32 * thousands,
    cold: Math.max(Math.min(280 + 0.3 * sizeMb, 500 + 0.13 * sizeMb), 64 + 0.76 * thousands),
    signatures: 40 + 0.05 * thousands,
    surviving: Math.min(130 + 0.45 * thousands, 220 + 0.2 * thousands),
    screens: 48 + 0.17 * thousands,
    atlas: 80 + 0.08 * thousands,
    "atlas-best": Math.min(90 + 0.7 * thousands, 260 + 0.21 * thousands),
    clone: Math.min(64 + 0.7 * sizeMb, 700 + 0.25 * sizeMb),
    blobless: Math.min(64 + 0.49 * sizeMb, 400 + 0.33 * sizeMb),
    fetch: 64 + 0.02 * sizeMb,
    gather: Math.min(330 + 1.1 * thousands, 600 + 0.42 * thousands),
  }[kind];
  return Math.ceil(mb);
}

const LANES = ["first", "next", "last"] as const;

/** Who waits for a run: someone for the first Report ever of a repository (`first`), a Build (`next`, when a run does not say) or no one (`last`). */
export type Lane = (typeof LANES)[number];

/** A runner through which runs of the engine (`heavy` commands), and any other command that says the memory it takes, start only while that memory (`memoryMb`, else 256) fits in `budgetMb` beside the runs already going, in the order they asked: a run larger than the budget waits until nothing else runs, then runs alone. A run waits only for those of its lane and the lanes before it, so what is in a later lane, which may go on for hours, never holds it up; the runs together may take more than the budget by what the later lanes hold. Every other command runs at once. A run's time limit starts when it is let in. */
export function admitting(runner: Runner, heavy: string[], budgetMb: number): Runner {
  const commands = new Set(heavy);
  type Line = { used: number; running: number; waiting: { need: number; start: () => void }[] };
  const lines: Line[] = LANES.map(() => ({ used: 0, running: 0, waiting: [] }));
  const pump = () => {
    for (const [i, line] of lines.entries()) {
      const before = lines.slice(0, i + 1);
      for (;;) {
        const next = line.waiting[0];
        if (!next) break;
        const used = before.reduce((sum, l) => sum + l.used, 0);
        const alone = before.every((l) => l.running === 0);
        if (!alone && used + next.need > budgetMb) return;
        line.waiting.shift();
        line.used += next.need;
        line.running += 1;
        next.start();
      }
    }
  };
  return async (
    cmd: string,
    args: string[],
    env: NodeJS.ProcessEnv,
    timeoutMs: number,
    opts?: RunOptions,
  ) => {
    if (!commands.has(cmd) && opts?.memoryMb === undefined)
      return runner(cmd, args, env, timeoutMs, opts);
    const need = Math.min(Math.max(1, opts?.memoryMb ?? UNKNOWN_MB), budgetMb);
    const line = lines[LANES.indexOf(opts?.lane ?? "next")] as Line;
    await new Promise<void>((start) => {
      line.waiting.push({ need, start });
      pump();
    });
    try {
      return await runner(cmd, args, env, timeoutMs, opts);
    } finally {
      line.used -= need;
      line.running -= 1;
      pump();
    }
  };
}
