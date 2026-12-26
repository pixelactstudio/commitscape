import type { Report } from "@commitscape/data";
import { alloc, END, rnd, SALTMARSH, shape, times, zeros } from "../../gallery/atlas";
import type { Gallery } from "../../gallery/story";
import fixture from "./fixtures/compare.json";
import { CompareLoading, CompareStart, CompareView } from "./CompareView";
import { sideOfReport, type Side } from "./model";

const AT = END / 1000;
const DAY = 86_400;
const WEEKS = 156;
const from = AT - WEEKS * 7 * DAY;
const firstDay = Math.floor(AT / DAY) - 364;

const series = (values: number[]) => ({ from, step: "week" as const, values });

const people = (count: number, commits: number, held: number, you: number, mine: number) => {
  const next = rnd(count);
  const rest = Math.max(0, commits - mine);
  const weights = times(count - 1, (i) => (i < held ? 30 - i : (0.4 + next()) / (i + 1)));
  const shares = alloc(weights, rest);
  const out = shares.map((n, i) => ({
    name: `Person ${i + 1}`,
    login: null,
    commits: Math.max(1, n),
    held: i < held,
    you: false,
  }));
  out.splice(you, 0, { name: "Maya Chen", login: null, commits: mine, held: false, you: true });
  return out.slice(0, 120);
};

const age = (thousands: number[]) =>
  thousands.map((n, i) => ({ year: 2026 - i, lines: n * 1_000 }));

const waits = (median: number, seed: number) => {
  const next = rnd(seed);
  return times(600, (i) => {
    const day = i % 5 === 0 ? 17 : 0;
    const spread = Math.exp((next() + next() + next() - 1.5) * 1.6);
    return Math.round((day || median) * 3600 * spread);
  }).sort((a, b) => a - b);
};

const tide = (every: number, commits: number) => {
  const next = rnd(every);
  const days = alloc(
    times(365, (i) => (i % 7 > 4 ? 0.2 : 0.6 + next())),
    commits,
  );
  const releases: { name: string; at: number; waited: number }[] = [];
  const waiting = zeros(365);
  let held = 0;
  days.forEach((v, i) => {
    held += v;
    if (i % every === every - 4) {
      releases.push({
        name: `v3.${releases.length}.0`,
        at: (firstDay + i) * DAY,
        waited: held,
      });
      held = 0;
    }
    waiting[i] = held;
  });
  return { firstDay, waiting, releases };
};

const base = (owner: string, name: string): Side => ({
  id: `${owner}/${name}`,
  owner,
  name,
  href: `/gh/${owner}/${name}`,
  state: "ready",
  description: null,
  status: "active",
  lastCommit: AT - 720,
  language: null,
  licence: null,
  led: null,
  yours: null,
  numbers: {
    maintainers: null,
    busFactor: null,
    people: null,
    lines: null,
    stars: null,
    commits: null,
    merged: null,
    firstReview: null,
    releases: null,
    withoutActiveOwner: null,
    oldCode: null,
    scorecard: null,
  },
  releaseGap: null,
  why: {},
  series: null,
  people: [],
  peopleTotal: 0,
  age: [],
  reviews: null,
  tide: null,
});

const ATLAS: Side = {
  ...base("northwind", "atlas"),
  description: "A TypeScript web framework: file routes, streaming render and server actions.",
  language: { name: "TypeScript", share: 0.91 },
  licence: "MIT",
  yours: 612,
  numbers: {
    maintainers: 8,
    busFactor: 3,
    people: 24,
    lines: 612_000,
    stars: 4212,
    commits: 2184,
    merged: 909,
    firstReview: 13_200,
    releases: 9,
    withoutActiveOwner: 0.24,
    oldCode: 0.4,
    scorecard: 7.4,
  },
  series: series(alloc(shape(211, WEEKS, 0.6), 6_100)),
  people: people(24, 2184, 3, 1, 612),
  peopleTotal: 24,
  age: age([92, 104, 110, 96, 74, 68, 68]),
  reviews: { waits: waits(2.2, 91), pulls: 909, withinDay: 0.9 },
  tide: tide(40, 2184),
};

const FENWICK: Side = {
  ...base("fenwick", "fenwick"),
  description: "A web framework in Go that renders on the server.",
  language: { name: "Go", share: 0.78 },
  licence: "Apache 2.0",
  lastCommit: AT - 2 * 3600,
  yours: 22,
  numbers: {
    maintainers: 41,
    busFactor: 11,
    people: 188,
    lines: 1_400_000,
    stars: 21_500,
    commits: 5210,
    merged: 1974,
    firstReview: 22_200,
    releases: 26,
    withoutActiveOwner: 0.09,
    oldCode: 0.52,
    scorecard: 8.6,
  },
  series: series(alloc(shape(545, WEEKS, 0.5), 13_000)),
  people: people(188, 5210, 11, 47, 22),
  peopleTotal: 188,
  age: age([210, 190, 150, 130, 160, 180, 380]),
  reviews: { waits: waits(3.9, 44), pulls: 1974, withinDay: 0.86 },
  tide: tide(14, 5210),
};

const KESTREL: Side = {
  ...base("kestrel", "kestrel"),
  description: "A UI runtime with its own compiler, in C++.",
  language: { name: "C++", share: 0.64 },
  licence: "Apache 2.0",
  lastCommit: AT - 180,
  yours: 2,
  numbers: {
    maintainers: 1106,
    busFactor: 214,
    people: 4302,
    lines: 28_100_000,
    stars: 138_000,
    commits: 61_240,
    merged: 19_880,
    firstReview: 68_400,
    releases: 11,
    withoutActiveOwner: 0.31,
    oldCode: 0.68,
    scorecard: 6.9,
  },
  series: series(
    alloc(
      shape(556, WEEKS, 0.3).map((v) => v * 0.3 + 0.7),
      180_000,
    ),
  ),
};

const SALT: Side = {
  ...base("saltmarsh", "saltmarsh"),
  description: "A small web framework in Rust.",
  language: { name: "Rust", share: 0.97 },
  licence: "MIT",
  lastCommit: AT - 2 * DAY,
  yours: 1,
  numbers: {
    maintainers: 2,
    busFactor: 1,
    people: 9,
    lines: 88_000,
    stars: 1870,
    commits: 410,
    merged: 122,
    firstReview: 93_600,
    releases: 4,
    withoutActiveOwner: 0.12,
    oldCode: 0.31,
    scorecard: 5.1,
  },
  series: series(SALTMARSH.weeks),
};

const TINY: Side = {
  ...base("mayachen", "notes-cli"),
  language: { name: "Shell", share: 1 },
  numbers: {
    ...base("", "").numbers,
    maintainers: 1,
    busFactor: 1,
    people: 1,
    lines: 340,
    stars: 0,
    commits: 11,
    releases: 0,
    withoutActiveOwner: 0,
    oldCode: 0,
  },
  series: series([...zeros(150), 3, 0, 4, 0, 1, 3]),
  people: [{ name: "Maya Chen", login: null, commits: 11, held: true, you: true }],
  peopleTotal: 1,
  age: age([0.34]),
  tide: { firstDay, waiting: zeros(365), releases: [] },
};

const READING: Side = {
  ...base("loom-ui", "loom"),
  state: "reading",
  status: null,
  lastCommit: null,
  numbers: { ...base("", "").numbers, stars: 812 },
};

const FAILED: Side = {
  ...base("northwind", "a-very-long-repository-name-that-cannot-fit-its-place"),
  state: "failed",
  href: null,
  status: null,
  lastCommit: null,
};

const BUNDLE = (fixture.reports as unknown as Report[]).map(sideOfReport);

const view = (sides: Side[], beside?: number) => (
  <CompareView
    sides={sides}
    at={AT}
    oldBefore={2023}
    beside={beside}
    onRemove={() => {}}
    onBeside={() => {}}
  />
);

export const twoRepositories = () => view([ATLAS, FENWICK]);

export default {
  title: "Screens/Comparing",
  stories: [
    { name: "Two", width: 1198, node: view([ATLAS, FENWICK]) },
    { name: "Two on a phone", width: 390, node: view([ATLAS, FENWICK]) },
    { name: "Two at 820", width: 747, node: view([ATLAS, FENWICK]) },
    { name: "Three", width: 1198, node: view([ATLAS, FENWICK, KESTREL]) },
    { name: "Four", width: 1198, node: view([ATLAS, FENWICK, KESTREL, SALT]) },
    { name: "Four on a phone", width: 390, node: view([ATLAS, FENWICK, KESTREL, SALT], 2) },
    { name: "Very different sizes", width: 1198, node: view([TINY, FENWICK]) },
    { name: "Being read and failed", width: 1198, node: view([ATLAS, READING, FAILED]) },
    { name: "One being read", width: 1198, node: view([ATLAS, READING]) },
    { name: "From a Shared link", width: 1198, node: view(BUNDLE) },
    { name: "Loading", width: 1198, node: <CompareLoading names={["o/atlas", "o/fenwick"]} /> },
    { name: "Nothing chosen", width: 1198, node: <CompareStart names={[]} onAdd={() => {}} /> },
    {
      name: "One chosen",
      width: 390,
      node: <CompareStart names={["northwind/atlas"]} onAdd={() => {}} />,
    },
  ],
} satisfies Gallery;
