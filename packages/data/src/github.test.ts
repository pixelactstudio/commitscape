import { expect, test } from "vite-plus/test";
import { parseGitHub, parseTarget } from "./github";

test("a GitHub link or owner/name, in the forms people paste", () => {
  const rg = { owner: "BurntSushi", name: "ripgrep" };
  expect(parseGitHub("https://github.com/BurntSushi/ripgrep")).toEqual(rg);
  expect(parseGitHub("  github.com/BurntSushi/ripgrep/tree/master/crates ")).toEqual(rg);
  expect(parseGitHub("git@github.com:BurntSushi/ripgrep.git")).toEqual(rg);
  expect(parseGitHub("BurntSushi/ripgrep")).toEqual(rg);
  expect(parseGitHub("https://github.com/BurntSushi/ripgrep?tab=readme")).toEqual(rg);
});

test("anything else is not a repository", () => {
  expect(parseGitHub("https://gitlab.com/a/b")).toBeNull();
  expect(parseGitHub("ripgrep")).toBeNull();
  expect(parseGitHub("a/..")).toBeNull();
  expect(parseGitHub("a b/c")).toBeNull();
});

test("a person or a repository, from what someone types", () => {
  expect(parseTarget("torvalds")).toEqual({ kind: "person", login: "torvalds" });
  expect(parseTarget(" @gaearon ")).toEqual({ kind: "person", login: "gaearon" });
  expect(parseTarget("https://github.com/BurntSushi")).toEqual({
    kind: "person",
    login: "BurntSushi",
  });
  expect(parseTarget("github.com/BurntSushi/")).toEqual({ kind: "person", login: "BurntSushi" });
  expect(parseTarget("BurntSushi/ripgrep")).toEqual({
    kind: "repository",
    owner: "BurntSushi",
    name: "ripgrep",
  });
  expect(parseTarget("https://github.com/facebook/react/pulls")).toEqual({
    kind: "repository",
    owner: "facebook",
    name: "react",
  });
  expect(parseTarget("-bad")).toBeNull();
  expect(parseTarget("a--b")).toBeNull();
  expect(parseTarget("")).toBeNull();
});
