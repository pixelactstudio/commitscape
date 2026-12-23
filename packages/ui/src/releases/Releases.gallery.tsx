import type { ReactNode } from "react";
import { Copy01 } from "@untitledui/icons";
import { DAYS_ALL, PEOPLE, RELEASES } from "../../gallery/atlas/history";
import { RELEASE_340, RELEASE_NOTES } from "../../gallery/atlas/repository";
import { DAY, END, sum } from "../../gallery/atlas/random";
import type { Gallery } from "../../gallery/story";
import { Button } from "../ds/Button";
import { LinkContext } from "../entityLink";
import { ReleasesSkeleton } from "../screens/Releases";
import { ReleaseView, type ReleaseViewProps } from "./ReleaseView";
import { ReleasesView, type ReleasesViewProps } from "./ReleasesView";
import type { ReleaseLine } from "./model";

const NOW = END / 1000;
const DAYS = DAY / 1000;
const SPAN = 364;

const year = RELEASES.filter((r) => r.at > END - SPAN * DAY);
const newest = [...year].reverse();

const lines: ReleaseLine[] = newest.map((r, i) => {
  const before = newest[i + 1] ?? RELEASES[RELEASES.indexOf(r) - 1];
  return {
    tag: r.version,
    version: r.version,
    words: RELEASE_NOTES[r.version] ?? "",
    time: r.at / 1000,
    after: before ? Math.round((r.at - before.at) / DAY) : null,
    commits: r.commits ?? 0,
    pre: false,
    major: r.major,
  };
});

const dayOf = (at: number) => SPAN - 1 - Math.round((END - at) / DAY);
const days = DAYS_ALL.slice(-SPAN);
const first = year[0]!;
days[0] = days[0]! + Math.max(0, (first.commits ?? 0) - sum(days.slice(0, dayOf(first.at) + 1)));
const tide = {
  days,
  start: new Date(END - (SPAN - 1) * DAY).toISOString().slice(0, 10),
  releases: year.map((r) => ({ day: dayOf(r.at), name: r.version })),
};

const majors = [3, 2, 1, 0].map((major) => ({
  major,
  releases: RELEASES.filter((r) => r.major === major).map((r, i) => ({
    time: r.at / 1000,
    first: i === 0,
  })),
}));

const list: ReleasesViewProps = {
  headline: "v3.4.0 came out yesterday, 12 commits wait",
  note: "Commits not released yet, day by day. They rise until a release takes them. atlas releases every 41 days, by the median.",
  anchor: NOW,
  trunk: "main",
  copy: <Button icon={Copy01}>Copy the 12 as notes</Button>,
  tide,
  title: "Nine releases in 12 months",
  lines,
  older: 53,
  yours: new Map(year.map((r) => [r.version, r.mine ?? 0])),
  waiting: [
    ["Cache the route manifest", "Performance in router", PEOPLE.jordan],
    ["Show the nearest boundary when a loader throws", "Fix in render", PEOPLE.maya],
    ["Accept form data over two megabytes in actions", "Feature in server", PEOPLE.priya],
    ["Remove the old polyfills", "Chore in utils", PEOPLE.kenji],
  ].map(([title, where, author], i) => ({
    sha: `sha${i}`,
    title: title!,
    where: where!,
    author: author!,
    login: null,
  })),
  waitingCount: 12,
  majors,
};

const rows = [
  RELEASE_340.by[1]!,
  RELEASE_340.by[0]!,
  RELEASE_340.by[2]!,
  RELEASE_340.by[3]!,
  RELEASE_340.by[4]!.map((v, i) => v + RELEASE_340.by[5]![i]!),
];

const item = (title: string, pull: number, who: keyof typeof PEOPLE, words?: string) => ({
  title,
  pull,
  by: who === "maya" ? "you" : PEOPLE[who],
  words,
});

const one: ReleaseViewProps = {
  tag: "v3.4.0",
  title: "Smaller route manifests, actions that take files",
  released: "Released yesterday, 14:20",
  compare: { base: "v3.3.0", href: "https://github.com/northwind/atlas/compare/v3.3.0...v3.4.0" },
  commits: 316,
  days: 41,
  rows,
  from: NOW - 41 * DAYS,
  to: NOW - DAYS,
  fromWords: "30 October",
  toWords: "9 December",
  kinds: rows.map((r) => sum(r)),
  sha: "b84c220",
  onTrunk: "main",
  before: { tag: "v3.3.0", date: "29 October 2026" },
  yours: 13,
  breaking: 0,
  description:
    "The manifest a browser loads is now split by route, so a site with a thousand pages sends the few it needs. Server actions accept files and fields in one call.",
  groups: [
    {
      title: "New",
      count: "52 features",
      items: [
        item(
          "Route manifests are split by route",
          2794,
          "jordan",
          "A page asks for the manifest of the links it shows, not for the whole site.",
        ),
        item(
          "Actions take files",
          2801,
          "priya",
          "A field can hold a file. It arrives as a stream, up to the limit you set.",
        ),
        item("Czech and Finnish messages", 2819, "riley"),
        item("Adapters can say how long a page may be kept", 2788, "kenji"),
        item("atlas dev opens on a free port when 3000 is taken", 2805, "aiyana"),
        ...Array.from({ length: 47 }, (_, i) =>
          item(`Another feature ${i}`, i === 0 ? 2809 : 2700 + i, "sam"),
        ),
      ],
    },
    {
      title: "Fixed",
      count: "94 fixes",
      items: [
        item("Asset names stay the same when nothing changed", 2839, "jordan"),
        item("A redirect in a layout no longer runs twice", 2799, "maya"),
        item("Paths with spaces work on Windows", 2832, "kenji"),
        item("The port question is asked once", 2837, "aiyana"),
        ...Array.from({ length: 90 }, (_, i) => item(`Another fix ${i}`, 2600 + i, "sam")),
      ],
    },
    {
      title: "Faster",
      count: "9 changes",
      items: [
        item(
          "The head is sent before the data",
          2830,
          "priya",
          "The first byte no longer waits for a loader.",
        ),
        item("Scroll positions are read once a frame", 2776, "jordan"),
        ...Array.from({ length: 7 }, (_, i) => item(`Another change ${i}`, 2500 + i, "sam")),
      ],
    },
  ],
  empty: "",
  left: 0,
  people: [
    ...RELEASE_340.people.map(([who, commits], id) => ({
      id,
      name: PEOPLE[who],
      login: null,
      commits,
      you: who === "maya",
    })),
    ...Array.from({ length: 10 }, (_, i) => ({
      id: 20 + i,
      name: `Person ${i}`,
      login: null,
      commits: i === 0 ? 2 : 1,
      you: false,
    })),
  ],
  firsts: [{ id: 99, name: "Nikola Brandt", login: null, pull: 2809 }],
  folders: [
    ["adapters", 70],
    ["router", 62],
    ["cli", 57],
    ["render", 53],
    ["server", 33],
    ["devtools", 20],
  ].map(([name, commits]) => ({ name: name as string, commits: commits as number })),
  copy: <Button icon={Copy01}>Copy the notes</Button>,
  share: <Button>Share</Button>,
};

const empty: ReleasesViewProps = {
  headline: "No releases yet, 12 commits wait",
  note: "This repository has no version tags. Tag a commit such as v1.0.0 and it shows here; until then every commit waits.",
  anchor: NOW,
  trunk: "main",
  tide: null,
  title: "No releases",
  lines: [],
  older: 0,
  yours: new Map(),
  waiting: list.waiting,
  waitingCount: 12,
  majors: [],
};

const linked = (node: ReactNode) => (
  <LinkContext value={{ route: { screen: "releases" }, go: () => {}, link: () => "#" }}>
    {node}
  </LinkContext>
);

const gallery: Gallery = {
  title: "Pages/Releases",
  stories: [
    { name: "Atlas", width: 1198, node: linked(<ReleasesView {...list} />) },
    { name: "Atlas, 820 wide", width: 726, node: linked(<ReleasesView {...list} />) },
    { name: "Atlas on a phone", width: 390, node: linked(<ReleasesView {...list} />) },
    { name: "None yet", width: 1198, node: <ReleasesView {...empty} /> },
    {
      name: "Pre-releases and families",
      width: 1198,
      node: (
        <ReleasesView
          {...list}
          pre
          family="ignore"
          families={[
            { value: "", label: "atlas" },
            { value: "ignore", label: "ignore" },
          ]}
          lines={lines.map((l, i) => ({
            ...l,
            version: i === 0 ? "19.0.0-rc.12" : l.version,
            pre: i === 0,
          }))}
        />
      ),
    },
    {
      name: "Waiting not counted",
      width: 1198,
      node: <ReleasesView {...list} tide="missing" />,
    },
    { name: "Loading", width: 1198, node: <ReleasesSkeleton /> },
    { name: "One release", width: 1198, node: <ReleaseView {...one} /> },
    { name: "One release on a phone", width: 390, node: <ReleaseView {...one} /> },
    {
      name: "One release with a long description",
      width: 1198,
      node: (
        <ReleaseView
          {...one}
          description={[
            "## Highlights",
            one.description,
            "Read [the guide](https://example.com/guide) before you upgrade.",
            "- Manifests by route (#2794)",
          ].join("\n\n")}
        />
      ),
    },
    {
      name: "One release without notes",
      width: 1198,
      node: (
        <ReleaseView
          {...one}
          groups={[]}
          empty="No commit in this release."
          firsts={[]}
          folders={[]}
        />
      ),
    },
  ],
};

export default gallery;
