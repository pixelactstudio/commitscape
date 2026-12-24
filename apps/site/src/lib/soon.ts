import { createIsomorphicFn } from "@tanstack/react-start";
import { notAgain } from "@commitscape/server";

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
