import { describe, expect, it } from "vite-plus/test";
import { failureOf } from "./failureWords";

describe("what a failed page says", () => {
  it("a sentence the Site wrote is shown as it is", () => {
    const words = "You have asked for many organisations this hour. Try again later.";
    expect(failureOf(new Error(words))).toEqual({
      title: "That did not work",
      words,
      ours: false,
    });
  });

  it("a request that never arrived is not called our fault", () => {
    const failure = failureOf(new TypeError("Failed to fetch"));
    expect(failure.ours).toBe(false);
    expect(failure.words).toContain("Check your connection");
  });

  it("anything else is ours, and its own words stay off the page", () => {
    for (const error of [new Error("connect ECONNREFUSED 127.0.0.1:5432"), "boom", null]) {
      const failure = failureOf(error);
      expect(failure.title).toBe("commitscape does not answer");
      expect(failure.ours).toBe(true);
      expect(failure.words).not.toContain("ECONNREFUSED");
    }
  });
});
