import { workKeyOf, type WorkItem, type WorkMore } from "@commitscape/data";

const TITLES = [
  "Show the nearest boundary when a loader throws",
  "Split loaders.ts into read and revalidate",
  "Drop two copies of the route table",
  "Keep prefetched routes when the window loses focus",
  "Stream works behind proxies that buffer",
  "docs: how loaders are cached",
  "Fix the crash on an empty route file",
  "perf: read the manifest once",
];

const at = (day: number) => new Date(Date.UTC(2026, 8, 1 + day, 10)).toISOString();

const piece = (repo: string, n: number, day: number, hidden = false): WorkItem => ({
  kind: "pr",
  repo: hidden ? "" : repo,
  private: hidden,
  title: hidden ? "" : TITLES[n % TITLES.length]!,
  url: hidden ? "" : `https://github.com/${repo}/pull/${2700 + n}`,
  at: at(day),
  number: hidden ? null : 2700 + n,
  sha: null,
  additions: 20 + ((n * 137) % 900),
  deletions: (n * 53) % 200,
});

export const PROOF_ITEMS: WorkItem[] = [
  ...Array.from({ length: 44 }, (_, i) => piece("northwind/atlas", i, (i * 29) % 101)),
  ...Array.from({ length: 8 }, (_, i) => piece("northwind/atlas-cli", 300 + i, (i * 41) % 101)),
  ...Array.from({ length: 6 }, (_, i) =>
    piece("quarry-labs/ledger", 600 + i, (i * 17) % 101, true),
  ),
];

const out = [
  { tag: "v3.2.1", day: 20 },
  { tag: "v3.3.0", day: 58 },
  { tag: "v3.4.0", day: 99 },
];

export const PROOF_MORE: WorkMore = {
  released: Object.fromEntries(
    PROOF_ITEMS.flatMap((i) => {
      const day = (Date.parse(i.at) - Date.parse(at(0))) / 86_400_000;
      const release = out.find((r) => r.day >= day);
      return i.repo && release ? [[workKeyOf(i), release.tag]] : [];
    }),
  ),
  releases: out.map((r) => ({
    repo: "northwind/atlas",
    tag: r.tag,
    at: Date.parse(at(r.day)) / 1000,
    items: 14,
  })),
  reviewers: Object.fromEntries(
    PROOF_ITEMS.flatMap((i) => (i.repo ? [[workKeyOf(i), ["jordanellis"]]] : [])),
  ),
  reviews: { pulls: 59, repositories: [{ repo: "northwind/atlas", pulls: 59 }] },
  read: 2,
  of: 2,
};
