import type { Gallery } from "../../gallery/story";
import { alloc, DAY, DAYS_ALL, END, LINES_BY_DAY, RELEASES, rnd, times } from "../../gallery/atlas";
import { ActivityView, type ActivityViewProps } from "./ActivityView";
import { kindsOf, leadOf, sizeSentence, weekFinding, type Series, type Show } from "./model";

const first = END / DAY - 364;

const releases = RELEASES.map((r) => ({ name: r.version, time: r.at / 1000 })).filter(
  (r) => r.time / 86_400 >= first,
);

const MONTH_TOTALS: [number, number[]][] = [
  [612, [5, 3, 4, 4, 6, 5, 4, 8, 10, 10, 7, 4]],
  [498, [7, 5, 6, 8, 5, 3, 5, 8, 4, 4, 2, 1]],
  [305, [1, 1, 2, 2, 3, 3, 4, 9, 4, 3, 4, 1]],
  [214, [1, 1, 1, 2, 2, 1, 3, 3, 4, 4, 4, 1]],
  [555, [4, 3, 3, 6, 5, 3, 6, 7, 6, 10, 7, 4]],
];

const periods = (() => {
  const each = MONTH_TOTALS.map(([total, weights]) => alloc(weights, total));
  return times(12, (i) => {
    const kinds = each.map((months) => months[i]!);
    return {
      start: Date.UTC(2026, i, 1) / 1000,
      commits: kinds.reduce((a, b) => a + b, 0),
      kinds,
    };
  });
})();

const commits = DAYS_ALL.slice(-365);

const series: Series = {
  first,
  commits,
  people: commits.map((n) => Math.min(9, Math.ceil(n / 2))),
  added: LINES_BY_DAY.added,
  removed: LINES_BY_DAY.removed,
  releases,
  marks: [],
  bulk: 6,
  largest: {
    day: first + LINES_BY_DAY.big,
    commits: 4,
    added: 120,
    removed: 31_000,
    main: {
      sha: "7c0de41".padEnd(40, "0"),
      subject: "The old router was deleted (#2614)",
      person: null,
      added: 120,
      removed: 31_000,
      files: 210,
    },
  },
  kinds: ["fixes", "features", "refactors", "docs", "unclassified"],
  periods,
};

const week = (() => {
  const r = rnd(12);
  const day = [376, 467, 419, 418, 365, 77, 62];
  const shape = times(24, (h) => (h < 7 ? 0.05 : h > 9 && h < 18 ? 1 : 0.35));
  return day.map((total) =>
    alloc(
      shape.map((v) => v * (0.6 + r())),
      total,
    ),
  );
})();

const sizes = {
  commits: 2184,
  max_changeset_size: 100,
  bulk: 6,
  median: 3,
  p90: 14,
  p99: 60,
  max: 412,
  buckets: [],
};

const moments = [
  { day: 180, text: "Morgan’s last" },
  { day: 210, text: "Ines’s last" },
  { day: 232, text: "Aiyana’s first commit" },
];

const props = (show: Show, over: Partial<Series> = {}): ActivityViewProps => {
  const s = { ...series, ...over };
  return {
    lead: leadOf(s, show, "in 12 months"),
    show,
    shows: ["lines", "commits", "people"],
    onShow: () => {},
    start: new Date(first * DAY).toISOString().slice(0, 10),
    releases: s.releases.map((r) => ({ day: Math.floor(r.time / 86_400) - first, name: r.name })),
    moments,
    onDays: () => {},
    week,
    weekTitle: weekFinding(week),
    onWeek: () => {},
    kinds: kindsOf(s),
    sizes: sizeSentence(sizes),
    kindHref: (kind) => `?kind=${kind}`,
  };
};

const nothing: Partial<Series> = {
  commits: times(365, () => 0),
  added: times(365, () => 0),
  removed: times(365, () => 0),
  releases: [],
  largest: null,
  periods: [],
};

const huge: Partial<Series> = {
  commits: commits.map((n) => n * 4200),
  added: LINES_BY_DAY.added.map((n) => n * 1200),
  removed: LINES_BY_DAY.removed.map((n) => n * 1200),
  periods: periods.map((p) => ({
    ...p,
    commits: p.commits * 4200,
    kinds: p.kinds.map((n) => n * 4200),
  })),
};

const gallery: Gallery = {
  title: "Activity",
  stories: [
    { name: "Lines", width: 1198, node: <ActivityView {...props("lines")} /> },
    { name: "Commits", width: 1198, node: <ActivityView {...props("commits")} /> },
    { name: "People", width: 1198, node: <ActivityView {...props("people")} /> },
    { name: "Tablet", width: 820, node: <ActivityView {...props("lines")} /> },
    { name: "Phone", width: 390, node: <ActivityView {...props("lines")} /> },
    {
      name: "Nothing",
      width: 1198,
      node: (
        <ActivityView
          {...props("commits", nothing)}
          week={times(7, () => times(24, () => 0))}
          weekTitle={weekFinding([])}
          sizes={null}
        />
      ),
    },
    { name: "Very large", width: 1198, node: <ActivityView {...props("lines", huge)} /> },
    {
      name: "Week not read",
      width: 390,
      node: <ActivityView {...props("lines")} week={null} weekTitle={null} />,
    },
  ],
};

export default gallery;
