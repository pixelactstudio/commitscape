import { cx } from "./cx";

export type StepState = "done" | "now" | "next";

const WORDS: Record<StepState, string> = { done: "Done", now: "Now", next: "Not yet" };

/** One step of something that happens in order. Stands in an `<ol>`. */
export function Step({
  state,
  title,
  when,
  last = false,
  down = false,
  className,
}: {
  state: StepState;
  title: string;
  when: string;
  last?: boolean;
  down?: boolean;
  className?: string;
}) {
  return (
    <li
      aria-current={state === "now" ? "step" : undefined}
      className={cx("flex min-w-0", down ? "gap-3" : "flex-1 flex-col gap-2.5", className)}
    >
      <span
        className={cx(
          "flex shrink-0 items-center",
          down ? "w-4 flex-col gap-1 pt-1.5" : "h-3 gap-2",
        )}
        aria-hidden
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" className="shrink-0">
          {state === "done" && <circle cx="6" cy="6" r="5" className="fill-primary" />}
          {state === "now" && (
            <circle cx="6" cy="6" r="4.75" strokeWidth="2.5" className="stroke-primary" />
          )}
          {state === "next" && (
            <circle cx="6" cy="6" r="5" strokeDasharray="2 2" className="stroke-line-control" />
          )}
        </svg>
        {!last && (
          <span
            className={cx(
              "flex-1",
              state === "done" ? "bg-primary" : "bg-line-strong",
              down
                ? state === "done"
                  ? "w-[1.5px]"
                  : "w-px"
                : state === "done"
                  ? "h-[1.5px]"
                  : "h-px",
            )}
          />
        )}
      </span>
      <span className={cx("flex flex-col", down && !last && "pb-4.5")}>
        <span
          className={cx(
            "type-body-14-medium max-sm:type-body-16-medium",
            state === "next" ? "text-secondary" : "text-primary",
          )}
        >
          {title}
          <span className="sr-only">, {WORDS[state]}</span>
        </span>
        <span className="type-small-13 text-tertiary max-sm:type-body-14">{when}</span>
      </span>
    </li>
  );
}
