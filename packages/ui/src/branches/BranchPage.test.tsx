import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { BranchPage, branchOnGitHub, type BranchPageProps } from "./BranchPage";
import type { BranchFacts } from "./model";

const NOW = 1_800_000_000;

const facts: BranchFacts = {
  position: 130,
  name: "spike/#12 and 100%",
  author: "Oda Lindqvist",
  login: null,
  you: false,
  state: "flight",
  how: null,
  at: NOW - 3600,
  started: NOW - 86_400,
  ahead: 4,
  behind: 9,
  subject: "Try the idea",
  parent: null,
  pull: null,
  anchor: NOW,
  trunk: "main",
};

const page: BranchPageProps = {
  facts,
  github: "https://github.com/northwind/atlas",
  repo: "atlas",
  detail: { state: "missing" },
  conflicts: null,
  onBranches: () => {},
};

test("a branch whose commits were not kept still shows its facts and a way to read the changes on GitHub", () => {
  const html = renderToStaticMarkup(<BranchPage {...page} />);
  expect(html).toContain("4 commits that main does not have");
  expect(html).toContain("Oda Lindqvist");
  expect(html).toContain("https://github.com/northwind/atlas/compare/main...spike/%2312%20and%20100%25");
  expect(html).toContain("https://github.com/northwind/atlas/tree/spike/%2312%20and%20100%25");
});

test("the address of a branch on GitHub keeps its slashes and encodes the rest", () => {
  expect(branchOnGitHub("https://github.com/a/b", "t3/mobile access#1")).toBe(
    "https://github.com/a/b/tree/t3/mobile%20access%231",
  );
});

test("while the work of a branch is read its facts are already there and no way to GitHub's comparison is offered yet", () => {
  const html = renderToStaticMarkup(<BranchPage {...page} detail={{ state: "loading" }} />);
  expect(html).toContain("Oda Lindqvist");
  expect(html).not.toContain("compare/");
});
