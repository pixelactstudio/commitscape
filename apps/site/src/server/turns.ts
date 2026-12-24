import "@tanstack/react-start/server-only";
import { SiteError } from "./http";

type Waiting = { who: string; start: () => void };

/** Runs work one at a time for each asker and `most` at a time for all of them. Work nobody waits for any more when its turn comes is not started. */
export function takingTurns(most: number) {
  let running = 0;
  const busy = new Set<string>();
  const waiting: Waiting[] = [];
  const next = () => {
    for (let i = 0; i < waiting.length && running < most;) {
      const w = waiting[i];
      if (!w || busy.has(w.who)) {
        i++;
        continue;
      }
      waiting.splice(i, 1);
      running++;
      busy.add(w.who);
      w.start();
    }
  };
  return async <T>(who: string, signal: AbortSignal, work: () => Promise<T>): Promise<T> => {
    const gone = () => new SiteError(499, "Nobody waits for this answer any more.");
    if (signal.aborted) throw gone();
    await new Promise<void>((start, stop) => {
      const turn: Waiting = {
        who,
        start: () => {
          signal.removeEventListener("abort", leave);
          start();
        },
      };
      const leave = () => {
        waiting.splice(waiting.indexOf(turn), 1);
        stop(gone());
      };
      signal.addEventListener("abort", leave, { once: true });
      waiting.push(turn);
      next();
    });
    try {
      return await work();
    } finally {
      running--;
      busy.delete(who);
      next();
    }
  };
}

/** The turns every search of a person's repositories takes: four at once for everybody. */
export const searchTurn = takingTurns(4);
