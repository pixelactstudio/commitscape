import { CheckCircle, Loading02, Minus, XCircle } from "@untitledui/icons";
import { many } from "../format";
import { cx } from "./cx";

export type ChecksState = "passed" | "failed" | "running" | "none";

/** What the checks of a change say, as a shape and words. */
export function Checks({
  state,
  failed = 1,
  word = true,
  words,
  className,
}: {
  state: ChecksState;
  failed?: number;
  word?: boolean;
  words?: string;
  className?: string;
}) {
  const look = {
    passed: { mark: CheckCircle, tone: "text-secondary", words: "Checks passed" },
    failed: { mark: XCircle, tone: "text-act", words: `${many(failed, "check", "checks")} failed` },
    running: { mark: Loading02, tone: "text-watch", words: "Checks running" },
    none: { mark: Minus, tone: "text-tertiary", words: "No checks" },
  }[state];
  const Mark = look.mark;
  return (
    <span
      className={cx("inline-flex items-center gap-1 type-small-13 whitespace-nowrap", className)}
      title={words ?? look.words}
    >
      <Mark size={16} className={cx("shrink-0", look.tone)} aria-hidden />
      <span className={word ? (state === "failed" ? "text-act" : "text-secondary") : "sr-only"}>
        {words ?? look.words}
      </span>
    </span>
  );
}
