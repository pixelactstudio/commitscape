import { describe, expect, test } from "vite-plus/test";
import { schema } from "@commitscape/server";
import { testDb } from "#/test/deps";
import { knownZone, saveSettings, settingsOf } from "./settings";

const person = async (
  db: Awaited<ReturnType<typeof testDb>>,
  id = "u1",
  email = `${id}@example.com`,
) => {
  await db.insert(schema.user).values({ id, name: id, email });
};

describe("a person's settings", () => {
  test("start as each Report's own Window, the clock from commits, no digest and no Build notice", async () => {
    const db = await testDb();
    await person(db);
    expect(await settingsOf({ db }, "u1")).toMatchObject({
      window: null,
      clock: { mode: "commits", zone: null },
      digest: "off",
      buildDone: false,
      email: "u1@example.com",
    });
    expect((await settingsOf({ db }, "u1")).joined).toBeGreaterThan(0);
  });

  test("keep only what changed, and each person's apart", async () => {
    const db = await testDb();
    await person(db);
    await person(db, "u2");
    await saveSettings({ db }, "u1", { window: "90d" });
    await saveSettings({ db }, "u1", { digest: "weekly", buildDone: true });
    const saved = await saveSettings({ db }, "u1", {
      clock: { mode: "zone", zone: "Europe/Lisbon" },
    });
    expect(saved).toMatchObject({
      window: "90d",
      clock: { mode: "zone", zone: "Europe/Lisbon" },
      digest: "weekly",
      buildDone: true,
    });
    expect((await settingsOf({ db }, "u2")).window).toBeNull();
    expect((await saveSettings({ db }, "u1", { window: null })).window).toBeNull();
  });

  test("forget the zone for UTC and commits, and refuse a zone nobody knows", async () => {
    const db = await testDb();
    await person(db);
    await saveSettings({ db }, "u1", { clock: { mode: "browser", zone: "America/New_York" } });
    expect(
      (await saveSettings({ db }, "u1", { clock: { mode: "utc", zone: "Europe/Lisbon" } })).clock,
    ).toEqual({ mode: "utc", zone: null });
    await expect(
      saveSettings({ db }, "u1", { clock: { mode: "zone", zone: "Mars/Olympus" } }),
    ).rejects.toThrow();
    expect(knownZone("Asia/Tokyo")).toBe(true);
    expect(knownZone("")).toBe(false);
  });

  test("never offer GitHub's no-reply address as where mail goes", async () => {
    const db = await testDb();
    await person(db, "u1", "1+alice@users.noreply.github.com");
    expect((await settingsOf({ db }, "u1")).email).toBeNull();
  });

  test("go with the person", async () => {
    const db = await testDb();
    await person(db);
    await saveSettings({ db }, "u1", { digest: "daily" });
    await db.delete(schema.user);
    expect(await db.select().from(schema.personSettings)).toEqual([]);
  });
});
