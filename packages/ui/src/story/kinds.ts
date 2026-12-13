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
