import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { createIsomorphicFn } from "@tanstack/react-start";
import { aside, notAgain } from "@commitscape/server";

const tooLate = createIsomorphicFn()
  .server(() => notAgain())
  .client(() => undefined);

/** What a piece of work gives when it is done within a time, else undefined while it goes on: a page is drawn without waiting for a slow read, and one drawn without it is not kept for the next visit. */
export async function soon<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((done) => {
    timer = setTimeout(() => {
      tooLate();
      done(undefined);
    }, ms);
  });
  work.catch(() => undefined);
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** How long a page waits for who a person is before it is sent with their name to come, in milliseconds. */
export const LOOKED_FOR = 800;

/** How long a page waits for what is kept of the rest of it, in milliseconds. */
export const SETTLE = 300;

/** How long a page the server draws waits for a read that may end at once, in milliseconds: less than SETTLE, so that what is read so far still comes in time. */
export const QUICK = 100;

export type Asked = { queryKey: QueryKey; answer: Promise<unknown> };

/** Waits for what a page asked for up to `ms` milliseconds. On the server what has not come by then is left for the browser to ask, so that the page is sent and done without it. */
export async function within(
  client: QueryClient,
  ms: number,
  asked: readonly Asked[],
): Promise<void> {
  await soon(Promise.all(asked.map(({ answer }) => answer)), ms);
  if (typeof window !== "undefined") return;
  for (const { queryKey } of asked)
    if (client.getQueryState(queryKey)?.status === "pending")
      client.removeQueries({ queryKey, exact: true });
}

/** Asks on the server for what a page takes along but is not kept by, as it changes too often for that: waited for briefly, and left for the browser to ask when it is late. */
export const alongside = createIsomorphicFn()
  .server((client: QueryClient, queryKey: QueryKey, ask: () => Promise<unknown>) =>
    aside(() => within(client, QUICK, [{ queryKey, answer: ask() }])),
  )
  .client(async () => undefined);
