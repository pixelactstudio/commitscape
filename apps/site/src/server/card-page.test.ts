import { describe, expect, test } from "vite-plus/test";
import { suggestionsOf } from "./card-page";

const repo = (owner: string, name: string, commits: number) => ({ owner, name, commits });

describe("what the choosers of the Cards page offer", () => {
  const worked = [
    repo("acme", "rocket", 1_204),
    repo("Mia", "dotfiles", 31),
    repo("acme", "anvil", 1),
    repo("zed", "one", 7),
  ];

  test("lists the repositories in the order given, each with its commits", () => {
    const { repositories } = suggestionsOf(worked, "mia", []);
    expect(repositories.map((r) => r.value)).toEqual([
      "acme/rocket",
      "Mia/dotfiles",
      "acme/anvil",
      "zed/one",
    ]);
    expect(repositories.map((r) => r.hint)).toEqual([
      "1,204 commits",
      "31 commits",
      "1 commit",
      "7 commits",
    ]);
  });

  test("lists the owners that are not the person, with how many of their repositories", () => {
    const { organisations } = suggestionsOf(worked, "mia", []);
    expect(organisations).toEqual([
      { value: "acme", label: "acme", hint: "2 repositories" },
      { value: "zed", label: "zed", hint: "1 repository" },
    ]);
  });

  test("names the people they work with", () => {
    expect(suggestionsOf([], "mia", ["bo", "cy"]).people).toEqual([
      { value: "bo", label: "@bo" },
      { value: "cy", label: "@cy" },
    ]);
  });

  test("offers no more than forty repositories", () => {
    const many = Array.from({ length: 90 }, (_, i) => repo("acme", `r${i}`, 90 - i));
    expect(suggestionsOf(many, "mia", []).repositories).toHaveLength(40);
  });
});
