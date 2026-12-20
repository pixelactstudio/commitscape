/** A steady, made-up number in [0, 1) for drawings: the same on every build. */
export function noise(i: number, seed = 0): number {
  const x = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export const WEEKS = Array.from({ length: 53 }, (_, i) => {
  const trend = 30 + i * 0.55 + 14 * Math.sin(i / 6);
  const v = Math.round(trend + noise(i, 1) * 22 - 6);
  const before = Math.round(trend * 0.82 + noise(i, 2) * 18 - 4);
  const added = Math.round((v * 110 + noise(i, 3) * 2600) / 100) * 100;
  const removed = Math.round((v * 85 + noise(i, 4) * 2400) / 100) * 100;
  return {
    commits: i === 1 ? 16 : i === 2 || i === 3 ? 1 : i === 46 ? 90 : Math.max(4, v),
    before: Math.max(0, before),
    added,
    removed: i === 21 ? 21_000 : removed,
  };
});

export const RELEASES: { week: number; name: string | null }[] = [
  { week: 2, name: null },
  { week: 7, name: null },
  { week: 10, name: null },
  { week: 13, name: "v3.2.0" },
  { week: 18, name: null },
  { week: 22, name: null },
  { week: 26, name: null },
  { week: 30, name: "v3.3.0" },
  { week: 38, name: null },
  { week: 41, name: null },
  { week: 44, name: null },
  { week: 47, name: null },
  { week: 52, name: "v3.4.0" },
];

export const LEDGER: [string, string, string?][] = [
  ["A typical week", "41", "median"],
  ["Busiest week", "90", "12 Oct"],
  ["Active days", "287", "of 365"],
  ["Longest streak", "53 days"],
  ["Lines added", "212k"],
  ["Lines removed", "164k"],
  ["Landed a later day", "38%"],
];

export type Presence = "active" | "quiet" | "gone" | "nobody";

export type HeldFolder = {
  name: string;
  lines: string;
  bus?: number;
  share: number;
  inside: { name: string; lines: string; state: Presence; share: number; island?: boolean }[];
};

export const HELD: HeldFolder[] = [
  {
    name: "render",
    lines: "124k",
    bus: 2,
    share: 0.2,
    inside: [
      { name: "components", lines: "35k", state: "active", share: 0.3 },
      { name: "hydrate", lines: "38k", state: "active", share: 0.3 },
      { name: "shell", lines: "30k", state: "active", share: 0.22 },
      { name: "streaming", lines: "21k", state: "active", share: 0.18, island: true },
    ],
  },
  {
    name: "router",
    lines: "105k",
    bus: 2,
    share: 0.17,
    inside: [
      { name: "matching", lines: "34k", state: "active", share: 0.35 },
      { name: "cache", lines: "20k", state: "active", share: 0.22 },
      { name: "prefetch", lines: "22k", state: "active", share: 0.23 },
      { name: "loading", lines: "14k", state: "active", share: 0.2 },
    ],
  },
  {
    name: "server",
    lines: "96k",
    bus: 3,
    share: 0.16,
    inside: [
      { name: "actions", lines: "40k", state: "active", share: 0.45 },
      { name: "auth", lines: "31k", state: "gone", share: 0.33 },
      { name: "forms", lines: "12k", state: "active", share: 0.22, island: true },
    ],
  },
  {
    name: "i18n",
    lines: "58k",
    bus: 1,
    share: 0.1,
    inside: [
      { name: "messages", lines: "36k", state: "quiet", share: 0.62 },
      { name: "locales", lines: "22k", state: "quiet", share: 0.38 },
    ],
  },
  {
    name: "adapters",
    lines: "52k",
    bus: 2,
    share: 0.09,
    inside: [
      { name: "edge", lines: "28k", state: "quiet", share: 0.54 },
      { name: "node", lines: "24k", state: "active", share: 0.46 },
    ],
  },
  {
    name: "devtools",
    lines: "42k",
    share: 0.07,
    inside: [
      { name: "panel", lines: "28k", state: "gone", share: 0.66 },
      { name: "inspector", lines: "14k", state: "gone", share: 0.34 },
    ],
  },
  {
    name: "build",
    lines: "38k",
    share: 0.07,
    inside: [
      { name: "bundler", lines: "24k", state: "active", share: 0.63 },
      { name: "manifest", lines: "14k", state: "active", share: 0.37, island: true },
    ],
  },
  {
    name: "cli",
    lines: "44k",
    bus: 1,
    share: 0.08,
    inside: [
      { name: "commands", lines: "26k", state: "active", share: 0.6, island: true },
      { name: "scaffold", lines: "18k", state: "active", share: 0.4, island: true },
    ],
  },
  {
    name: "scripts",
    lines: "19k",
    share: 0.04,
    inside: [{ name: "nobody", lines: "19k", state: "nobody", share: 1 }],
  },
];

export const ISLANDS: { name: string; files: number; parts: [Presence | "you", number][] }[] = [
  { name: "examples", files: 156, parts: [["active", 1]] },
  {
    name: "server",
    files: 210,
    parts: [
      ["active", 0.72],
      ["gone", 0.28],
    ],
  },
  {
    name: "router",
    files: 240,
    parts: [
      ["you", 0.5],
      ["active", 0.5],
    ],
  },
  {
    name: "i18n",
    files: 150,
    parts: [
      ["quiet", 0.8],
      ["active", 0.2],
    ],
  },
  { name: "scripts", files: 60, parts: [["nobody", 1]] },
  {
    name: "adapters",
    files: 140,
    parts: [
      ["quiet", 0.45],
      ["active", 0.55],
    ],
  },
];

export const KINDS: [string, number, string, string][] = [
  ["Feature", 609, "28%", "↗ 2 pts"],
  ["Fix", 548, "25%", "↗ 3 pts"],
  ["Refactor", 251, "11%", "↘ 2 pts"],
  ["Chore", 240, "11%", "→ 0 pts"],
  ["Docs", 188, "9%", "↗ 1 pt"],
  ["Test", 162, "7%", "↗ 2 pts"],
  ["Other", 186, "9%", "→ 0 pts"],
];

export const PEOPLE: {
  name: string;
  seen: string;
  you?: boolean;
  commits: number;
  share: string;
  trend: string;
}[] = [
  { name: "Jordan Ellis", seen: "today", commits: 771, share: "35%", trend: "↘ 3 pts" },
  { name: "Maya Chen", seen: "today", you: true, commits: 612, share: "28%", trend: "↗ 6 pts" },
  { name: "Priya Nair", seen: "yesterday", commits: 398, share: "18%", trend: "↗ 4 pts" },
  { name: "Sam Okafor", seen: "3d ago", commits: 96, share: "4%", trend: "→ 0 pts" },
  { name: "Riley Brooks", seen: "2d ago", commits: 71, share: "3%", trend: "↗ 1 pt" },
];

export const STANDINGS: {
  owner: string;
  name: string;
  about: string;
  locked?: boolean;
  commits: number;
  ranks: [string, string, string][];
}[] = [
  {
    owner: "northwind",
    name: "atlas",
    about: "TypeScript, 48 people",
    commits: 612,
    ranks: [
      ["#2", "of 48", "31.2k lines"],
      ["#2", "of 48", "112 merged"],
      ["#1", "of 48", "141 reviews"],
    ],
  },
  {
    owner: "quarry-labs",
    name: "ledger",
    about: "Go, 14 people",
    locked: true,
    commits: 46,
    ranks: [
      ["#3", "of 14", "9.8k lines"],
      ["#2", "of 14", "33 merged"],
      ["#4", "of 14", "19 reviews"],
    ],
  },
  {
    owner: "lumen-ui",
    name: "lumen",
    about: "TypeScript, 412 people",
    commits: 32,
    ranks: [
      ["#37", "of 412", "1.8k lines"],
      ["#18", "of 412", "21 merged"],
      ["#6", "of 412", "64 reviews"],
    ],
  },
];

/** A made-up year of activity a day for the calendar: the same levels on every build. */
export function levels(count: number, seed: number): number[] {
  return Array.from({ length: count }, (_, i) => {
    const v = noise(i, seed);
    const busy = 0.55 + 0.45 * Math.sin(i / 23 + seed);
    const lit = v * busy;
    return lit > 0.5 ? 4 : lit > 0.36 ? 3 : lit > 0.24 ? 2 : lit > 0.14 ? 1 : 0;
  });
}
