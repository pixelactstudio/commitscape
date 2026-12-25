import { appendFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { copyCache, givePacks, giveShallow, packsIn, returnCache, viewClone } from "./aside";
import { ensureClone } from "./clone";
import { repo } from "./gitdata/fixture";
import { fetchBlobs, missingBlobs } from "./lean";
import { run } from "./run";

const env = {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_CONFIG_COUNT: "1",
  GIT_CONFIG_KEY_0: "protocol.file.allow",
  GIT_CONFIG_VALUE_0: "always",
};

test("a view of a clone tells the same history after the clone has moved on or gone", async () => {
  const r = repo();
  const first = r.commit({ "a.rs": "1\n" }, "first");
  r.sh(r.origin, "tag", "v1");
  const how = { url: `file://${r.origin}`, dir: r.clone, blobless: false, checkout: false, env };
  await ensureClone(run, { ...how, timeoutMs: 60_000 });
  const view = `${r.clone}-view`;
  await viewClone(r.clone, view);
  const second = r.commit({ "a.rs": "2\n" }, "second", "Ada", 1);
  await ensureClone(run, { ...how, timeoutMs: 60_000 });
  expect(r.sh(r.clone, "rev-parse", "HEAD").trim()).toBe(second);
  await rm(r.clone, { recursive: true });
  expect(r.sh(view, "log", "--format=%H", "--all").trim()).toBe(first);
  expect(r.sh(view, "show", "v1:a.rs")).toBe("1\n");
  expect(r.sh(view, "config", "remote.origin.url").trim()).toBe(how.url);
  r.sh(view, "fsck");
});

test("a blobless clone given a shallow one's packs holds the files at HEAD and only those, and stays a whole history", async () => {
  const r = repo();
  r.sh(r.origin, "config", "uploadpack.allowFilter", "true");
  const first = r.commit({ "a.rs": "1\n" }, "first");
  const old = r.sh(r.origin, "rev-parse", "HEAD:a.rs").trim();
  const second = r.commit({ "a.rs": "2\n", "src/b.rs": "3\n" }, "second", "Ada", 1);
  const files = ["HEAD:a.rs", "HEAD:src/b.rs"].map((f) => r.sh(r.origin, "rev-parse", f).trim());
  const url = `file://${r.origin}`;
  const how = { url, dir: r.clone, blobless: true, checkout: false, env, timeoutMs: 60_000 };
  await ensureClone(run, how);
  const at = { dir: r.clone, env, deadline: Date.now() + 60_000 };
  expect(await missingBlobs(at, [old, ...files])).toEqual([old, ...files]);
  const shallow = `${r.clone}-head`;
  r.sh(r.origin, "clone", "-q", "--depth", "1", "--no-checkout", url, shallow);
  expect(await giveShallow(shallow, r.clone)).toBe(1);
  await rm(shallow, { recursive: true });
  expect(await missingBlobs(at, [old, ...files])).toEqual([old]);
  expect(r.sh(r.clone, "log", "--format=%H").trim().split("\n")).toEqual([second, first]);
  r.sh(r.clone, "fsck", "--connectivity-only");
  r.commit({ "a.rs": "4\n" }, "third", "Ada", 2);
  expect(await ensureClone(run, how)).toMatchObject({ ok: true, fresh: false });
});

test("what a view of a blobless clone fetched is found in the clone after, once, and a clone deleted since takes nothing", async () => {
  const r = repo();
  r.sh(r.origin, "config", "uploadpack.allowFilter", "true");
  r.sh(r.origin, "config", "uploadpack.allowAnySHA1InWant", "true");
  r.commit({ "a.rs": "1\n" }, "first");
  const old = r.sh(r.origin, "rev-parse", "HEAD:a.rs").trim();
  r.commit({ "a.rs": "2\n" }, "second", "Ada", 1);
  const how = { url: `file://${r.origin}`, dir: r.clone, blobless: true, checkout: false, env };
  await ensureClone(run, { ...how, timeoutMs: 60_000 });
  const view = `${r.clone}-view`;
  await viewClone(r.clone, view);
  const had = await packsIn(view);
  const at = (dir: string) => ({ dir, env, deadline: Date.now() + 60_000 });
  await fetchBlobs(at(view), [old]);
  expect(await missingBlobs(at(r.clone), [old])).toEqual([old]);
  expect(await givePacks(view, had, r.clone)).toBe(1);
  expect(await givePacks(view, had, r.clone)).toBe(0);
  await rm(view, { recursive: true });
  expect(await missingBlobs(at(r.clone), [old])).toEqual([]);
  r.sh(r.clone, "fsck", "--connectivity-only");
  await viewClone(r.clone, view);
  await rm(r.clone, { recursive: true });
  expect(await givePacks(view, new Set(), r.clone)).toBe(0);
});

async function caches() {
  const root = await mkdtemp(join(tmpdir(), "caches-"));
  const [kept, own] = [join(root, "kept"), join(root, "own")];
  const inKept = (name: string) => join(kept, "key", name);
  const inOwn = (name: string) => join(own, "key", name);
  await mkdir(join(kept, "key"), { recursive: true });
  for (const name of ["index.current", "1.data", "ownership", "old"])
    await writeFile(inKept(name), `${name}, before`);
  return { kept, own, inKept, inOwn, copy: await copyCache(kept, own) };
}

test("a cache copied for a job is its own: adding to a file of one leaves the other as it was", async () => {
  const c = await caches();
  await appendFile(c.inOwn("1.data"), ", more");
  expect(await readFile(c.inKept("1.data"), "utf8")).toBe("1.data, before");
});

test("a kept cache no one changed takes all a job wrote and lets go of what it dropped", async () => {
  const c = await caches();
  await appendFile(c.inOwn("1.data"), ", more");
  await writeFile(c.inOwn("index.current"), "after");
  await writeFile(c.inOwn("2.cols"), "new");
  await rm(c.inOwn("old"));
  expect(await returnCache(c.copy)).toBe(true);
  expect((await readdir(join(c.kept, "key"))).sort()).toEqual([
    "1.data",
    "2.cols",
    "index.current",
    "ownership",
  ]);
  expect(await readFile(c.inKept("1.data"), "utf8")).toBe("1.data, before, more");
  expect(await readFile(c.inKept("index.current"), "utf8")).toBe("after");
});

test("a gather and a count of one repository at once each leave what they kept, and neither passes for a Build", async () => {
  const c = await caches();
  const gather = join(c.kept, "..", "gather");
  const taken = await copyCache(c.kept, gather);
  await writeFile(join(gather, "key", "manifests"), "what was read");
  await writeFile(c.inOwn("ownership"), "who owns each line");
  await writeFile(c.inOwn("1.data"), "lines counted");
  expect(await returnCache(taken)).toBe(true);
  expect(await returnCache(c.copy)).toBe(true);
  const kept = ["manifests", "ownership", "1.data"].map((name) => readFile(c.inKept(name), "utf8"));
  expect(await Promise.all(kept)).toEqual(["what was read", "who owns each line", "lines counted"]);
});

test("a kept cache changed meanwhile takes only what holds for any Index, and not even that when it has a newer one or is gone", async () => {
  const changed = await caches();
  await writeFile(changed.inKept("index.current"), "a Build's");
  await writeFile(changed.inOwn("index.current"), "the job's");
  await writeFile(changed.inOwn("ownership"), "the job's");
  expect(await returnCache(changed.copy)).toBe(false);
  expect(await readFile(changed.inKept("index.current"), "utf8")).toBe("a Build's");
  expect(await readFile(changed.inKept("ownership"), "utf8")).toBe("the job's");

  const newer = await caches();
  await writeFile(newer.inKept("ownership"), "a newer count's");
  await writeFile(newer.inOwn("ownership"), "the job's");
  expect(await returnCache(newer.copy)).toBe(true);
  expect(await readFile(newer.inKept("ownership"), "utf8")).toBe("a newer count's");

  const gone = await caches();
  await rm(gone.kept, { recursive: true });
  await writeFile(gone.inOwn("ownership"), "the job's");
  expect(await returnCache(gone.copy)).toBe(false);
  expect(await readdir(gone.kept).catch(() => null)).toBeNull();
});
