import { expect, test } from "vite-plus/test";
import { shareCard } from "./share-card";

test("a shared page shows the Card nearest to what is on it", () => {
  expect(shareCard("")).toEqual({ kind: "people", file: "people.png" });
  expect(shareCard("?screen=risk&window=90d").file).toBe("land.png");
  expect(shareCard("?screen=releases&tag=v1.0.0").file).toBe("release.png?tag=v1.0.0");
  expect(shareCard("?screen=pulls").file).toBe("numbers.png");
});
