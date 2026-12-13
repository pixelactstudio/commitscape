import { expect, test } from "vite-plus/test";
import { base64url, deleteToken, keyOf, readShared, unbase64url, unlock } from "./share";

const key = new Uint8Array(32).fill(7);
const locked = unbase64url("CQkJCQkJCQkJCQkJU-3htMyVsQ7SFiW449uUXvmxSiSw7zwauAA") as Uint8Array;

test("what commitscape share locked opens in the browser, and nothing changed does", async () => {
  expect(new TextDecoder().decode(await unlock(key, locked))).toBe("the report");
  const tampered = locked.slice();
  tampered[20] = (tampered[20] ?? 0) ^ 1;
  await expect(unlock(key, tampered)).rejects.toThrow();
  await expect(unlock(new Uint8Array(32).fill(8), locked)).rejects.toThrow();
});

test("the Delete Token is the one the command derives", async () => {
  expect(await deleteToken(key)).toBe("78UF_u01KXZi-HTDpVBCbJQpmn87MYkNQr9hvL4_6-g");
});

test("a link's fragment is a key only when it is 32 bytes of base64url", () => {
  expect(keyOf(`#${base64url(key)}`)).toEqual(key);
  expect(keyOf("#short")).toBeNull();
  expect(keyOf("#not base64!")).toBeNull();
});

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

test("a bundle without a kind is a Report, as every bundle was before kinds", async () => {
  const report = {
    meta: { name: "acme/rockets" },
    data: { "/api/stats?": { commits: 3 } },
    stats: {},
  };
  expect(await readShared(bytes(report))).toEqual({ kind: "report", report });
  expect(await readShared(bytes({ ...report, kind: "report" }))).toEqual({
    kind: "report",
    report: { ...report, kind: "report" },
  });
});

test("a compare bundle and an org bundle read as their kinds", async () => {
  const reports = [
    { meta: { name: "acme/a" }, data: {} },
    { meta: { name: "acme/b" }, data: {} },
  ];
  expect(await readShared(bytes({ kind: "compare", reports }))).toEqual({
    kind: "compare",
    reports,
  });
  expect(await readShared(bytes({ kind: "org", org: { owner: "acme", rows: [] } }))).toEqual({
    kind: "org",
    org: { owner: "acme", rows: [] },
  });
});

test("a kind this Site does not know reads as unknown, with its name", async () => {
  expect(await readShared(bytes({ kind: "timeline", things: [] }))).toEqual({
    kind: "unknown",
    named: "timeline",
  });
});
