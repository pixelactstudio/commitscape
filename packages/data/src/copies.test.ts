import { describe, expect, it } from "vite-plus/test";
import { askedName, repositoriesIn, withoutRepositories } from "./copies";

describe("a question a Copy keeps the answer to", () => {
  it("has one name whatever order its parts come in, without what was left out", () => {
    expect(askedName("pulls", { window: "all", state: "open", q: undefined })).toBe(
      askedName("pulls", { state: "open", window: "all" }),
    );
    expect(askedName("branches")).toBe("branches");
    expect(askedName("pull", 7)).not.toBe(askedName("pull", 71));
  });
});

it("knows every repository a value is about", () => {
  expect(
    repositoriesIn({
      identity: { login: "ann", name: "Ann" },
      repositories: [{ owner: "Acme", name: "Rocket" }],
      prs: [{ repo: "acme/site" }, { repo: "" }],
      rows: [{ name: "fuel", remote: "acme/fuel" }],
      between: { a: { repo: "bad name/x" } },
      achievements: [
        { detail: "acme/star#12, −10,400" },
        { detail: "a private repository" },
        { detail: null },
      ],
    }).sort(),
  ).toEqual(["acme/fuel", "acme/rocket", "acme/site", "acme/star"]);
});

describe("a Copy without a repository that closed", () => {
  const gone = ["Acme/Rocket"];

  it("leaves out the smallest entry of a list that has it, and nothing else", () => {
    const profile = {
      identity: { login: "ann" },
      repositories: [
        { owner: "acme", name: "rocket", commits: 4 },
        { owner: "acme", name: "rocket-fuel", commits: 2 },
      ],
      years: [{ year: 2026, commits: 6, top: [{ repo: "acme/rocket" }, { repo: "acme/site" }] }],
    };
    expect(withoutRepositories(profile, gone)).toEqual({
      identity: { login: "ann" },
      repositories: [{ owner: "acme", name: "rocket-fuel", commits: 2 }],
      years: [{ year: 2026, commits: 6, top: [{ repo: "acme/site" }] }],
    });
  });

  it("finds it in words, links, encoded links and record keys, in any case", () => {
    const said = {
      list: [
        "Most work went into ACME/rocket.",
        "https://github.com/acme/rocket/pull/3",
        "https://x.example/?r=acme%2Frocket",
        "git@github.com:acme/rocket.git",
        "acme/rocket2 and my-acme/rocket and acme/rocket.js",
      ],
      languages: { "acme/rocket": "Rust", "acme/site": "TypeScript" },
    };
    expect(withoutRepositories(said, gone)).toEqual({
      list: ["acme/rocket2 and my-acme/rocket and acme/rocket.js"],
      languages: { "acme/site": "TypeScript" },
    });
  });

  it("shows nothing when it is named outside every list", () => {
    expect(withoutRepositories({ best: { repo: "acme/rocket" }, rows: [] }, gone)).toBeNull();
    expect(withoutRepositories("acme/rocket", gone)).toBeNull();
  });

  it("is unchanged when nothing closed", () => {
    const value = { rows: [{ repo: "acme/rocket" }] };
    expect(withoutRepositories(value, [])).toBe(value);
    expect(withoutRepositories(value, ["acme/other"])).toEqual(value);
  });

  it("does not let a repository's name act as a pattern", () => {
    expect(withoutRepositories(["acmexrocket", "acme/r.cket"], ["acme/r.cket"])).toEqual([
      "acmexrocket",
    ]);
  });
});
