import type { Tone } from "../sheet/tones";
import { kindTone } from "../sheet/tones";

const KEYS: Record<string, string> = {
  features: "feature",
  feature: "feature",
  fixes: "fix",
  fix: "fix",
  refactors: "refactor",
  refactor: "refactor",
  performance: "perf",
  perf: "perf",
  style: "style",
  tests: "test",
  test: "test",
  docs: "docs",
  dependencies: "build",
  ci: "ci",
  build: "build",
  chores: "chore",
  chore: "chore",
  reverts: "revert",
  revert: "revert",
  unclassified: "other",
  other: "other",
};

const WORDS: Record<string, string> = {
  features: "Feature",
  fixes: "Fix",
  refactors: "Refactor",
  performance: "Performance",
  style: "Style",
  tests: "Test",
  docs: "Docs",
  dependencies: "Dependencies",
  ci: "CI",
  build: "Build",
  chores: "Chore",
  reverts: "Revert",
  unclassified: "Other",
  other: "Other",
};

/** A Commit Kind as the engine names it ("features", "CI") in the colour the sheet gives that Kind. */
export function kindColour(kind: string): Tone {
  return kindTone(KEYS[kind.toLowerCase()] ?? "other");
}

/** A Commit Kind as a row names it: "Feature", "Fix", "CI". */
export function kindWord(kind: string): string {
  return WORDS[kind.toLowerCase()] ?? kind.replace(/^./, (c) => c.toUpperCase());
}

/** The engine's name of a Commit Kind as the Commit List filters by it. */
export function kindKey(kind: string): string {
  return KEYS[kind.toLowerCase()] ?? kind;
}

export type Maybe<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;

export const SEVEN = ["feature", "fix", "refactor", "chore", "docs", "test", "other"] as const;

export type Seven = (typeof SEVEN)[number];

export const SEVEN_WORDS: Record<Seven, string> = {
  feature: "Feature",
  fix: "Fix",
  refactor: "Refactor",
  chore: "Chore",
  docs: "Docs",
  test: "Test",
  other: "Other",
};

/** A Commit Kind folded into the seven every screen shows: performance, style, build and revert count as Other, CI as Chore. */
export function sevenOf(kind: string): Seven {
  const k = KEYS[kind.toLowerCase()] ?? "other";
  if (k === "ci") return "chore";
  return (SEVEN as readonly string[]).includes(k) ? (k as Seven) : "other";
}

/** Commits by the seven Kinds in their fixed order, each with its word and colour. */
export function sevenKinds(
  kinds: readonly { kind: string; commits: number }[],
): { key: Seven; word: string; tone: Tone; commits: number }[] {
  const by = new Map<Seven, number>();
  for (const k of kinds) by.set(sevenOf(k.kind), (by.get(sevenOf(k.kind)) ?? 0) + k.commits);
  return SEVEN.map((key) => ({
    key,
    word: SEVEN_WORDS[key],
    tone: kindTone(key),
    commits: by.get(key) ?? 0,
  }));
}
