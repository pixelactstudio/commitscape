import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { GIT_FORMAT, type GitBranchDetail } from "@commitscape/data";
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
  now: NOW,
  trunk: "main",
  kept: "unread",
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
  expect(html).toContain(
    "https://github.com/northwind/atlas/compare/main...spike/%2312%20and%20100%25",
  );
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

const read: GitBranchDetail = {
  v: GIT_FORMAT,
  name: "spike/#12 and 100%",
  against: "main",
  commits: [
    { sha: "a".repeat(40), subject: "Try the idea", author: "Oda Lindqvist", at: NOW - 3600 },
  ],
  commitsTotal: 300,
  files: [{ path: "src/idea.ts", added: 12, removed: 3 }],
  filesTotal: 1,
  added: 12,
  removed: 3,
};

test("a branch read from GitHub lists its commits and files, and says how far the list goes when it was cut", () => {
  const whole = renderToStaticMarkup(
    <BranchPage {...page} detail={{ state: "kept", detail: read, live: true, cut: false }} />,
  );
  expect(whole).toContain("Try the idea");
  expect(whole).toContain("idea.ts");
  expect(whole).not.toContain("GitHub lists no more than");
  const cut = renderToStaticMarkup(
    <BranchPage {...page} detail={{ state: "kept", detail: read, live: true, cut: true }} />,
  );
  expect(cut).toContain("The first 1 it made, newest first.");
  expect(cut).toContain("GitHub lists no more than 250 commits and 300 files of a comparison.");
  expect(cut).toContain("compare/main...spike/%2312%20and%20100%25");
});

test("someone signed out is told to sign in, and a failed read says why, each with the way to GitHub", () => {
  const out = renderToStaticMarkup(<BranchPage {...page} detail={{ state: "signed-out" }} />);
  expect(out).toContain("Sign in with GitHub to read them.");
  expect(out).toContain("compare/main...");
  const failed = renderToStaticMarkup(
    <BranchPage
      {...page}
      detail={{
        state: "failed",
        message: "GitHub no longer has this branch. It was deleted after the last read.",
      }}
    />,
  );
  expect(failed).toContain("GitHub no longer has this branch.");
  expect(failed).toContain("compare/main...");
});
