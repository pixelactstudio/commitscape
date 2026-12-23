import type { PullChecks } from "@commitscape/data";
import { Badge } from "../sheet/atoms";
import type { Mark } from "../sheet/tones";

const CHECKS: Record<PullChecks, { word: string; tone: Mark }> = {
  success: { word: "Checks passed", tone: "active" },
  failure: { word: "Checks failed", tone: "gone" },
  error: { word: "Checks errored", tone: "gone" },
  pending: { word: "Checks running", tone: "slate" },
  expected: { word: "Checks expected", tone: "slate" },
};

/** The state of a commit's checks as GitHub last told it. */
export function ChecksBadge({ state, title }: { state: PullChecks; title?: string }) {
  return (
    <Badge tone={CHECKS[state].tone} title={title}>
      {CHECKS[state].word}
    </Badge>
  );
}
