import { useState, type ReactNode } from "react";
import {
  Activity,
  ActivityHeart,
  FileX02,
  Folder,
  GitBranch01,
  GitCommit,
  GitPullRequest,
  Hexagon01,
  Map01,
  Package,
  Scales02,
  ShieldTick,
  Tag01,
  Users01,
} from "@untitledui/icons";
import type { Gallery } from "../../gallery/story";
import { TOTAL } from "../../gallery/atlas";
import { Button } from "../ds/Button";
import { Frame } from "../ds/frame/Frame";
import type { FrameNav } from "../ds/frame/model";
import { PageBar } from "../ds/frame/PageBar";
import { WindowControl } from "../ds/frame/WindowControl";
import { ViewTab } from "../ds/ViewTab";
import { CodePanel } from "./CodePanel";
import { byYear, linesOf, notesOf, partsOf, thisYear } from "./fileModel";
import { FilesView, RowsLoading, type FilesViewProps } from "./FilesView";
import { FileView } from "./FileView";
import { FileHistory, Plain } from "./FileStates";
import { CodeLoading } from "./File";
import { filesSize, filesTitle, stripOf, treeRows, type Opened } from "./model";
import {
  FOLDERS_ANSWER,
  LOADERS_FACTS,
  NOW,
  ROUTER_FACTS,
  SAMPLE_BLAME,
  SAMPLE_TEXT,
  YOU,
  YOURS_ANSWER,
  personOf,
} from "./sample";
import { Story, type StoryProps } from "./Story";
import { fileSentence } from "./words";

const noop = () => {};
const weeks = TOTAL.slice(-52);

const nav = (page: string): FrameNav => {
  const entry = (
    label: string,
    icon: FrameNav["groups"][number]["items"][number]["icon"],
    count?: number,
  ) => ({
    id: label,
    label,
    icon,
    href: "#",
    count,
    current: label === "Files",
  });
  return {
    home: "#",
    onSearch: noop,
    top: [],
    groups: [
      {
        items: [
          entry("Overview", Map01),
          entry("Terrain", Hexagon01),
          entry("People", Users01),
          entry("Activity", Activity),
        ],
      },
      {
        label: "Work",
        items: [
          entry("Pull requests", GitPullRequest, 47),
          entry("Commits", GitCommit),
          entry("Branches", GitBranch01, 12),
          entry("Releases", Tag01),
        ],
      },
      {
        label: "Code",
        items: [
          entry("Files", Folder),
          entry("Risk", ShieldTick),
          entry("Dependencies", Package, 3),
          entry("Vitals", ActivityHeart),
        ],
      },
    ],
    switcher: { kind: "repository", owner: "northwind", name: "atlas", weeks, choices: [] },
    account: { name: "Maya Chen", login: null, items: [] },
    read: { words: "Read 5 minutes ago", sha: "a91f3c2" },
    place: "northwind/atlas",
    page,
    homeEntry: { href: "#", waiting: 6 },
    others: [],
  };
};

const bar = (
  <PageBar
    title="Files"
    actions={
      <>
        <WindowControl
          label="12 months"
          since="since 10 Dec 2025"
          spans={[]}
          value="1y"
          range={null}
          onSpan={noop}
        />
        <Button>Open on GitHub</Button>
      </>
    }
  />
);

const open = new Set(["router/", "router/loaders/"]);
const opened = new Map<string, Opened>([
  ["router/", { state: "ready", facts: ROUTER_FACTS }],
  ["router/loaders/", { state: "ready", facts: LOADERS_FACTS }],
]);

const base: FilesViewProps = {
  title: filesTitle(FOLDERS_ANSWER),
  note: filesSize(FOLDERS_ANSWER),
  strip: stripOf(FOLDERS_ANSWER),
  place: "",
  selected: "router/loaders/",
  mode: "folders",
  onMode: noop,
  hotspots: FOLDERS_ANSWER.hotspots,
  q: "",
  onFind: noop,
  filters: {
    who: { name: "Main owner", value: null, options: [] },
    lang: { name: "Language", value: null, options: [] },
    role: { name: "Role", value: null, options: [] },
  },
  onFilter: noop,
  rows: treeRows({
    told: FOLDERS_ANSWER,
    open,
    opened,
    all: new Set(),
    yours: YOURS_ANSWER,
    root: null,
  }),
  found: null,
  instead: null,
  columns: "12 months",
  per: "week",
  now: NOW,
  since: null,
  busy: false,
  isYou: (p) => p.id === YOU,
  onOpenFolder: noop,
  onMore: noop,
  onRetry: noop,
  onFile: noop,
  folderHref: () => undefined,
  fileHref: () => undefined,
  personHref: () => undefined,
};

const filesPage = (props: Partial<FilesViewProps> = {}) => (
  <Frame nav={nav("Files")}>
    {bar}
    <FilesView {...base} {...props} />
  </Frame>
);

const lines = linesOf(SAMPLE_TEXT);
const painted = byYear(SAMPLE_BLAME, lines.length);
const notes = new Map(
  notesOf(SAMPLE_BLAME, NOW, (p) => p.login === "maya").map((n) => [
    n.line,
    { words: n.words, title: n.title, onOpen: noop },
  ]),
);

const you = personOf("maya");
const owner = (p: Parameters<typeof personOf>[0], commits: number) => ({
  person: personOf(p),
  commits,
  state: "active" as const,
  you: p === "maya",
});

const coupled = (path: string, degree: number) => ({
  path,
  role: "code",
  together: Math.round(degree * 61),
  degree,
  share: degree,
  partner_share: degree,
  strength: "strong" as const,
  kind: "pair" as const,
});

const story: StoryProps = {
  owners: {
    main: owner("maya", 35),
    rows: [owner("maya", 35), owner("jordan", 17), owner("priya", 6)],
    total: 5,
    others: 3,
    big: { window: false, ever: false },
  },
  span: "in 12 months",
  coupled: [
    coupled("router/loaders/loaders.test.ts", 0.64),
    coupled("router/match/matcher.ts", 0.51),
    coupled("render/stream/stream.ts", 0.28),
    coupled("build/graph/manifest.ts", 0.19),
  ],
  pulls: [{ number: 2852, title: "Server actions for nested forms", state: "merged" }],
  history: {
    counts: LOADERS_FACTS.rows[0]!.counts,
    mine: LOADERS_FACTS.rows[0]!.yours!.counts,
    start: "2025-12-15",
    per: "week",
    commits: 61,
    yours: 35,
  },
  facts: [
    { name: "Fixes", value: "19 of 61", detail: "31%. The repository: 28%" },
    { name: "First commit", value: "2 Apr 2019", detail: `By ${personOf("tomas").name}` },
    { name: "Released in", value: "62 of 62 tags", detail: "Since v0.0.0" },
  ],
  reviewers: [],
  note: null,
};

function Panel({ state = "ready" as "ready" | "loading" | "none" }) {
  const [chosen, setChosen] = useState<[number, number] | null>(null);
  return (
    <CodePanel
      lines={lines}
      tokens={null}
      parts={partsOf(lines, "typescript")}
      mode="year"
      onMode={noop}
      colours={
        state === "ready"
          ? { state, painted }
          : state === "loading"
            ? { state }
            : { state, words: "Who wrote each line could not be read.", retry: noop }
      }
      fresh={thisYear(SAMPLE_BLAME, lines.length, NOW)}
      now={NOW}
      notes={state === "ready" ? notes : new Map()}
      chosen={chosen}
      onChoose={(n) => setChosen([n, n])}
      onClear={() => setChosen(null)}
      lineHref={() => undefined}
      onCopy={noop}
      copied={null}
      rawHref="#"
      label="loaders.ts, its text"
    />
  );
}

const filePage = (body: ReactNode, tab: "code" | "history" = "code", gone = false) => (
  <Frame nav={nav("loaders.ts")}>
    <PageBar
      className="max-sm:hidden"
      title="loaders.ts"
      crumb={{ page: "Files", href: "#" }}
      tabs={
        <>
          <ViewTab label="Code" current={tab === "code"} />
          <ViewTab label="History" count={418} current={tab === "history"} />
        </>
      }
    />
    <FileView
      name="loaders.ts"
      folders={["src", "router", "loaders"].map((name) => ({ name, path: `${name}/` }))}
      hotspot={!gone}
      sentence={
        gone
          ? "It is not at HEAD any more. It was deleted or moved."
          : fileSentence({
              lines: 1840,
              language: "TypeScript",
              window: "1y",
              commits: 61,
              rank: 1,
              last: null,
              since: null,
              now: 0,
            })
      }
      githubHref={gone ? null : "#"}
      onCopyPath={noop}
      copied={false}
      tab={tab}
      onTab={noop}
      commits={418}
      body={body}
      history={
        <FileHistory
          commits={Array.from({ length: 12 }, (_, i) => ({
            sha: `${i}`,
            subject: "Read every loader of a route at once",
            author: { name: you.name, login: null },
            at: NOW - i * 86_400 * 9,
            pull: 2800 - i,
            added: 40 + i,
            removed: 12,
          }))}
          total={418}
          now={NOW}
          failed={null}
          more={noop}
          loadingMore={false}
          allHref="#"
        />
      }
      story={<Story {...story} />}
    />
  </Frame>
);

const empty: FilesViewProps = {
  ...base,
  title: "0 files",
  note: "0 lines in 0 files.",
  strip: [],
  selected: null,
  hotspots: 0,
  rows: [],
};

const one: FilesViewProps = {
  ...base,
  title: "Everything is in src",
  selected: null,
  strip: stripOf({ ...FOLDERS_ANSWER, folders: FOLDERS_ANSWER.folders.slice(0, 1), total: 1 }),
  rows: treeRows({
    told: { ...FOLDERS_ANSWER, folders: FOLDERS_ANSWER.folders.slice(0, 1), total: 1 },
    open: new Set(),
    opened: new Map(),
    all: new Set(),
    yours: null,
    root: null,
  }),
};

const huge = {
  ...FOLDERS_ANSWER,
  files: 184_302,
  lines: 28_100_000,
  folders: Array.from({ length: 64 }, (_, i) => ({
    ...FOLDERS_ANSWER.folders[i % 10]!,
    path: `packages/a-very-long-package-name-that-keeps-going-${i}/`,
    lines: Math.round(2_000_000 / (i + 1)),
  })),
  place: "packages/",
  total: 214,
};

const gallery: Gallery = {
  title: "Files",
  stories: [
    { name: "Files", width: 1440, node: filesPage() },
    { name: "Files at 820", width: 820, node: filesPage() },
    { name: "Files on a phone", width: 390, node: filesPage({ selected: null }) },
    {
      name: "Files, loading",
      width: 1440,
      node: filesPage({ rows: [], instead: <RowsLoading /> }),
    },
    {
      name: "Files, nothing",
      width: 1440,
      node: (
        <Frame nav={nav("Files")}>
          {bar}
          <FilesView {...empty} />
        </Frame>
      ),
    },
    {
      name: "Files, one folder",
      width: 1440,
      node: (
        <Frame nav={nav("Files")}>
          {bar}
          <FilesView {...one} />
        </Frame>
      ),
    },
    {
      name: "Files, very large",
      width: 1440,
      node: filesPage({
        title: filesTitle(huge),
        note: filesSize(huge),
        strip: stripOf(huge),
        place: huge.place,
        selected: null,
        hotspots: 12_481,
        rows: treeRows({
          told: huge,
          open: new Set(),
          opened: new Map(),
          all: new Set(),
          yours: null,
          root: null,
        }).slice(0, 14),
      }),
    },
    {
      name: "Files, a folder could not be read",
      width: 1440,
      node: filesPage({
        rows: treeRows({
          told: FOLDERS_ANSWER,
          open: new Set(["router/"]),
          opened: new Map([["router/", { state: "failed", error: "No answer" }]]),
          all: new Set(),
          yours: null,
          root: null,
        }),
      }),
    },
    { name: "One file", width: 1440, height: 1189, node: filePage(<Panel />) },
    { name: "One file at 820", width: 820, node: filePage(<Panel />) },
    { name: "One file on a phone", width: 390, node: filePage(<Panel />) },
    {
      name: "One file, blame on its way",
      width: 1440,
      height: 900,
      node: filePage(<Panel state="loading" />),
    },
    {
      name: "One file, blame failed",
      width: 1440,
      height: 900,
      node: filePage(<Panel state="none" />),
    },
    { name: "One file, loading", width: 1440, height: 900, node: filePage(<CodeLoading />) },
    { name: "One file, history", width: 1440, height: 900, node: filePage(null, "history") },
    {
      name: "One file, too large",
      width: 1440,
      height: 900,
      node: filePage(
        <Plain
          icon={Scales02}
          title="Too large to show here: 4.2 MB"
          actions={<Button>Raw</Button>}
        >
          Files up to 1 MB are read here.
        </Plain>,
      ),
    },
    {
      name: "One file, deleted",
      width: 1440,
      height: 900,
      node: filePage(
        <Plain icon={FileX02} title="There is no loaders.ts at a91f3c2">
          It may have moved or been deleted.
        </Plain>,
        "code",
        true,
      ),
    },
  ],
};

export default gallery;
