import { GIT_FORMAT, type GitBranchDetail, type GitConflict } from "@commitscape/data";
import { DAY, END } from "../../gallery/atlas/random";
import type { Gallery } from "../../gallery/story";
import { BranchPage, NoBranch, type BranchPageProps } from "./BranchPage";
import type { BranchFacts } from "./model";

const NOW = END / 1000;
const DAYS = DAY / 1000;
const noop = () => {};

const facts: BranchFacts = {
  position: 3,
  name: "feat/columnar-cache",
  author: "Oda Lindqvist",
  login: null,
  you: false,
  state: "flight",
  how: null,
  at: NOW - 3 * 3600,
  started: NOW - 9 * DAYS,
  ahead: 14,
  behind: 52,
  subject: "Add the cache header to the page format",
  parent: null,
  pull: { number: 2851, state: "OPEN", title: "Columnar cache for the planner", mergedAt: null },
  now: NOW,
  trunk: "main",
  kept: null,
};

const authors = ["Oda Lindqvist", "Nikola Brandt", "Oda Lindqvist"];

const detail: GitBranchDetail = {
  v: GIT_FORMAT,
  name: facts.name,
  against: "main",
  commits: Array.from({ length: 14 }, (_, i) => ({
    sha: `${i}c0de41`.padEnd(40, "0"),
    subject: [
      "Add the cache header to the page format",
      "Read the header before the first page",
      "Keep the cache across a restart",
      "Test the header against old files",
    ][i % 4]!,
    author: authors[i % 3]!,
    at: NOW - (3 + i * 14) * 3600,
  })),
  commitsTotal: 14,
  files: [
    ["engine/cache/header.rs", 212, 14],
    ["engine/cache/page.rs", 144, 61],
    ["engine/planner/scan.rs", 88, 40],
    ["engine/cache/header_test.rs", 120, 0],
    ["docs/cache.md", 36, 4],
    ["assets/cache-layout.png", null, null],
  ].map(([path, added, removed]) => ({
    path: path as string,
    added: added as number | null,
    removed: removed as number | null,
  })),
  filesTotal: 23,
  added: 812,
  removed: 190,
};

const conflicts: GitConflict[] = [
  {
    path: "engine/planner/scan.rs",
    commits: 4,
    last: NOW - 2 * DAYS,
    name: "Ama Boateng",
    login: null,
  },
  {
    path: "engine/cache/page.rs",
    commits: 1,
    last: NOW - 6 * DAYS,
    name: "Rosa Iglesias",
    login: null,
  },
];

const page: BranchPageProps = {
  facts,
  github: "https://github.com/northwind/atlas",
  repo: "atlas",
  detail: { state: "kept", detail },
  conflicts,
  onBranches: noop,
};

const merged: BranchFacts = {
  ...facts,
  name: "factory/repro-63967",
  state: "merged",
  how: "Squashed",
  ahead: 0,
  behind: 0,
  at: NOW - 2 * 3600,
  pull: {
    number: 2840,
    state: "MERGED",
    title: "Reproduce the stale read",
    mergedAt: NOW - 2 * 3600,
  },
};

const old: BranchFacts = {
  ...facts,
  name: "spike/old-idea",
  state: "abandoned",
  at: NOW - 400 * DAYS,
  started: NOW - 460 * DAYS,
  pull: null,
  ahead: 3,
  behind: 1_204,
};

const gallery: Gallery = {
  title: "Pages/Branch",
  stories: [
    { name: "A branch in flight", width: 1198, node: <BranchPage {...page} /> },
    { name: "At tablet", width: 726, node: <BranchPage {...page} /> },
    { name: "On a phone", width: 390, node: <BranchPage {...page} /> },
    {
      name: "Merged, so it can go",
      width: 1198,
      node: <BranchPage {...page} facts={merged} detail={{ state: "missing" }} conflicts={null} />,
    },
    {
      name: "Abandoned, its commits not kept",
      width: 1198,
      node: <BranchPage {...page} facts={old} detail={{ state: "missing" }} conflicts={null} />,
    },
    {
      name: "Read from GitHub, the list cut",
      width: 1198,
      node: (
        <BranchPage
          {...page}
          facts={old}
          detail={{
            state: "kept",
            detail: { ...detail, commitsTotal: 312 },
            live: true,
            cut: true,
          }}
          conflicts={null}
        />
      ),
    },
    {
      name: "Signed out, so nothing is read",
      width: 1198,
      node: <BranchPage {...page} facts={old} detail={{ state: "signed-out" }} conflicts={null} />,
    },
    {
      name: "GitHub no longer has it",
      width: 1198,
      node: (
        <BranchPage
          {...page}
          facts={old}
          detail={{
            state: "failed",
            message: "GitHub no longer has this branch. It was deleted after the last read.",
          }}
          conflicts={null}
        />
      ),
    },
    {
      name: "Reading",
      width: 1198,
      node: <BranchPage {...page} detail={{ state: "loading" }} conflicts={null} />,
    },
    {
      name: "No such branch",
      width: 1198,
      node: <NoBranch name="feat/gone-since" onBranches={noop} />,
    },
  ],
};

export default gallery;
