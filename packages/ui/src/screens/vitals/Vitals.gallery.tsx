import type { Responses, ReviewTrend, Signals, Signs, Vitals } from "@commitscape/data";
import { END, PEOPLE, SCORECARD, SIGNS } from "../../../gallery/atlas";
import type { Gallery } from "../../../gallery/story";
import { VitalsView, type VitalsViewProps } from "./VitalsView";

const ANCHOR = Math.round(END / 1000);
const DAY = 86_400;
const MONTH = Math.round((365.25 / 12) * DAY);
const POINTS = SIGNS.commits.length;

const at = (i: number) => ANCHOR - (POINTS - 1 - i) * MONTH;

const CHECK_NAMES = [
  "Maintained",
  "CI-Tests",
  "Code-Review",
  "Dependency-Update-Tool",
  "License",
  "Security-Policy",
  "Pinned-Dependencies",
  "Branch-Protection",
  "Signed-Releases",
  "Fuzzing",
];

const person = (who: keyof typeof PEOPLE, id: number) => ({
  person: { id, name: PEOPLE[who], colour: null, login: null },
  commits: 40,
});

const vitals: Vitals = {
  anchor: ANCHOR,
  status: "active",
  last_commit: ANCHOR - 12 * 60,
  maintainers: (["jordan", "priya", "kenji", "riley", "maya", "sam", "aiyana", "nik"] as const).map(
    person,
  ),
  bus_factor: 3,
  releases: { in_year: 9, typical_gap_days: 41, since_last_days: 1 },
  trend: { commits: 612, commits_before: 540, people: 14, people_before: 13 },
  months: [],
  code_lines: 612_000,
  older_than_year: 0.61,
  concentration: null,
  knowledge: {
    lines: 612_000,
    active: 465_000,
    quiet: 40_000,
    gone: 107_000,
    nobody: 0,
    active_share: 0.76,
    quiet_share: 0.07,
    gone_share: 0.17,
    nobody_share: 0,
  },
};

const signs: Signs = {
  before: POINTS - 13,
  points: SIGNS.commits.map((commits, i) => ({
    at: at(i),
    commits,
    people: SIGNS.people[i]!,
    release_gap_days: SIGNS.gap[i]!,
    bus_factor: SIGNS.busFactor[i]!,
    without_active: SIGNS.unowned[i]! / 100,
  })),
};

const trend: ReviewTrend = {
  read: true,
  months: SIGNS.firstReview.map((hours, i) => ({ until: at(i), pulls: 40, median: hours * 3600 })),
};

const signals: Signals = {
  read_at: ANCHOR,
  scorecard: {
    date: "2026-12-07",
    score: 7.4,
    commit: null,
    url: "",
    checks: [
      ...SCORECARD.map(([reason, score], i) => ({
        name: CHECK_NAMES[i]!,
        score,
        reason,
        url: null,
      })),
      ...Array.from({ length: 8 }, (_, i) => ({
        name: `Other-check-${i}`,
        score: null,
        reason: "",
        url: null,
      })),
    ],
  },
  community: {
    health: 87,
    files: [
      "README",
      "Licence",
      "Code of conduct",
      "Contributing",
      "Security policy",
      "Issue templates",
      "Pull request template",
    ].map((name) => ({ name, found: name !== "Pull request template", url: null })),
  },
  dependents: [
    { ecosystem: "npm", name: "atlas", version: "3.4.0", direct: 800, indirect: 1104, total: 1904 },
  ],
  stars: {
    total: 4212,
    listed: 14,
    sampled: false,
    points: [210, 480, 930, 1350, 1720, 2050, 2410, 2760, 3120, 3390, 3610, 3820, 4010, 4212].map(
      (count, i) => ({ at: ANCHOR - (13 - i) * 200 * DAY, count }),
    ),
  },
  forks: { total: 391, listed: 391, sampled: false, points: [] },
  unavailable: [],
};

const responses: Responses = {
  read_at: ANCHOR,
  archived: false,
  stars: 4212,
  issues: { asked: 100, answered: 90, typical_hours: 9 },
  pulls: {
    opened: 900,
    reviewed: 850,
    typical_review_hours: 4,
    merged: 800,
    typical_merge_hours: 20,
  },
};

const ready = <T,>(data: T) => ({ data, missing: false, gathering: false, error: null });

const none = { data: null, missing: false, gathering: false, error: null };

const atlas: VitalsViewProps = {
  name: "atlas",
  vitals,
  signs: ready(signs),
  signals: ready(signals),
  responses: ready(responses),
  trend,
  licence: "MIT",
  about: "The framework our products are built with",
  allChecks: false,
  logins: new Map(),
  href: () => "#",
};

const young: VitalsViewProps = {
  ...atlas,
  name: "csv-peek",
  vitals: {
    ...vitals,
    status: "quiet",
    maintainers: [],
    last_commit: ANCHOR - 73 * DAY,
    releases: { in_year: 0, typical_gap_days: null, since_last_days: null },
  },
  signs: ready({ before: null, points: signs.points.slice(-1) }),
  signals: ready({
    ...signals,
    scorecard: null,
    dependents: [],
    stars: null,
    forks: null,
    unavailable: [{ part: "scorecard", reason: "OpenSSF has not scored this repository." }],
  }),
  trend: null,
  licence: null,
};

const gallery: Gallery = {
  title: "Screens/Vitals",
  stories: [
    { name: "Active", width: 1198, node: <VitalsView {...atlas} /> },
    { name: "Phone", width: 390, node: <VitalsView {...atlas} /> },
    { name: "Narrow, 820", width: 820, node: <VitalsView {...atlas} /> },
    { name: "Every check", width: 1198, node: <VitalsView {...atlas} allChecks /> },
    { name: "Quiet and young", width: 1198, node: <VitalsView {...young} /> },
    {
      name: "Asking and failed",
      width: 1198,
      node: (
        <VitalsView
          {...atlas}
          signs={{ ...none, error: "The engine did not answer." }}
          signals={{ ...none, gathering: true }}
          responses={none}
        />
      ),
    },
    {
      name: "Written before",
      width: 1198,
      node: (
        <VitalsView
          {...atlas}
          signs={{ ...none, missing: true }}
          signals={{ ...none, missing: true }}
        />
      ),
    },
  ],
};

export default gallery;
