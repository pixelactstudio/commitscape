import { cx } from "./cx";

export type PresenceState = "active" | "quiet" | "gone";

const WORD: Record<PresenceState, string> = { active: "Active", quiet: "Quiet", gone: "Gone" };

/** Whether someone is still about: a full dot, a half one, a hollow one. */
export function Presence({
  state,
  word = true,
  label,
  className,
}: {
  state: PresenceState;
  word?: boolean;
  /** Said in place of the state's own word. */
  label?: string;
  className?: string;
}) {
  return (
    <span
      className={cx("inline-flex items-center gap-1.5 type-small-13 text-secondary", className)}
    >
      <svg
        width="8"
        height="8"
        viewBox="0 0 8 8"
        fill="none"
        className="shrink-0"
        role={word ? undefined : "img"}
        aria-label={word ? undefined : WORD[state]}
        aria-hidden={word || undefined}
      >
        {state === "active" && <circle cx="4" cy="4" r="4" className="fill-primary" />}
        {state === "quiet" && (
          <>
            <circle cx="4" cy="4" r="3.25" strokeWidth="1.5" className="stroke-status-watch" />
            <path d="M4 .75a3.25 3.25 0 0 1 0 6.5z" className="fill-status-watch" />
          </>
        )}
        {state === "gone" && (
          <circle cx="4" cy="4" r="3.25" strokeWidth="1.5" className="stroke-status-act" />
        )}
      </svg>
      {word && (label ?? WORD[state])}
    </span>
  );
}
