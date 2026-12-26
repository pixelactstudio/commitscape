export const DAY = 86_400;

export const KIND_WORDS: Record<string, { label: string; key: string }> = {
  features: { label: "Feature", key: "feature" },
  fixes: { label: "Fix", key: "fix" },
  docs: { label: "Docs", key: "docs" },
  refactors: { label: "Refactor", key: "refactor" },
  tests: { label: "Test", key: "test" },
  performance: { label: "Perf", key: "perf" },
  style: { label: "Style", key: "style" },
  "build and CI": { label: "Build", key: "build" },
  chores: { label: "Chore", key: "chore" },
  reverts: { label: "Revert", key: "revert" },
  dependencies: { label: "Dependencies", key: "build" },
  ci: { label: "CI", key: "ci" },
  other: { label: "Other", key: "other" },
};

/** The time of day on a clock `offset` minutes east of UTC, "13:31". */
export function clock(at: number, offset: number): string {
  const local = (((at + offset * 60) % DAY) + DAY) % DAY;
  return `${String(Math.floor(local / 3600)).padStart(2, "0")}:${String(Math.floor((local % 3600) / 60)).padStart(2, "0")}`;
}
