import { describe, expect, test } from "vite-plus/test";
import { reportPrefix, schema } from "@commitscape/server";
import { testDb } from "#/test/deps";
import { reportedOf } from "./reported";

const { repositories } = schema;

describe("which dependencies have a Report", () => {
  test("only public repositories with a Report, matched without case", async () => {
    const db = await testDb();
    await db.insert(repositories).values([
      {
        id: "acme/rocket",
        owner: "acme",
        name: "rocket",
        reportKey: reportPrefix("acme/rocket", "b1"),
      },
      {
        id: "acme/secret",
        owner: "acme",
        name: "secret",
        reportKey: reportPrefix("acme/secret", "b1"),
        isPrivate: true,
      },
      { id: "acme/empty", owner: "acme", name: "empty" },
    ]);
    expect(
      await reportedOf({ db }, [
        "Acme/Rocket",
        "acme/secret",
        "acme/empty",
        "nobody/here",
        "not a name",
        "a/b/c",
      ]),
    ).toEqual(["acme/rocket"]);
    expect(await reportedOf({ db }, [])).toEqual([]);
  });
});
