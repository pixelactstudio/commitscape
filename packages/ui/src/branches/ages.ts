import type { BranchState } from "@commitscape/data";

export const AGES = [
  { label: "Today", upTo: 1 },
  { label: "1–3 days", upTo: 3 },
  { label: "4–7 days", upTo: 7 },
  { label: "1–2 weeks", upTo: 14 },
  { label: "2–4 weeks", upTo: 30 },
  { label: "1–2 months", upTo: 60 },
  { label: "2–3 months", upTo: 90 },
  { label: "3–6 months", upTo: 182 },
  { label: "6–12 months", upTo: 365 },
  { label: "1–2 years", upTo: 730 },
  { label: "2 years +", upTo: Number.POSITIVE_INFINITY },
] as const;

export const BANDS: readonly { state: Exclude<BranchState, "merged">; from: number; to: number }[] =
  [
    { state: "flight", from: 0, to: 4 },
    { state: "waiting", from: 5, to: 6 },
    { state: "abandoned", from: 7, to: 10 },
  ];

/** Which age column a branch falls in, by the days since its last commit. */
export function ageColumn(days: number): number {
  const i = AGES.findIndex((a) => days <= a.upTo);
  return i === -1 ? AGES.length - 1 : i;
}

/** The middle of a list of numbers, or null for none. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? (s[m] ?? null) : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
}
