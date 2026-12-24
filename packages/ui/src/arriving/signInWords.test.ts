import { describe, expect, it } from "vite-plus/test";
import { placeOf, problemOf, signInWords } from "./signInWords";

const HOME = "/dashboard";

describe("the sign-in page's words", () => {
  it("names a repository only from a well-formed address", () => {
    expect(placeOf("/gh/loom-ui/loom?screen=people", HOME)).toEqual({
      kind: "repository",
      owner: "loom-ui",
      name: "loom",
    });
    expect(placeOf("/gh/loom-ui/lo om", HOME)).toEqual({ kind: "other", where: "That page" });
    expect(placeOf("/u/alice/work", HOME)).toEqual({ kind: "other", where: "@alice" });
    expect(placeOf(HOME, HOME)).toEqual({ kind: "other", where: null });
  });

  it("says the same thing for every repository", () => {
    const words = (name: string) =>
      signInWords({ kind: "repository", owner: "acme", name }, null).text;
    expect(words("secret")).toBe(words("react"));
    expect(words("secret")).not.toMatch(/read it here|already|yet/);
  });

  it("puts what went wrong where the title was", () => {
    expect(problemOf("access_denied")).toBe("cancelled");
    expect(problemOf("something_else")).toBe("refused");
    expect(problemOf(undefined)).toBeNull();
    const words = signInWords({ kind: "repository", owner: "a", name: "b" }, "cancelled");
    expect(words.title).toEqual(["You are not signed in"]);
    expect(words.note).toBe("Nothing was read.");
  });
});
