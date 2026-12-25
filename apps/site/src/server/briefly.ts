import "@tanstack/react-start/server-only";
import { holdsUntil, type Db } from "@commitscape/server";

const FOR_MS = 5_000;
const MOST = 200;

const kept = new WeakMap<Db, Map<string, { until: number; answer: Promise<unknown> }>>();

/** Runs `run` once for the same `key` within five seconds and gives every caller in that time the same answer, so a reader asking again from another tab or a retry does not have the same things read again. An answer that failed is not kept. */
export function briefly<T>(db: Db, key: string, run: () => Promise<T>): Promise<T> {
  const mine = kept.get(db) ?? new Map<string, { until: number; answer: Promise<unknown> }>();
  kept.set(db, mine);
  const at = Date.now();
  const hit = mine.get(key);
  if (hit && hit.until > at) {
    holdsUntil(hit.until);
    return hit.answer as Promise<T>;
  }
  if (mine.size >= MOST) for (const [k, v] of mine) if (v.until <= at) mine.delete(k);
  const answer = run();
  mine.set(key, { until: at + FOR_MS, answer });
  answer.catch(() => {
    if (mine.get(key)?.answer === answer) mine.delete(key);
  });
  return answer;
}

/** Forgets what was answered for a database within the last five seconds. */
export function forgetBriefly(db: Db): void {
  kept.delete(db);
}
