import { QueryClient } from "@tanstack/react-query";
import { expect, test } from "vite-plus/test";
import { Ledger, within as written } from "@commitscape/server";
import { alongside, QUICK, SETTLE, soon } from "./soon";

test("gives what is done in time, undefined for what is late, and the failure of what failed in time", async () => {
  const late = new Promise<string>((done) => setTimeout(() => done("late"), 200));
  expect(await soon(Promise.resolve("here"), 50)).toBe("here");
  expect(await soon(late, 5)).toBeUndefined();
  expect(await late).toBe("late");
  await expect(soon(Promise.reject(new Error("no")), 50)).rejects.toThrow("no");
});

test("a page takes along what is there in time, and leaves what is late to the browser without being spoiled by it", async () => {
  const client = new QueryClient();
  const page = new Ledger();
  const take = (key: string, ms: number) =>
    written(page, () =>
      alongside(client, [key], () =>
        client.prefetchQuery({
          queryKey: [key],
          queryFn: () => new Promise((done) => setTimeout(() => done(key), ms)),
        }),
      ),
    );
  await take("quick", 1);
  await take("slow", 2 * QUICK);
  expect(client.getQueryData(["quick"])).toBe("quick");
  expect(client.getQueryState(["slow"])).toBeUndefined();
  expect(page.spoiled).toBe(false);
  expect(QUICK).toBeLessThan(SETTLE);
});
