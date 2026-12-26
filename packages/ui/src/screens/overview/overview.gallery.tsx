import { useState, type ReactNode } from "react";
import type {
  Ages,
  CommitRow,
  Dependencies,
  FileTable,
  Landscape,
  Outline,
  PersonRef,
  PullStats,
  PullWaits,
  Yours,
} from "@commitscape/data";
import type { Gallery } from "../../../gallery/story";
import {
  DAYS_ALL,
  DAYS_BY_FOLDER,
  DAYS_BY_PERSON,
  END,
  FOLDERS,
  KILO_LINES_BY_YEAR,
  MY_DAYS_BY_FOLDER,
  PEOPLE,
  RELEASES,
  sum,
  times,
} from "../../../gallery/atlas";
import { WindowButton } from "../../ds";
import type { Tab } from "./Drawing";
import type { RepoInfo } from "./Head";
import { OverviewSkeleton } from "./Skeleton";
import { OverviewView, type OverviewViewProps } from "./View";
import { findings } from "./words";
import { YoungView } from "./Young";

const DAY = 86_400;
const anchor = END / 1000;
const last = Math.floor(anchor / DAY);
const first = last - 363;

const person = (id: number, name: string): PersonRef => ({ id, name, colour: null, login: null });
const maya = person(1, PEOPLE.maya);
const crew = [
  maya,
  person(2, PEOPLE.jordan),
  person(3, PEOPLE.priya),
  person(4, PEOPLE.sam),
  person(5, PEOPLE.riley),
  person(6, PEOPLE.kenji),
] as const;

const periods = { step: "week", starts: times(52, (i) => (first + i * 7) * DAY) };
const weekly = (days: readonly number[]) => times(52, (w) => sum(days.slice(w * 7, w * 7 + 7)));

const folders = FOLDERS.map((f) => ({
  path: `${f.name}/`,
  files: f.files,
  lines: f.kiloLines * 1000,
  days: DAYS_BY_FOLDER[f.name],
  mine: MY_DAYS_BY_FOLDER[f.name],
}));
const nine = folders.slice(0, 9);
const rest = folders.slice(9);

const landscapeOf = (scale: number, huge = false): Landscape => {
  const scaled = (days: readonly number[]) => days.map((v) => Math.round(v * scale));
  const hill = (days: readonly number[]) => {
    const d = scaled(days);
    return { commits: sum(d), counts: weekly(d), days: d };
  };
  const rows = nine.map((f) => ({
    path: f.path,
    files: f.files,
    lines: f.lines,
    ...hill(f.days),
  }));
  const streams = (["maya", "jordan", "priya", "sam", "riley", "kenji"] as const).map((key, i) => {
    const counts = weekly(scaled(DAYS_BY_PERSON[key]));
    return {
      person: crew[i]!,
      state: "active" as const,
      commits: sum(counts),
      share: 0,
      counts,
      folders: [
        { folder: folders[i]!.path, commits: 3 },
        { folder: folders[i + 1]!.path, commits: 2 },
      ],
    };
  });
  streams.sort((a, b) => b.commits - a.commits);
  const commits = Math.round(2184 * scale);
  for (const s of streams) s.share = s.commits / commits;
  const others = Math.max(0, commits - sum(streams.map((s) => s.commits)));
  const allWeeks = periods.starts.map((_, w) => sum(streams.map((s) => s.counts[w]!)));
  const people = huge ? 14_212 : 24;
  return {
    window: "1y",
    from: first * DAY,
    to: anchor,
    first_day: first,
    periods,
    now: {
      commits,
      people,
      first_time: 9,
      lines_added: Math.round(412_300 * scale),
      lines_removed: Math.round(188_100 * scale),
      uncounted_commits: 8,
    },
    before: {
      commits: Math.round(1890 * scale),
      people: huge ? 13_050 : 21,
      first_time: 6,
      lines_added: Math.round(330_000 * scale),
      lines_removed: Math.round(120_000 * scale),
      uncounted_commits: 0,
    },
    hills: {
      place: "",
      folders: 10,
      commits,
      most: Math.max(...rows.flatMap((r) => r.counts)),
      rows,
      more: { folders: 1, ...hill(rest[0]!.days) },
      elsewhere: 0,
      passed: { folder: "server", other: "router", month: anchor - 80 * DAY, months: 3 },
      busiest: null,
    },
    river: {
      commits,
      people,
      most: Math.max(...allWeeks),
      bus_factor: huge ? 986 : 3,
      held: Math.round(commits * 0.64),
      rows: streams,
      others: {
        people: people - 6,
        commits: others,
        counts: allWeeks.map((v) => Math.round(v * 0.4)),
      },
      bands: huge
        ? [
            [101, null, 186, 0.52],
            [11, 100, 1204, 0.27],
            [2, 10, 4822, 0.17],
            [1, 1, 8000, 0.04],
          ].map(([from, to, n, share]) => ({
            from: from!,
            to,
            people: n!,
            commits: Math.round(commits * share!),
            counts: allWeeks.map((v) => Math.round(v * share! * 2)),
          }))
        : [],
      led: times(12, (i) => ({
        start: anchor - (12 - i) * 30 * DAY,
        person: i < 5 ? crew[1] : i < 8 ? crew[2] : maya,
        commits: 60,
        of: 180,
      })),
    },
    releases: RELEASES.filter((r) => r.at >= END - 363 * DAY * 1000).map((r) => ({
      name: r.version,
      time: r.at / 1000,
    })),
  };
};

const empty = (): Landscape => {
  const full = landscapeOf(0);
  return {
    ...full,
    now: {
      commits: 0,
      people: 0,
      first_time: 0,
      lines_added: 0,
      lines_removed: 0,
      uncounted_commits: 0,
    },
    hills: { ...full.hills, passed: null, commits: 0, most: 0 },
    river: {
      ...full.river,
      commits: 0,
      people: 0,
      most: 0,
      bus_factor: 0,
      held: 0,
      rows: [],
      others: null,
      led: [],
    },
    releases: [],
  };
};

const yours: Yours = {
  window: "1y",
  person: maya,
  state: "active",
  first_day: first,
  periods,
  commits: 690,
  share: 0.32,
  counts: weekly(DAYS_BY_PERSON.maya),
  folders: nine.map((f) => ({
    path: f.path,
    commits: sum(f.mine),
    counts: weekly(f.mine),
    days: f.mine,
  })),
  more: null,
  releases: [],
};

const outline: Outline = {
  anchor,
  first_commit: anchor - 2700 * DAY,
  last_commit: anchor - 3600,
  last_by: maya,
  commits: 9412,
  people: 87,
  files: 1906,
  folders: 214,
  code_lines: 612_000,
  language: { name: "TypeScript", share: 0.91 },
  maintainers: [...crew],
  maintainers_total: 7,
  year: {
    commits: 2184,
    people: 24,
    first_time: 9,
    lines_added: 412_300,
    lines_removed: 188_100,
    uncounted_commits: 8,
  },
  year_before: {
    commits: 1890,
    people: 21,
    first_time: 6,
    lines_added: 330_000,
    lines_removed: 120_000,
    uncounted_commits: 0,
  },
  bus_factor: 3,
  bus_factor_before: 4,
  year_people: [
    { person: maya, commits: 690 },
    { person: crew[1], commits: 484 },
    { person: crew[2], commits: 312 },
  ],
  most: null,
  without_active: 2,
  without_active_share: 0.08,
  releases: {
    events: 46,
    in_year: 9,
    typical_gap_days: 38,
    typical_gap_days_all: 41,
    since_last_days: 12,
    last: { name: "v3.4.0", time: anchor - 12 * DAY },
  },
  weeks_start: first,
  weeks: [],
  waiting: null,
  left_behind: {
    folder: "devtools/",
    lines: 42_000,
    commits: 540,
    gone_share: 0.74,
    owner: { person: person(9, PEOPLE.kenji), commits: 400, share: 0.74, state: "gone" },
    owner_last: anchor - 400 * DAY,
    since: 41,
    next: { person: crew[2], commits: 30, share: 0.1 },
  },
};

const years = [2020, 2021, 2022, 2023, 2024, 2025, 2026];
const linesOf = (name: (typeof FOLDERS)[number]["name"]) =>
  [...KILO_LINES_BY_YEAR[name]].reverse().map((k) => k * 1000);
const byYear = years.map((_, i) => sum(FOLDERS.map((f) => linesOf(f.name)[i]!)));
const older = (lines: number[]) => sum(lines.slice(0, -1));
const ages: Ages = {
  by: "lines",
  at: anchor,
  place: "",
  years,
  total: sum(byYear),
  before_year: older(byYear),
  median_days: 900,
  lines: byYear,
  months: [],
  month_lines: [],
  folders: FOLDERS.slice(0, 8).map((f, i) => ({
    path: `${f.name}/`,
    total: sum(linesOf(f.name)),
    before_year: older(linesOf(f.name)),
    median_days: 300 + i * 150,
    lines: linesOf(f.name),
    month_lines: [],
  })),
  more: {
    folders: 2,
    total: sum(linesOf("utils")) + sum(linesOf("scripts")),
    before_year: older(linesOf("utils").map((n, i) => n + linesOf("scripts")[i]!)),
    median_days: 1400,
    lines: linesOf("utils").map((n, i) => n + linesOf("scripts")[i]!),
    month_lines: [],
  },
};

const found = findings({
  outline,
  you: maya.id,
  now: anchor,
  span: "1y",
  deps: {
    packages: ["left-pad", "request", "moment"].map((name) => ({
      name,
      dev: false,
      latest_at: anchor - 700 * DAY,
    })),
  } as unknown as Dependencies,
  stats: { idle: 4 } as unknown as PullStats,
  waits: {
    span: { since: anchor - 365 * DAY, until: anchor },
    read: true,
    merged: 412,
    steps: [{ stage: "pickup", n: 398, median: 4 * 3600, before: { median: 9 * 3600 } }],
  } as unknown as PullWaits,
});

const repo: RepoInfo = {
  owner: "atlas-labs",
  name: "atlas",
  about: "A framework for server-rendered interfaces, with routing, forms and translations.",
  license: "MIT",
  stars: 18_400,
  visibility: "Public",
  archived: false,
  yours: false,
};

const Frame = ({ children }: { children: ReactNode }) => (
  <div className="flex">
    <div className="w-60 shrink-0 bg-surface-canvas max-[68.75rem]:hidden" />
    <div className="min-w-0 flex-1">{children}</div>
  </div>
);

function Shown(change: Partial<OverviewViewProps>) {
  return (
    <Frame>
      <OverviewSample {...change} />
    </Frame>
  );
}

/** The Overview of the sample repository without a frame of its own. */
export function OverviewSample(change: Partial<OverviewViewProps>) {
  const [tab, setTab] = useState<Tab>("commits");
  const [expanded, setExpanded] = useState(false);
  return (
    <OverviewView
      repo={repo}
      anchor={anchor}
      span="1y"
      you={maya.id}
      landscape={landscapeOf(1)}
      outline={outline}
      history={{ firstDay: last - DAYS_ALL.length + 1, days: DAYS_ALL }}
      yours={yours}
      ages={{ data: ages, loading: false }}
      days={{ data: null, loading: false }}
      merged={{ stats: null, merged: 412, before: 350, loading: false, why: "Not read" }}
      look={{ findings: found, loading: false, failed: false }}
      tab={tab}
      onTab={setTab}
      expanded={expanded}
      onExpand={setExpanded}
      onRange={() => undefined}
      windowControl={<WindowButton label="12 months" />}
      {...change}
    />
  );
}

const row = (i: number, minutes: number, subject: string, added: number): CommitRow => ({
  sha: `${i}`.repeat(40),
  at: anchor + minutes * 60,
  landed: anchor + minutes * 60,
  offset: 0,
  personId: maya.id,
  subject,
  kind: 0,
  merge: false,
  mainline: true,
  files: 3,
  added,
  removed: 0,
});

const morning = [
  row(1, 462, "Start with a parser that reads one line", 132),
  row(2, 535, "Read a whole file, line by line", 61),
  row(3, 616, "Explain how to run it", 21),
];
const oneCommit = [row(4, 631, "Say what this is going to be", 14)];

const file = (path: string, lines: number) => ({ path, lines, first_seen: anchor + 600 * 60 });

function Young({ rows, files }: { rows: CommitRow[]; files: [string, number][] }) {
  const table = {
    files: files.map(([path, lines]) => file(path, lines)),
    lists: { files: { total: files.length } },
  } as unknown as FileTable;
  const added = sum(rows.map((r) => r.added ?? 0));
  const numbers = {
    commits: rows.length,
    people: 1,
    first_time: 1,
    lines_added: added,
    lines_removed: 0,
    uncounted_commits: 0,
  };
  return (
    <Frame>
      <YoungView
        repo={{
          ...repo,
          name: "tern",
          about: null,
          license: null,
          stars: 0,
          visibility: "Private",
          yours: true,
        }}
        anchor={anchor + 640 * 60}
        you={maya.id}
        outline={{
          ...outline,
          first_commit: rows[0]!.at,
          last_commit: rows.at(-1)!.at,
          commits: rows.length,
          people: 1,
          files: files.length,
          folders: 2,
          code_lines: sum(files.map(([, n]) => n)),
          language: { name: "Go", share: 1 },
          maintainers: [maya],
          maintainers_total: 1,
          year: numbers,
          bus_factor: 1,
          bus_factor_before: null,
          year_people: [{ person: maya, commits: rows.length }],
          releases: {
            events: 0,
            in_year: 0,
            typical_gap_days: null,
            typical_gap_days_all: null,
            since_last_days: null,
            last: null,
          },
          left_behind: null,
        }}
        commits={{ data: { rows, people: { [maya.id]: maya } }, loading: false }}
        files={{ data: table, loading: false }}
        merged={{ stats: null, merged: null, before: null, loading: false, why: "None yet" }}
        look={{ findings: [], loading: false, failed: false }}
      />
    </Frame>
  );
}

const NINE_FILES: [string, number][] = [
  ["internal/parse/line.go", 62],
  ["internal/parse/line_test.go", 41],
  ["cmd/tern/main.go", 38],
  ["internal/parse/file.go", 27],
  ["README.md", 21],
  [".editorconfig", 8],
  ["go.mod", 5],
  ["Makefile", 4],
  [".gitignore", 4],
];

export default {
  title: "Overview",
  stories: [
    { name: "ordinary", width: 1440, node: <Shown /> },
    { name: "820 wide", width: 820, node: <Shown /> },
    { name: "phone", width: 390, node: <Shown /> },
    {
      name: "loading",
      width: 1440,
      node: (
        <Frame>
          <OverviewSkeleton name="atlas" />
        </Frame>
      ),
    },
    {
      name: "loading, phone",
      width: 390,
      node: <OverviewSkeleton name="atlas" />,
    },
    { name: "first morning", width: 1440, node: <Young rows={morning} files={NINE_FILES} /> },
    { name: "first morning, phone", width: 390, node: <Young rows={morning} files={NINE_FILES} /> },
    {
      name: "one commit",
      width: 1440,
      node: <Young rows={oneCommit} files={[["README.md", 14]]} />,
    },
    { name: "a million commits", width: 1440, node: <Shown landscape={landscapeOf(588, true)} /> },
    {
      name: "a very long name",
      width: 1440,
      node: (
        <Shown repo={{ ...repo, name: "kestrel-server-adapters-for-every-runtime-there-is" }} />
      ),
    },
    {
      name: "a very long name, phone",
      width: 390,
      node: (
        <Shown repo={{ ...repo, name: "kestrel-server-adapters-for-every-runtime-there-is" }} />
      ),
    },
    {
      name: "a part failed",
      width: 1440,
      node: (
        <Shown
          merged={{
            stats: null,
            merged: null,
            before: null,
            loading: false,
            why: "Could not be read",
          }}
          look={{ findings: found.slice(0, 2), loading: false, failed: true }}
        />
      ),
    },
    {
      name: "nothing in the Window",
      width: 1440,
      node: (
        <Shown
          landscape={empty()}
          yours={null}
          span="30d"
          ages={{ data: null, loading: true }}
          look={{ findings: [], loading: false, failed: false }}
        />
      ),
    },
  ],
} satisfies Gallery;
