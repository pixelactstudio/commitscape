import pg from "pg";
import { hearing, heardChange } from "./ledger";

export const ROWS_CHANGED = "rows_changed";

const KEEP_ALIVE_MS = 10_000;
const CAUGHT_UP_MS = 500;

export type Changes = {
  /** Waits until every change committed before now was heard, half a second at most. */
  caughtUp: () => Promise<void>;
  stop: () => Promise<void>;
};

/** Hears of every change to the tables as Postgres announces it, on one connection kept open; while it is lost nothing made before or meanwhile counts as right, and it is opened again. */
export function hearChanges(url: string): Changes {
  let client: pg.Client | null = null;
  let stopped = false;
  let wait = 250;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let asking: Promise<void> = Promise.resolve();
  let next: Promise<void> | null = null;
  const later = () => {
    if (stopped || timer) return;
    timer = setTimeout(() => {
      timer = null;
      void open();
    }, wait);
    timer.unref?.();
    wait = Math.min(wait * 2, 30_000);
  };
  const lost = (c: pg.Client) => {
    if (client !== c) return;
    client = null;
    hearing(false);
  };
  const open = async () => {
    const c = new pg.Client({
      connectionString: url,
      keepAlive: true,
      keepAliveInitialDelayMillis: KEEP_ALIVE_MS,
    });
    c.on("notification", (m) => {
      if (m.channel === ROWS_CHANGED && m.payload && client === c) heardChange(m.payload);
    });
    c.on("error", () => lost(c));
    c.on("end", () => {
      lost(c);
      later();
    });
    try {
      await c.connect();
      await c.query(`LISTEN ${ROWS_CHANGED}`);
      if (stopped) return void (await c.end());
      client = c;
      wait = 250;
      hearing(true);
    } catch {
      await c.end().catch(() => undefined);
      later();
    }
  };
  void open();
  return {
    caughtUp: async () => {
      if (!client) return;
      next ??= asking.then(() => {
        next = null;
        const c = client;
        asking = c
          ? c.query("select 1").then(
              () => undefined,
              () => lost(c),
            )
          : Promise.resolve();
        return asking;
      });
      let late: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        next,
        new Promise<void>((done) => {
          late = setTimeout(done, CAUGHT_UP_MS);
        }),
      ]);
      clearTimeout(late);
    },
    stop: async () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      const c = client;
      if (c) lost(c);
      await c?.end().catch(() => undefined);
    },
  };
}
