import "@tanstack/react-start/server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { setTimeout as sleep } from "node:timers/promises";

const WAIT = 500;
const QUEUE_MOST = 100;
const LEAST_FREE = 256 * 1024 ** 2;
const SCREENS = ["", "?screen=people", "?screen=pulls", "?screen=commits"];

/** Pages every visitor may open, drawn once after the Site starts so their code is ready. */
export const EVERY_VISITORS = ["/privacy", "/sign-in", "/nothing-here"];

/** What nearly every visitor of a public repository asks first: its main screens and its Card. */
export const firstPathsOf = (owner: string, name: string): string[] => [
  ...SCREENS.map((screen) => `/gh/${owner}/${name}${screen}`),
  `/api/cards/gh/${owner}/${name}/repository.png`,
];

const quiet = new AsyncLocalStorage<true>();

/** Does what no visitor asked for, so none of it is counted as their visit. */
export const quietly = <T>(run: () => Promise<T>): Promise<T> => quiet.run(true, run);

export const isQuiet = (): boolean => quiet.getStore() === true;

export type Ahead = { later: (key: string, work: () => Promise<unknown>) => void };

/** Work done before anybody asks for it: one piece at a time, only while `busy` says no, not the same key twice while it waits, and all that waits is dropped when memory is short. */
export function makingAhead(
  busy: () => boolean,
  free: () => number = () => process.availableMemory(),
  pause = WAIT,
): Ahead {
  const waiting = new Map<string, () => Promise<unknown>>();
  let working = false;
  const work = async () => {
    working = true;
    for (const key of waiting.keys()) {
      while (busy()) await sleep(pause);
      if (free() < LEAST_FREE) {
        waiting.clear();
        break;
      }
      const next = waiting.get(key);
      waiting.delete(key);
      if (next)
        await quietly(next).catch((e: unknown) => console.warn(`not made ahead: ${key}`, e));
    }
    working = false;
  };
  return {
    later: (key, next) => {
      if (waiting.size >= QUEUE_MOST) return;
      waiting.set(key, next);
      if (!working) void work();
    },
  };
}
