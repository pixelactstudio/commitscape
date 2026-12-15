import type { PullChecks, PullCloses } from "@commitscape/data";
import { EntityLink } from "../kit/link";
import { Badge } from "../sheet/atoms";
import type { Mark } from "../sheet/tones";
import * as to from "../to";

const CHECKS: Record<PullChecks, { word: string; tone: Mark }> = {
  success: { word: "Checks passed", tone: "active" },
  failure: { word: "Checks failed", tone: "gone" },
  error: { word: "Checks errored", tone: "gone" },
  pending: { word: "Checks running", tone: "slate" },
  expected: { word: "Checks expected", tone: "slate" },
};

/** What a pull request's checks say, in words: passed, failed, errored, running or expected. */
export const checksWord = (state: PullChecks): string => CHECKS[state].word;

/** The state of a commit's checks as GitHub last told it. */
export function ChecksBadge({ state, title }: { state: PullChecks; title?: string }) {
  return (
    <Badge tone={CHECKS[state].tone} title={title}>
      {CHECKS[state].word}
    </Badge>
  );
}

/** The issues a pull request says it closes, each a link to the issue. */
export function ClosesLine({ closes }: { closes: readonly PullCloses[] | undefined }) {
  if (!closes || closes.length === 0) return null;
  return (
    <span className="text-ink-3">
      · closes{" "}
      {closes.map((c, i) => (
        <span key={c.issue}>
          {i > 0 && ", "}
          <EntityLink
            to={to.issue(c.issue)}
            className="font-medium text-ink no-underline hover:underline"
          >
            <span title={c.title}>#{c.issue}</span>
          </EntityLink>
        </span>
      ))}
    </span>
  );
}
