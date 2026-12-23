import { CheckCircle, Loading02, XCircle } from "@untitledui/icons";
import { Button } from "./Button";
import { cx } from "./cx";

export type ToastKind = "done" | "working" | "failed";

const LOOK = {
  done: { mark: CheckCircle, tone: "text-secondary" },
  working: { mark: Loading02, tone: "text-watch motion-safe:animate-spin" },
  failed: { mark: XCircle, tone: "text-act" },
} as const;

/** What just happened, at the bottom of the window. */
export function Toast({
  kind = "done",
  text,
  action,
  phone = false,
  className,
}: {
  kind?: ToastKind;
  text: string;
  action?: { label: string; onClick: () => void };
  phone?: boolean;
  className?: string;
}) {
  const look = LOOK[kind];
  const Mark = look.mark;
  return (
    <div
      role={kind === "failed" ? "alert" : "status"}
      className={cx(
        "flex max-w-[calc(100vw-2rem)] items-center border border-line-strong bg-surface-raised shadow-pop",
        phone
          ? "h-14 w-89.5 gap-3 rounded-xl pr-1 pl-4"
          : "h-11 w-max gap-2.5 rounded-lg pr-2 pl-3.5 max-sm:h-14",
        className,
      )}
    >
      <Mark size={phone ? 20 : 16} className={cx("shrink-0", look.tone)} aria-hidden />
      <span
        className={cx(
          "min-w-0 truncate text-primary",
          phone ? "flex-1 type-body-16" : "type-body-14",
        )}
      >
        {text}
      </span>
      {action &&
        (phone ? (
          <button
            type="button"
            onClick={action.onClick}
            className="h-12 shrink-0 cursor-pointer rounded-md px-3 type-body-16-medium text-primary"
          >
            {action.label}
          </button>
        ) : (
          <Button size="xs" variant="tertiary" onClick={action.onClick} className="max-sm:h-11">
            {action.label}
          </Button>
        ))}
    </div>
  );
}
