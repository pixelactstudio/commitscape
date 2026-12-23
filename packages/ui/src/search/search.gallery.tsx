import type { ReactNode } from "react";
import {
  ArrowUpRight,
  FileCheck02,
  FileCode01,
  Folder,
  GitBranch01,
  GitMerge,
  GitPullRequest,
  Globe01,
  Grid01,
  HomeLine,
  Link01,
  SwitchHorizontal01,
} from "@untitledui/icons";
import type { DataSource } from "@commitscape/data";
import type { Gallery } from "../../gallery/story";
import { TOTAL } from "../../gallery/atlas";
import { Avatar } from "../ds/Avatar";
import { cx } from "../ds/cx";
import { RepositoryTile } from "../ds/RepositoryTile";
import { FilePreview } from "./FilePreview";
import type { SearchGroup, SearchHit, SearchKindId } from "./model";
import { Answers, type SearchDialogProps } from "./SearchDialog";

const noop = () => {};

const hit = (
  id: string,
  title: string,
  detail: string | undefined,
  word: string,
  icon?: SearchHit["icon"],
): SearchHit => ({ id, kind: "file", title, detail, word, icon });

const week = (i: number) => (i % 7 === 0 ? 0 : ((i * 5) % 9) + (i > 40 ? 6 : 1));
const WEEKS = Array.from({ length: 52 }, (_, i) => week(i));

const DATA = {
  id: "gallery-search",
  get: async (path: string) =>
    path === "/api/file/facts"
      ? {
          counts: WEEKS,
          commits: 61,
          yours: { commits: 35, counts: WEEKS.map((n) => Math.round(n * 0.58)) },
          last: { time: 1_765_238_400, person: { id: 1, name: "Maya Chen" } },
        }
      : {
          lines: 1840,
          owners: [{ person: { id: 1, name: "Maya Chen" } }],
          coupled: [{ path: "src/router/loaders/loaders.test.ts" }],
        },
} as unknown as DataSource;

const loaders: SearchHit = {
  ...hit("f1", "loaders.ts", "src/router/loaders", "File", FileCode01),
  preview: () => (
    <FilePreview
      source={DATA}
      path="src/router/loaders/loaders.ts"
      window="1y"
      me={1}
      onMap={noop}
      onCopy={noop}
    />
  ),
};

const typed: SearchGroup[] = [
  {
    id: "files",
    label: "Files and folders",
    hits: [
      loaders,
      hit("f2", "loaders.test.ts", "src/router/loaders", "File", FileCode01),
      hit("f3", "loaders", "src/router, 36k lines, yours", "Folder", Folder),
    ],
  },
  {
    id: "pulls",
    label: "Pull requests",
    hits: [
      hit(
        "p1",
        "Show the nearest boundary when a loader throws",
        "#2843, yours, merged today",
        "Merged",
        GitPullRequest,
      ),
      hit(
        "p2",
        "Split loaders.ts into read and revalidate",
        "#2834, yours",
        "Merged",
        GitPullRequest,
      ),
    ],
  },
  {
    id: "branches",
    label: "Branches",
    hits: [hit("b1", "split-loaders", "merged yesterday, can go", "Branch", GitBranch01)],
  },
];

const opened: SearchGroup[] = [
  {
    id: "lately",
    label: "Lately",
    hits: [
      hit(
        "l1",
        "Server actions for nested forms",
        "#2852 in northwind/atlas",
        "Open",
        GitPullRequest,
      ),
      {
        ...hit("l2", "quarry-labs/ledger", "1 waits for you", "Repository"),
        lead: <RepositoryTile weeks={TOTAL.slice(-52)} size={24} />,
      },
      {
        ...hit("l3", "Jordan Ellis", "@jordanellis", "Person"),
        lead: <Avatar name="Jordan Ellis" login={null} size={24} />,
      },
    ],
  },
  {
    id: "here",
    label: "On this page",
    hits: [
      hit("d1", "Compare atlas with another repository", undefined, "Do", SwitchHorizontal01),
      hit("d2", "Copy a link to this page", undefined, "Do", Link01),
    ],
  },
  {
    id: "go",
    label: "Go to",
    hits: [
      hit("g1", "Home", "6 wait for you", "Page", HomeLine),
      hit("g2", "Repositories", "27", "Page", Grid01),
      hit("g3", "Proof of work", undefined, "Page", FileCheck02),
    ],
  },
];

const oneKind: SearchGroup[] = [
  {
    id: "open",
    label: "Open",
    hits: [
      hit(
        "o1",
        "#2852",
        "Server actions for nested forms, Priya Nair",
        "Waits for you",
        GitPullRequest,
      ),
      hit("o2", "#2847", "Stream errors past the shell, yours", "Waits for you", GitPullRequest),
      hit("o3", "#2838", "Drop the Node 18 shims, yours", "Ready", GitPullRequest),
    ],
  },
  {
    id: "merged",
    label: "Merged",
    hits: [
      hit("m1", "#2851", "Cache the route manifest, Jordan Ellis", "Today", GitMerge),
      hit(
        "m2",
        "#2845",
        "Accept form data over two megabytes in actions, Priya Nair",
        "Today",
        GitMerge,
      ),
    ],
    note: "and more of #28. Type the next number",
  },
];

const notYours: SearchGroup[] = [
  {
    id: "github",
    label: "On GitHub",
    hits: [
      {
        ...hit("r1", "loom-ui/loom", "public, 2,140 stars", "Read it", Globe01),
        enter: "read it",
      },
    ],
  },
];

const inside: SearchGroup[] = [
  {
    id: "ways",
    label: "",
    hits: [
      {
        ...hit(
          "w1",
          "Search inside the files of atlas on GitHub",
          undefined,
          "Opens GitHub",
          ArrowUpRight,
        ),
        enter: "search GitHub",
      },
    ],
  },
];

const base: Omit<SearchDialogProps, "open" | "onOpenChange"> = {
  query: "",
  onQuery: noop,
  typed: "",
  kind: null,
  onKind: noop,
  kinds: ["file", "pull"] as SearchKindId[],
  groups: [],
  onPick: noop,
};

function Box({ wide = false, children }: { wide?: boolean; children: ReactNode }) {
  return (
    <div
      className={cx(
        "flex flex-col overflow-hidden rounded-xl border border-line-strong bg-surface-raised shadow-pop",
        wide ? "h-130 w-235" : "h-140 w-166",
      )}
    >
      {children}
    </div>
  );
}

const story = (
  name: string,
  props: Partial<Omit<SearchDialogProps, "open" | "onOpenChange">>,
  wide = false,
) => ({
  name,
  width: wide ? 940 : 664,
  node: (
    <Box wide={wide}>
      <Answers {...base} {...props} onClose={noop} />
    </Box>
  ),
});

export default {
  title: "Search",
  stories: [
    story("Opened", { groups: opened }),
    story("Typed", { query: "load", typed: "load", groups: typed }),
    story(
      "Over a page",
      {
        query: "load",
        typed: "load",
        groups: typed,
        preview: true,
        note: "Names only. GitHub searches inside files",
      },
      true,
    ),
    story("One kind", { query: "#28", typed: "28", kind: "pull", groups: oneKind }),
    story("Not one of yours", { query: "loom-ui/loom", typed: "loom-ui/loom", groups: notYours }),
    story("Nothing found", {
      query: "zebra",
      typed: "zebra",
      groups: inside,
      nothing: {
        title: "Nothing in atlas or your other repositories is called “zebra”",
        text: "Names of files, people, pull requests, commits, releases, branches and packages were searched, not the text inside files.",
      },
    }),
    {
      name: "Phone",
      width: 390,
      height: 844,
      node: (
        <div className="flex h-211 flex-col">
          <Answers
            {...base}
            query="load"
            typed="load"
            groups={typed}
            phoneGroups={[
              { id: "near", label: "In atlas", hits: typed.flatMap((g) => g.hits).slice(0, 4) },
              { id: "far", label: "Elsewhere", hits: typed.flatMap((g) => g.hits).slice(4) },
            ]}
            onClose={noop}
          />
        </div>
      ),
    },
  ],
} satisfies Gallery;
