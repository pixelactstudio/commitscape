import "@tanstack/react-start/server-only";
import {
  aside,
  holdsUntil,
  keepAnswers,
  keptAnswers,
  notAgain,
  now,
  sha256,
  type Db,
} from "@commitscape/server";

const KEPT_FOR = 24 * 3600;

type Answer<T> = { at: number; value: T };

const making = new WeakMap<Db, Map<string, Promise<unknown>>>();

/** The answer last made for a question, at once whatever its age, for a day at most. One older than `ttl` seconds is made again behind it, once whoever asks, and is `old`; with none kept it is made and waited for, and is `made`. What only one person may see needs that person in its question. */
export async function keptAnswer<T>(
  db: Db,
  question: readonly string[],
  ttl: number,
  make: () => Promise<T>,
): Promise<Answer<T> & { old: boolean; made: boolean }> {
  const key = sha256(["kept", ...question].join("\n"));
  const kept = (await keptAnswers<Answer<T>>(db, [key])).get(key);
  const mine = making.get(db) ?? new Map<string, Promise<unknown>>();
  making.set(db, mine);
  const again = (): Promise<Answer<T>> => {
    const running = mine.get(key) as Promise<Answer<T>> | undefined;
    if (running) return running;
    const started = aside(make)
      .then(async (value) => {
        const answer = { at: now(), value };
        await keepAnswers(db, [{ key, body: answer }], KEPT_FOR);
        return answer;
      })
      .finally(() => mine.delete(key));
    mine.set(key, started);
    return started;
  };
  if (!kept) {
    holdsUntil((now() + ttl) * 1000);
    return { ...(await again()), old: false, made: true };
  }
  const old = kept.at <= now() - ttl;
  if (old) {
    notAgain();
    again().catch(() => undefined);
  } else holdsUntil((kept.at + ttl) * 1000);
  return { ...kept, old, made: false };
}
