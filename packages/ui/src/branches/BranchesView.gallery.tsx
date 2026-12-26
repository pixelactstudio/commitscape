import { BRANCHES, DELETABLE } from "../../gallery/atlas/repository";
import { PEOPLE } from "../../gallery/atlas/history";
import { KESTREL_BRANCHES } from "../../gallery/atlas/owner";
import { DAY, END } from "../../gallery/atlas/random";
import type { Gallery } from "../../gallery/story";
import { PageFailed } from "../ds/frame/Frame";
import { BranchesSkeleton } from "../screens/Branches";
import { BranchesView } from "./BranchesView";
import { silentBranches, type BranchRow, type Branches, type MergedRow } from "./model";

const NOW = END / 1000;
const DAYS = DAY / 1000;

const AUTHORS: Record<string, string> = {
  "columnar-cache": "Oda Lindqvist",
  "edge-scheduler": "Nikola Brandt",
  "tiered-storage": "Bartholomew Featherstonehaugh-Kowalczyk",
  "query-hints": "Bartholomew Featherstonehaugh-Kowalczyk",
  "rust-bindings": "Ama Boateng",
  "new-planner": "Oda Lindqvist",
  "arm64-simd": "Ama Boateng",
  "wasm-host": "Nikola Brandt",
  "lease-rework": "Rosa Iglesias",
};

const STATE = { "In flight": "flight", Waiting: "waiting", Abandoned: "abandoned" } as const;

const row = (
  name: string,
  author: string,
  days: number,
  started: number,
  ahead: number,
  behind: number,
  state: BranchRow["state"],
  pull: number | null,
  position: number,
): BranchRow => ({
  position,
  name,
  author,
  login: null,
  you: author === PEOPLE.maya,
  at: NOW - days * DAYS,
  days,
  started: NOW - started * DAYS,
  ahead,
  behind,
  state,
  pull,
  moved: NOW - days * DAYS,
  kept: pull === null ? null : "open-pull",
});

const atlasOpen = BRANCHES.map((b, i) =>
  row(b.name, PEOPLE[b.who], b.lastCommit, b.started, b.ahead, b.behind, STATE[b.state], b.pull, i),
).sort((a, b) => a.days - b.days);

const merged: MergedRow[] = [
  ...DELETABLE.map(([name, who, days, how, pull]) => ({
    name,
    author: PEOPLE[who],
    login: null,
    how: how as MergedRow["how"],
    pull,
    at: NOW - days * DAYS,
    kept: null,
  })),
  ...Array.from({ length: 99 }, (_, i) => ({
    name: `feat/older-work-${i + 1}`,
    author: PEOPLE.jordan,
    login: null,
    how: "Merged" as const,
    pull: 2600 - i,
    at: NOW - (100 + i) * DAYS,
    kept: null,
  })),
];

const read = { trunk: "main", anchor: NOW, now: NOW, pullsRead: true, everPulled: true };

const atlas: Branches = { ...read, open: atlasOpen, merged, bots: 0 };

const atlasSilent = silentBranches(
  atlas,
  (["morgan", "tomas", "ines"] as const).map((who, id) => ({
    person: { id, name: PEOPLE[who], colour: null, login: null },
    commits: 1,
    co_authored: 0,
    active_days: 1,
    first: 0,
    last: NOW - (who === "tomas" ? 640 : 200) * DAYS,
    lines_added: null,
    lines_removed: null,
    areas: 0,
    identities: 1,
    state: null,
    last_commit: NOW - (who === "tomas" ? 640 : 200) * DAYS,
    bulk: 0,
  })),
);

const CHANGED: Record<string, string> = {
  "deno-edge": "Kenji",
  "devtools-v2": "Jordan",
  "plural-compiler": "Riley",
};

const kestrel: Branches = {
  ...read,
  open: KESTREL_BRANCHES.map((b, i) =>
    row(
      b.name ?? `spike/idea-${i}`,
      AUTHORS[b.name ?? ""] ?? PEOPLE.hiroko,
      b.lastCommit,
      b.lastCommit * 1.4 + 3,
      b.ahead,
      b.ahead * 40 + 300,
      STATE[b.state],
      b.state === "In flight" && i < 12 ? 91187 + i : null,
      i,
    ),
  ).sort((a, b) => a.days - b.days),
  merged: merged.slice(0, 6),
  bots: 0,
};

const talk: Branches = {
  ...read,
  open: [row("talks-page", PEOPLE.maya, 2 / 24, 2, 5, 3, "flight", null, 0)],
  merged: [],
  bots: 0,
};

const view = (data: Branches, more: Partial<Parameters<typeof BranchesView>[0]> = {}) => (
  <BranchesView
    data={data}
    github="https://github.com/northwind/atlas"
    repo="atlas"
    silent={[]}
    {...more}
  />
);

const full = view(atlas, {
  silent: atlasSilent,
  changedBy: (b) => `${CHANGED[b.name]} changed the same files last.`,
  forks: "39 more open pull requests come from forks, so their branches are not in atlas.",
});

const gallery: Gallery = {
  title: "Pages/Branches",
  stories: [
    { name: "Atlas", width: 1198, node: full },
    { name: "Atlas, 820 wide", width: 726, node: full },
    { name: "Atlas on a phone", width: 390, node: full },
    { name: "3,906 branches", width: 1198, node: view(kestrel, { repo: "kestrel" }) },
    {
      name: "300 branches",
      width: 1198,
      node: view({ ...kestrel, open: kestrel.open.slice(0, 300) }, { repo: "kestrel" }),
    },
    {
      name: "30 branches",
      width: 1198,
      node: view({ ...kestrel, open: kestrel.open.slice(0, 30) }, { repo: "kestrel" }),
    },
    {
      name: "Three branches",
      width: 1198,
      node: view({ ...atlas, open: atlas.open.slice(0, 3) }),
    },
    {
      name: "One person's branches",
      width: 1198,
      node: view(kestrel, { repo: "kestrel", group: "oda lindqvist" }),
    },
    { name: "3,906 on a phone", width: 390, node: view(kestrel, { repo: "kestrel" }) },
    { name: "Only one", width: 1198, node: view(talk, { repo: "mayachen.dev" }) },
    {
      name: "None",
      width: 1198,
      node: view({ ...read, open: [], merged: [], bots: 0 }),
    },
    { name: "Nothing found", width: 1198, node: view(atlas, { find: "kafka" }) },
    { name: "Loading", width: 1198, node: <BranchesSkeleton /> },
    {
      name: "Failed",
      width: 1198,
      node: <PageFailed words="The branches could not be read." onRetry={() => {}} />,
    },
  ],
};

export default gallery;
