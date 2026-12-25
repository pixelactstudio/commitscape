import "@tanstack/react-start/server-only";
import { holds, isHearing, Ledger, ledger, sealed, takesIn, within } from "@commitscape/server";
import { Refused, SiteError } from "./http";
import { Sized } from "./sized";

export const KEPT_MS = 60_000;
const REFUSED_MS = 10_000;
const REFUSED_MOST = 10_000;
const ONE_MOST = 8;
export const RESULT_BYTES = 32 * 1024 ** 2;

export type Held<T> = { value: T; made: Ledger; at: number; bytes: number };

/** Finished answers by key, within a budget of bytes. One is given again for a minute at most, and only while every row it was made from is as it was and nothing it was told by GitHub has run out; so whatever decided that somebody may read it is still so. The key says who asks. */
export class Shelf<T> {
  private readonly held: Sized<Held<T>>;
  private readonly most: number;
  private readonly making = new Map<string, Promise<unknown>>();
  private readonly refused = new Map<string, number>();
  private readonly running = new Map<string, Promise<unknown>>();
  private readonly queued = new Map<string, Promise<unknown>>();
  constructor(budget: number) {
    this.held = new Sized<Held<T>>(budget, (h) => h.bytes);
    this.most = budget / ONE_MOST;
  }
  find(key: string): Held<T> | null {
    const had = this.held.get(key);
    if (!had) return null;
    if (had.at > Date.now() - KEPT_MS && holds(had.made)) return had;
    this.held.delete(key);
    return null;
  }
  /** The answer under a key, waited for when it is just being made for somebody who asks the same; null when there is none to give. */
  async coming(key: string): Promise<Held<T> | null> {
    const had = this.find(key);
    if (had) return had;
    const making = this.making.get(key);
    if (!making) return null;
    await making;
    return this.find(key);
  }
  /** Says that an answer is being made, for those who ask the same meanwhile to wait for; the returned function says it is done, kept or not. */
  starts(key: string): () => void {
    if (this.making.has(key) || (this.refused.get(key) ?? 0) > Date.now()) return () => undefined;
    let done = () => undefined as void;
    this.making.set(key, new Promise<void>((go) => (done = go)));
    return () => {
      this.making.delete(key);
      if (!this.held.peek(key)) {
        if (this.refused.size >= REFUSED_MOST) this.refused.clear();
        this.refused.set(key, Date.now() + REFUSED_MS);
      }
      done();
    };
  }
  /** Runs `make` for a key with no other run of it beside. Whoever asks while one runs waits for it, then takes what `found` gives or shares one more run, begun after they asked; `own` says the run was theirs. */
  async inTurn<R>(
    key: string,
    found: () => R | null,
    make: () => Promise<R>,
  ): Promise<{ answer: R; own: boolean }> {
    const queued = this.queued.get(key) as Promise<R> | undefined;
    if (queued) return { answer: await queued, own: false };
    const running = this.running.get(key);
    if (!running) return { answer: await this.run(key, make), own: true };
    let own = false;
    const next = running.then(() => {
      this.queued.delete(key);
      const had = found();
      if (had !== null) return had;
      own = true;
      return this.run(key, make);
    });
    this.queued.set(key, next);
    return { answer: await next, own };
  }
  private run<R>(key: string, make: () => Promise<R>): Promise<R> {
    const run = make();
    this.running.set(key, run);
    const over = () => void this.running.delete(key);
    void run.then(over, over);
    return run;
  }
  put(key: string, value: T, bytes: number, at: number, made: Ledger): void {
    if (bytes > this.most || made.open > 0 || !holds(made)) return;
    this.held.set(key, { value, bytes, at, made: sealed(made) });
  }
  bytes(): number {
    return this.held.bytes();
  }
}

const isAnswer = (e: unknown) =>
  e instanceof Refused || (e instanceof SiteError && e.status < 500 && e.status !== 429);

type Answer<T> = { made: Ledger; shared: boolean } & (
  | { failed: false; value: T }
  | { failed: true; error: unknown }
);

/** Gives the answer kept under a key, or makes it and keeps it: what `size` says it weighs, null for one not to keep. One is made at a time for a key, and one made meanwhile is shared by all who waited even when it is not to be kept, unless `size` refused it. What has just changed something reads everything anew, since its own change may not be heard yet. Whatever it was made from counts for the answer being made with it, and `again` runs what is to be done each time it is given. */
export async function kept<T>(
  shelf: Shelf<T>,
  key: string,
  size: (value: T) => number | null,
  run: () => Promise<T>,
  again: (had: Pick<Held<T>, "made">) => void = () => undefined,
): Promise<T> {
  if (!isHearing() || ledger()?.wrote) return run();
  const on = ledger();
  const found = (): Answer<T> | null => {
    const had = shelf.find(key);
    return had && { made: had.made, shared: true, failed: false, value: had.value };
  };
  const make = async (): Promise<Answer<T>> => {
    const own = new Ledger();
    own.wrote = on?.wrote ?? false;
    const at = Date.now();
    try {
      const value = await within(own, run);
      const bytes = size(value);
      if (bytes !== null) shelf.put(key, value, bytes, at, own);
      return { made: own, shared: bytes !== null, failed: false, value };
    } catch (error) {
      if (!isAnswer(error)) own.spoiled = true;
      return { made: own, shared: false, failed: true, error };
    }
  };
  if (on) on.open += 1;
  try {
    let answer = found();
    let own = false;
    if (!answer) ({ answer, own } = await shelf.inTurn(key, found, make));
    if (!own && !answer.shared) [answer, own] = [await make(), true];
    takesIn(answer.made);
    if (answer.failed) throw answer.error;
    if (!own) again(answer);
    return answer.value;
  } finally {
    if (on) on.open -= 1;
  }
}

const SAMPLE = 32;

/** About how many bytes a value takes in memory; long lists are measured by their first few. */
export function weigh(value: unknown): number {
  if (typeof value === "string") return 16 + value.length;
  if (value === null || typeof value !== "object") return 8;
  if (value instanceof Uint8Array) return value.byteLength;
  if (Array.isArray(value)) {
    let some = 0;
    const n = Math.min(value.length, SAMPLE);
    for (let i = 0; i < n; i++) some += weigh(value[i]);
    return 16 + 8 * value.length + (n === 0 ? 0 : Math.round((some / n) * value.length));
  }
  let all = 32;
  for (const one of Object.values(value)) all += 8 + weigh(one);
  return all;
}

const shared = new Shelf<unknown>(RESULT_BYTES);

/** What is worked out about a repository from its rows alone, kept once for everyone who may read it: asked for after the check of who may, and never made from anything of the reader's own. */
export const keptOf = <T>(
  what: string,
  repoId: string,
  ask: unknown,
  run: () => Promise<T>,
): Promise<T> =>
  kept(shared, JSON.stringify([what, repoId, ask]), (value) => 2 * weigh(value), run) as Promise<T>;
