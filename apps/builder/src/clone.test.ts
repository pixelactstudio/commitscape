import { expect, test } from "vite-plus/test";
import { clonedRefs, ensureClone, remoteRefs, untilReceived } from "./clone";
import { repo } from "./gitdata/fixture";
import { run } from "./run";

const env = {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_CONFIG_COUNT: "1",
  GIT_CONFIG_KEY_0: "protocol.file.allow",
  GIT_CONFIG_VALUE_0: "always",
};

test("a clone's bytes are said to be in once, however git's words are cut, and never when its server ignored the filter", () => {
  const told = (...parts: string[]) => {
    let times = 0;
    const read = untilReceived(() => void times++);
    parts.forEach(read);
    return times;
  };
  const done = "Receiving objects: 100% (9/9), 1.00 KiB | 1.00 MiB/s, done.\n";
  expect(told("Receiving objects:  10% (1/9)\r", "Receiving objects:  99% (8/9)\r")).toBe(0);
  expect(told(done, "Resolving deltas: 100% (2/2), done.\n", done)).toBe(1);
  expect(told(done.slice(0, 20), done.slice(20, 23), done.slice(23))).toBe(1);
  expect(told("warning: filtering not recognized by server, ignoring\n", done)).toBe(0);
  expect(told(`warning: filtering not recognized by server, ignoring\n${done}`)).toBe(0);
});

test("the remote's refs change with a new tag, a moved branch or a moved annotated tag, and not with a pull request's refs", async () => {
  const r = repo();
  const first = r.commit({ "a.rs": "1\n" }, "first");
  r.sh(r.origin, "tag", "-a", "-m", "one", "v1");
  const url = `file://${r.origin}`;
  const refs = async () => {
    const found = await remoteRefs(run, url, env, 30_000);
    if (!found) throw new Error("no refs");
    return found;
  };
  const before = await refs();
  expect(before.head).toBe(first);
  r.sh(r.origin, "update-ref", "refs/pull/1/head", first);
  expect(await refs()).toEqual(before);
  r.sh(r.origin, "tag", "v2", first);
  const tagged = await refs();
  expect(tagged.refs).not.toBe(before.refs);
  expect(tagged.head).toBe(first);
  r.sh(r.origin, "branch", "next", first);
  const branched = await refs();
  expect(branched.refs).not.toBe(tagged.refs);
  r.sh(r.origin, "tag", "-f", "-a", "-m", "moved", "v1", first);
  expect((await refs()).refs).not.toBe(branched.refs);
});

test("a clone just made tells the same branches and tags as its remote does, annotated tags and slashes included", async () => {
  const r = repo();
  const first = r.commit({ "a.rs": "1\n" }, "first");
  r.commit({ "a.rs": "2\n" }, "second", "Ada", 1);
  r.sh(r.origin, "tag", "-a", "-m", "one", "v1", first);
  r.sh(r.origin, "tag", "plain", first);
  r.sh(r.origin, "branch", "feature/one", first);
  r.sh(r.origin, "update-ref", "refs/pull/1/head", first);
  const url = `file://${r.origin}`;
  const remote = await remoteRefs(run, url, env, 30_000);
  for (const blobless of [false, true]) {
    const dir = `${r.clone}-${blobless}`;
    await ensureClone(run, { url, dir, blobless, checkout: false, env, timeoutMs: 60_000 });
    expect(await clonedRefs(run, dir, env, 30_000)).toBe(remote?.refs);
  }
  r.sh(r.origin, "branch", "later", first);
  expect(await clonedRefs(run, `${r.clone}-false`, env, 30_000)).not.toBe(
    (await remoteRefs(run, url, env, 30_000))?.refs,
  );
  expect(await clonedRefs(run, "/nowhere", env, 30_000)).toBeNull();
});
