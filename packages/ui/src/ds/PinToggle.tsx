import { Pin01 } from "@untitledui/icons";
import { cx, ringInside } from "./cx";

/** Pins a repository so it stays at hand; six at most, so the rest are refused with the reason. */
export function PinToggle({
  pinned,
  label,
  onToggle,
  disabled,
  busy,
}: {
  pinned: boolean;
  label: string;
  onToggle: () => void;
  disabled?: boolean;
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={pinned}
      aria-label={pinned ? `Unpin ${label}` : `Pin ${label} to the panel`}
      title={
        disabled
          ? "Six repositories are pinned. Unpin one first."
          : pinned
            ? "Unpin"
            : "Pin to the panel"
      }
      onClick={onToggle}
      disabled={disabled || busy}
      className={cx(
        "grid size-7 shrink-0 cursor-pointer place-items-center rounded-md disabled:cursor-not-allowed disabled:opacity-40",
        pinned
          ? "bg-surface-selected text-primary"
          : "text-tertiary hov:bg-surface-hover hov:text-primary",
        ringInside,
      )}
    >
      <Pin01 size={16} aria-hidden fill={pinned ? "currentColor" : "none"} />
    </button>
  );
}
