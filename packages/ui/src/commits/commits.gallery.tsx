import { GitCommit, HomeLine } from "@untitledui/icons";
import type { Gallery } from "../../gallery/story";
import { DAYS_ALL, DAY, END, TOTAL } from "../../gallery/atlas";
import { Filter, Frame, PageBar, type FrameNav } from "../ds";
import { CommitsView, type CommitsViewProps, type ListCommit, type ListDay } from "./CommitsView";
import { CommitView, type CommitViewProps } from "./CommitView";
import { Peek, type PeekProps } from "./Peek";
import type { ChangedFile } from "./model";

const today = END / DAY;

const person = (name: string, login: string) => ({ name, login });
const MAYA = person("Maya Chen", "mayachen");
const JORDAN = person("Jordan Ellis", "jordanellis");
const PRIYA = person("Priya Nair", "priyanair");
const BART = person("Bartholomew Featherstonehaugh-Kowalczyk", "bart");

const commit = (
  i: number,
  title: string,
  who: ListCommit["person"],
  kind: string,
  added: number,
  removed: number,
  time: string,
  pull: number | null = null,
): ListCommit => ({
  sha: `${i}c0de41`.padEnd(40, "0"),
  title,
  pull,
  person: who,
  kind,
  added,
  removed,
  time,
  hour: Number(time.slice(0, 2)) + Number(time.slice(3)) / 60,
});

const day = (
  back: number,
  title: string,
  rows: ListCommit[],
  count = rows.length,
  release: ListDay["release"] = { words: "Released in ", tag: "v3.4.0" },
): ListDay => ({
  day: today - back,
  title,
  count,
  release,
  rows,
  cut: false,
});

const DAYS: ListDay[] = [
  day(
    0,
    "Today",
    [
      commit(
        1,
        "Show the nearest boundary when a loader throws",
        MAYA,
        "Fix in render",
        320,
        88,
        "09:48",
        2843,
      ),
      commit(
        2,
        "Keep the scroll place across a redirect",
        JORDAN,
        "Fix in router",
        41,
        12,
        "09:12",
        2841,
      ),
      commit(3, "Note the new loader option", PRIYA, "Docs", 18, 2, "08:55", 2838),
    ],
    3,
    { words: "Not released yet", tag: null },
  ),
  day(1, "Yesterday", [
    commit(
      4,
      "Stream the manifest before the shell",
      JORDAN,
      "Feature in server",
      210,
      64,
      "17:30",
      2836,
    ),
    commit(5, "Drop the old polyfill", PRIYA, "Refactor in build", 0, 1204, "15:02", 2835),
    commit(6, "Bump vite to 7.2", MAYA, "Dependencies", 4, 4, "11:40", 2830),
    commit(7, "Test the router against trailing slashes", JORDAN, "Test in router", 96, 0, "10:05"),
    commit(
      8,
      "Fix a race when two forms post at once",
      MAYA,
      "Fix in server",
      33,
      9,
      "09:20",
      2826,
    ),
  ]),
  day(2, "Tuesday 8 December", [
    commit(
      9,
      "Server actions with nested forms",
      MAYA,
      "Feature in server",
      1420,
      310,
      "16:20",
      2801,
    ),
    commit(
      10,
      "Cache the route tree between renders",
      PRIYA,
      "Performance in render",
      88,
      41,
      "14:11",
    ),
  ]),
];

const history = { first: today - DAYS_ALL.length + 1, counts: DAYS_ALL };

const noop = () => {};

const filters = (
  <>
    <Filter name="Person" />
    <Filter name="Kind" value="Fix" onClear={noop} />
    <Filter name="Folder" />
    <Filter name="Release" />
  </>
);

const FILES: ChangedFile[] = [
  ["render/stream/stream.ts", 142, 51, true],
  ["render/errors/boundary.tsx", 88, 20, false],
  ["render/stream/stream.test.ts", 74, 0, false],
  ["server/actions/actions.ts", 12, 14, true],
  ["render/errors/README.md", 4, 3, false],
].map(([path, added, removed, hotspot], i) => ({
  path: path as string,
  old: null,
  movedTo: null,
  listed: true,
  change: "modified",
  added: added as number,
  removed: removed as number,
  hotspot: hotspot as boolean,
  churn: 44 + i,
  patch:
    i === 0
      ? [
          "@@ -118,6 +118,9 @@ export async function flush(stream: Stream, route: Route) {",
          "   const pending = route.loaders.map((l) => l.promise);",
          "-  await Promise.all(pending);",
          "-  stream.write(route.tail);",
          "+  for await (const result of settle(pending)) {",
          "+    if (result.ok) stream.write(result.value);",
          "+  }",
          "+  stream.write(route.tail);",
          "   stream.end();",
          " }",
          "@@ -188,3 +191,4 @@ export function closeSlot(stream: Stream, id: string) {",
          "   stream.slots.delete(id);",
          "+  slot.end();",
          "   return stream;",
          " }",
        ].join("\n")
      : "@@ -1,2 +1,3 @@\n const a = 1;\n+const b = 2;\n export default a;",
}));

const peek: PeekProps = {
  sha: DAYS[0]!.rows[0]!.sha,
  href: "#",
  github: "#",
  title: DAYS[0]!.rows[0]!.title,
  author: { ...MAYA, you: true, href: "#" },
  coauthors: ["Priya Nair"],
  when: "today 09:48",
  message: ["A loader that threw after the shell was sent left the page hanging."],
  files: FILES,
  total: FILES.length,
  lines: 408,
  facts: [
    { name: "Kind", value: "Fix in render", detail: "Told from its message" },
    { name: "Pull request", value: "#2843", detail: "Jordan approved it" },
    { name: "Release", value: "Not released yet", detail: "3 commits wait" },
  ],
  onNext: noop,
  onClose: noop,
};

const list: CommitsViewProps = {
  title: "2,184 commits by 20 people",
  sub: "1,612 in 12 months. The 3 from today are not in a release yet.",
  filters,
  query: "",
  onQuery: noop,
  history,
  onJump: noop,
  days: DAYS,
  hrefOf: () => "#",
  releaseHref: () => "#",
  error: null,
  nothing: null,
  selected: DAYS[0]!.rows[0]!.sha,
  onPick: noop,
  onClose: noop,
  more: { onMore: noop, busy: true, loaded: 100 },
  finish: "That is the first commit.",
  peek: <Peek {...peek} />,
};

const page: CommitViewProps = {
  title: "Show the nearest boundary when a loader throws",
  author: peek.author,
  coauthors: peek.coauthors,
  when: "wrote it on 8 December",
  pull: { number: 2843, href: "#" },
  github: "#",
  body: [
    "A loader that threw after the shell was sent left the page hanging, because nothing was listening for it any more. The error now travels down the same stream.",
    "Closes #2790.",
  ],
  journey: [
    { key: "written", state: "done", title: "Written", when: "8 December, 16:20" },
    { key: "opened", state: "done", title: "Opened as #2843", when: "45 minutes later" },
    { key: "approved", state: "done", title: "Approved by Jordan", when: "9 December, 10:12" },
    { key: "merged", state: "done", title: "Merged by you", when: "Today, 09:48" },
    {
      key: "released",
      state: "next",
      title: "Not released yet",
      when: "v3.4.0 came out yesterday",
    },
  ],
  files: FILES,
  filesTotal: FILES.length,
  cut: false,
  totals: { added: 320, removed: 88 },
  noLines: null,
  loadingLines: false,
  open: FILES[0]!.path,
  onOpen: noop,
  fileHref: () => "#",
  worth: [
    {
      key: "hotspots",
      watch: true,
      title: "It changes two Hotspots",
      detail: "stream.ts changed 44 times in 12 months, actions.ts 47 times.",
    },
    {
      key: "test",
      watch: false,
      title: "Its test came with it",
      detail: "stream.test.ts has 74 new lines.",
    },
    {
      key: "after",
      watch: false,
      title: "Nothing has changed these files since",
      detail: "It was merged 2 hours ago.",
    },
  ],
};

const nav: FrameNav = {
  home: "#",
  onSearch: noop,
  top: [{ id: "home", label: "Home", icon: HomeLine, href: "#" }],
  groups: [
    { items: [{ id: "commits", label: "Commits", icon: GitCommit, href: "#", current: true }] },
  ],
  switcher: {
    kind: "repository",
    owner: "northwind",
    name: "atlas",
    weeks: TOTAL.slice(-52),
    choices: [],
  },
  account: { name: "Maya Chen", login: null, items: [] },
  place: "northwind/atlas",
  page: "Commit 7c0de41",
  homeEntry: { href: "#", waiting: 6 },
  others: [],
};

const long: ListDay[] = [
  day(
    0,
    "Today",
    [
      commit(
        1,
        "Rewrite every adapter so that a very long subject line has to be cut where the row ends and not wrap",
        BART,
        "Refactor in a-scope-with-a-very-long-name",
        1_204_000,
        980_000,
        "23:59",
        128_431,
      ),
    ],
    12_480,
  ),
];

const gallery: Gallery = {
  title: "Commits",
  stories: [
    { name: "List", width: 1440, node: <CommitsView {...list} /> },
    { name: "List at tablet", width: 820, node: <CommitsView {...list} /> },
    { name: "List on a phone", width: 390, node: <CommitsView {...list} selected={null} /> },
    {
      name: "Loading",
      width: 1440,
      node: (
        <CommitsView
          {...list}
          title={null}
          sub={null}
          days={null}
          history={null}
          peek={undefined}
        />
      ),
    },
    {
      name: "Nothing found",
      width: 1440,
      node: (
        <CommitsView
          {...list}
          sub="0 matches."
          query="zebra"
          days={[]}
          more={null}
          peek={undefined}
          nothing={{
            title: "No commit matches",
            reason: "Nothing mentions “zebra” with these filters.",
            onClear: noop,
          }}
        />
      ),
    },
    {
      name: "Very large",
      width: 1440,
      node: (
        <CommitsView
          {...list}
          title="1,204,812 commits by 24,030 people"
          days={long}
          selected={long[0]!.rows[0]!.sha}
          peek={undefined}
        />
      ),
    },
    {
      name: "The end of the list",
      width: 1440,
      node: <CommitsView {...list} more={null} peek={undefined} />,
    },
    {
      name: "Older commits could not be read",
      width: 1440,
      node: (
        <CommitsView
          {...list}
          more={{ onMore: noop, busy: false, failed: true, loaded: 100 }}
          peek={undefined}
        />
      ),
    },
    {
      name: "Failed",
      width: 390,
      node: (
        <CommitsView
          {...list}
          title={null}
          sub={null}
          days={null}
          error="The Site did not answer."
          history={null}
          peek={undefined}
        />
      ),
    },
    { name: "One commit", width: 1198, node: <CommitView {...page} /> },
    {
      name: "One commit on a phone",
      width: 390,
      node: (
        <Frame nav={nav}>
          <PageBar title="7c0de41" crumb={{ page: "Commits", href: "#" }} backOnly />
          <CommitView {...page} />
        </Frame>
      ),
    },
    {
      name: "One commit, lines on their way",
      width: 1198,
      node: <CommitView {...page} files={null} totals={null} body={null} loadingLines />,
    },
    {
      name: "One commit, lines not read",
      width: 1198,
      node: (
        <CommitView
          {...page}
          body={[]}
          journey={[page.journey![0]!]}
          pull={null}
          files={FILES.map((f) => ({ ...f, added: null, removed: null, patch: null }))}
          totals={null}
          noLines="The lines of this change are read on the Site, from GitHub."
          worth={[]}
        />
      ),
    },
  ],
};

export default gallery;
