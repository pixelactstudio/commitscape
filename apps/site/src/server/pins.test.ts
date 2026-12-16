import { describe, expect, test } from "vite-plus/test";
import { schema } from "@commitscape/server";
import { testDb } from "#/test/deps";
import { PIN_LIMIT, pinsOf, setPin } from "./pins";

async function withPerson(id = "u1") {
  const db = await testDb();
  await db.insert(schema.user).values({ id, name: id, email: `${id}@example.com` });
  return db;
}

const theirs = ["acme/One", "acme/two", "acme/three", "me/four", "me/five", "me/six", "me/seven"];

describe("pins", () => {
  test("a person pins their repositories and unpins one", async () => {
    const db = await withPerson();
    await setPin(db, "u1", "acme/two", true, theirs);
    await setPin(db, "u1", "ACME/one", true, theirs);
    expect(await pinsOf(db, "u1")).toEqual(["acme/one", "acme/two"].sort());
    expect(await setPin(db, "u1", "acme/two", false, theirs)).toEqual(["acme/one"]);
  });

  test("pinning twice keeps one pin", async () => {
    const db = await withPerson();
    await setPin(db, "u1", "me/four", true, theirs);
    expect(await setPin(db, "u1", "me/four", true, theirs)).toEqual(["me/four"]);
  });

  test("only the person's own repositories can be pinned", async () => {
    const db = await withPerson();
    await expect(setPin(db, "u1", "other/secret", true, theirs)).rejects.toMatchObject({
      status: 404,
    });
    expect(await pinsOf(db, "u1")).toEqual([]);
  });

  test("six pins at most", async () => {
    const db = await withPerson();
    for (const r of theirs.slice(0, PIN_LIMIT)) await setPin(db, "u1", r, true, theirs);
    await expect(setPin(db, "u1", "me/seven", true, theirs)).rejects.toMatchObject({
      status: 409,
    });
    expect(await pinsOf(db, "u1")).toHaveLength(PIN_LIMIT);
  });

  test("one person's pins are not another's", async () => {
    const db = await withPerson("u1");
    await db.insert(schema.user).values({ id: "u2", name: "u2", email: "u2@example.com" });
    await setPin(db, "u1", "me/four", true, theirs);
    expect(await pinsOf(db, "u2")).toEqual([]);
  });
});
