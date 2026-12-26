import "@tanstack/react-start/server-only";
import type { Db } from "@commitscape/server";

type Held<T> = { version: string; size: number; value: T };

/** What was made of rows of a database, given again while a row's version stays the same; the ones asked for longest ago go when all of them are larger than `most` characters. */
export function heldRows<T>(most: number) {
  const held = new WeakMap<Db, Map<string, Held<T>>>();
  return {
    get(db: Db, key: string, version: string): T | undefined {
      const mine = held.get(db);
      const one = mine?.get(key);
      if (!mine || one?.version !== version) return undefined;
      mine.delete(key);
      mine.set(key, one);
      return one.value;
    },
    set(db: Db, key: string, version: string, size: number, value: T): void {
      const mine = held.get(db) ?? new Map<string, Held<T>>();
      held.set(db, mine);
      mine.delete(key);
      mine.set(key, { version, size, value });
      let all = 0;
      for (const one of mine.values()) all += one.size;
      for (const [other, one] of mine) {
        if (all <= most || other === key) break;
        mine.delete(other);
        all -= one.size;
      }
    },
  };
}
