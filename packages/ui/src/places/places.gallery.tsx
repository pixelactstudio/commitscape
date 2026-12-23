import type { MyRepository, NeedItem } from "@commitscape/data";
import type { Gallery } from "../../gallery/story";
import { DAY, END, rnd } from "../../gallery/atlas";
import { AddRepositoryDialog, type Found } from "./AddRepositoryDialog";
import { PinSeventhDialog } from "./PinSeventhDialog";
import { weeksOfDays, type RepoSort } from "./repositories";
import { RepositoriesSkeleton } from "./RepositoriesSkeleton";
import { RepositoriesActions, RepositoriesView } from "./RepositoriesView";

const noop = () => {};
const NOW = END / 1000;
const AGO = (days: number) => NOW - (days * DAY) / 1000;

const daysOf = (seed: number, busy: number) => {
  const r = rnd(seed);
  return Array.from({ length: 365 }, (_, i) =>
    r() < busy ? Math.round(r() * 9 * (0.4 + i / 365)) : 0,
  );
};

const sum = (days: readonly number[]) => days.reduce((a, b) => a + b, 0);

const repo = (
  owner: string,
  name: string,
  seed: number,
  more: Partial<MyRepository> = {},
  busy = 0.55,
): MyRepository => {
  const days = daysOf(seed, busy);
  const yours = days.map((n) => Math.floor(n / 3));
  return {
    id: `${owner}/${name}`.toLowerCase(),
    owner,
    name,
    private: false,
    description: null,
    language: "TypeScript",
    stars: 12 * seed,
    account: owner,
    sources: ["installed"],
    state: "ready",
    progress: null,
    readAt: AGO(1),
    viewedAt: AGO(seed % 25),
    pinned: false,
    followed: false,
    left: false,
    days,
    yours,
    commits: sum(days),
    yourCommits: sum(yours),
    lastCommit: AGO(seed % 9),
    week: null,
    open: null,
    waiting: 0,
    ...more,
  };
};

const UNREAD: Partial<MyRepository> = {
  commits: null,
  days: null,
  yours: null,
  yourCommits: null,
  lastCommit: null,
  readAt: null,
};

const MINE: MyRepository[] = [
  repo("northwind", "atlas", 3, { pinned: true, waiting: 4, viewedAt: AGO(0) }, 0.85),
  repo("northwind", "atlas-cli", 5, { pinned: true, waiting: 1, private: true }),
  repo("mayachen", "mayachen.dev", 7, { pinned: true }, 0.3),
  repo("northwind", "lumen", 11),
  repo("northwind", "fenwick", 13, { ...UNREAD, state: "reading", progress: 42 }),
  repo("mayachen", "create-atlas", 17, { ...UNREAD, state: "queued" }),
  repo("mayachen", "csv-peek", 19, { ...UNREAD, state: "failed" }),
  repo("mayachen", "dotfiles", 23, { viewedAt: AGO(200), lastCommit: AGO(160) }, 0.08),
  repo("northwind", "examples", 29, { viewedAt: AGO(120) }, 0.2),
  repo("northwind", "ledger", 31, { private: true, viewedAt: AGO(90) }),
  repo("mayachen", "old-blog", 37, { state: "gone", viewedAt: AGO(400) }, 0.02),
  repo("mayachen", "kite", 41, { ...UNREAD, state: "unread", viewedAt: null }),
  repo("mayachen", "advent", 43, { left: true }),
];

const NEEDS: NeedItem[] = [
  {
    kind: "vulnerable",
    key: "v1",
    repo: "northwind/atlas",
    name: "vite",
    ecosystem: "npm",
    version: "5.0.2",
    severity: "high",
    fixed: "5.0.12",
    advisories: 1,
    at: AGO(2),
  },
  {
    kind: "hotspot",
    key: "h1",
    repo: "northwind/atlas-cli",
    path: "src/commands/build.ts",
    owner: "Jordan Ellis",
    ownerLast: AGO(140),
    yours: 3,
    commits: 41,
    at: AGO(5),
  },
];

const MANY: MyRepository[] = Array.from({ length: 64 }, (_, i) =>
  repo(
    i % 3 ? "northwind-engineering-platform" : "mayachen",
    i % 5 === 0 ? `a-repository-with-a-very-long-name-that-does-not-fit-${i}` : `service-${i}`,
    50 + i,
    { pinned: i < 6, waiting: i < 9 ? 3 : 0 },
  ),
);

const view = ({
  repositories = MINE,
  needs = NEEDS,
  sort = "visit" as RepoSort,
  query = "",
  whose = "all",
}: {
  repositories?: MyRepository[];
  needs?: NeedItem[] | null;
  sort?: RepoSort;
  query?: string;
  whose?: string;
}) => (
  <div className="bg-surface-sheet">
    <div className="flex justify-end gap-2 px-6 py-2 max-sm:px-4">
      <RepositoriesActions sort={sort} onSort={noop} onAdd={noop} />
    </div>
    <RepositoriesView
      repositories={repositories}
      needs={needs}
      login="mayachen"
      now={NOW}
      sort={sort}
      whose={whose}
      query={query}
      onWhose={noop}
      onQuery={noop}
      onAdd={noop}
      onPin={noop}
      onRead={noop}
      onLeave={noop}
      onCopy={noop}
    />
  </div>
);

const add = (address: string, found: Found, phone = false, error: string | null = null) => (
  <AddRepositoryDialog
    open
    onOpenChange={noop}
    address={address}
    onAddress={noop}
    found={found}
    busy={false}
    error={error}
    install="https://github.com/apps/commitscape/installations/new"
    onRead={noop}
    phone={phone}
  />
);

const FOUND: Found = {
  state: "found",
  full: "northwind/atlas",
  words: "Public, TypeScript, 8,900 commits, on GitHub since 2021",
};

const SIX = MINE.slice(0, 6).map((r, i) => ({
  id: r.id,
  name: r.name,
  weeks: r.days ? weeksOfDays(r.days) : null,
  viewedAt: AGO(i * 3),
}));

export default {
  title: "Repositories",
  stories: [
    { name: "Desktop", width: 1180, node: view({}) },
    { name: "Narrow", width: 760, node: view({}) },
    { name: "Phone", width: 390, node: view({}) },
    { name: "Sorted by commits", width: 1180, node: view({ sort: "commits" }) },
    { name: "Loading", width: 1180, node: <RepositoriesSkeleton /> },
    { name: "One", width: 1180, node: view({ repositories: MINE.slice(3, 4), needs: [] }) },
    { name: "Very many", width: 1180, node: view({ repositories: MANY, needs: [] }) },
    { name: "Very many, phone", width: 390, node: view({ repositories: MANY, needs: [] }) },
    { name: "Needs not read", width: 1180, node: view({ needs: null }) },
    { name: "Nothing matches", width: 1180, node: view({ query: "zzz" }) },
    { name: "Nothing matches, phone", width: 390, node: view({ query: "zzz" }) },
    { name: "Add, nothing typed", width: 1180, height: 720, node: add("", { state: "empty" }) },
    { name: "Add, found", width: 1180, height: 720, node: add("northwind/atlas", FOUND) },
    {
      name: "Add, private",
      width: 1180,
      height: 720,
      node: add("northwind/ledger", { state: "private", full: "northwind/ledger" }),
    },
    {
      name: "Add, nothing there",
      width: 1180,
      height: 720,
      node: add("northwind/atlsa", { state: "none", full: "northwind/atlsa" }),
    },
    {
      name: "Add, GitHub did not answer",
      width: 1180,
      height: 720,
      node: add("northwind/atlas", { state: "failed" }),
    },
    {
      name: "Add, phone",
      width: 390,
      height: 844,
      node: add("northwind/atlas", FOUND, true),
    },
    {
      name: "A seventh pin",
      width: 1180,
      height: 720,
      node: (
        <PinSeventhDialog wanted="ledger" pinned={SIX} now={NOW} onUnpin={noop} onClose={noop} />
      ),
    },
    {
      name: "A seventh pin, phone",
      width: 390,
      height: 844,
      node: (
        <PinSeventhDialog wanted="ledger" pinned={SIX} now={NOW} onUnpin={noop} onClose={noop} />
      ),
    },
  ],
} satisfies Gallery;
