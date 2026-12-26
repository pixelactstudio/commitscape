import "@tanstack/react-start/server-only";
import { setTimeout as sleep } from "node:timers/promises";

let active = 0;
let answeredAt = 0;

/** Counts a request as being answered while `answer` runs, so work nobody waits for can give way to it. */
export async function answeringRequest<T>(answer: () => Promise<T>): Promise<T> {
  active += 1;
  try {
    return await answer();
  } finally {
    active -= 1;
    answeredAt = Date.now();
  }
}

/** Whether a request is being answered now, or one was in the last `quietFor` milliseconds. */
export const busy = (quietFor: number): boolean => active > 0 || Date.now() - answeredAt < quietFor;

const QUIET_MS = 200;
const GIVE_WAY_MS = 2000;
const LOOK_EVERY_MS = 25;

/** Waits while requests are being answered, so none shares the process with work made ahead, but never long, and not at all once somebody waits for that work. */
export async function giveWay(awaited: () => boolean, most = GIVE_WAY_MS): Promise<void> {
  const until = Date.now() + most;
  while (!awaited() && busy(QUIET_MS) && Date.now() < until) await sleep(LOOK_EVERY_MS);
}
