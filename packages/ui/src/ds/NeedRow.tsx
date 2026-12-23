import type { ReactNode } from "react";
import { Check, GitPullRequest, ShieldOff } from "@untitledui/icons";
import { Button } from "./Button";
import type { Icon } from "./Button";
import { cx, rowRing } from "./cx";
import { IconButton } from "./IconButton";
import { Stretch } from "./Stretch";

export type NeedRowProps = {
  title: ReactNode;
  reason: ReactNode;
  where: string;
  age: string;
  act?: boolean;
  done?: boolean;
  icon?: Icon;
  href?: string;
  onOpen?: () => void;
  action?: { label: string; onClick?: () => void; href?: string; primary?: boolean };
  onUndo?: () => void;
  /** Marks the row done; the button shows on hover and focus, and always where nothing hovers. */
  onDone?: () => void;
  className?: string;
  "data-preview"?: string;
};

/** One thing that waits for you: what it is, why it is yours, where, since when, and the one thing to do. */
export function NeedRow({
  title,
  reason,
  where,
  age,
  act = false,
  done = false,
  icon,
  href,
  onOpen,
  action,
  onUndo,
  onDone,
  className,
  "data-preview": preview,
}: NeedRowProps) {
  const Mark = done ? Check : (icon ?? (act ? ShieldOff : GitPullRequest));
  return (
    <div
      data-preview={preview}
      data-done={done || undefined}
      className={cx(
        "group @container relative flex min-h-17 items-center gap-4 px-6 hov:bg-surface-hover",
        rowRing,
        className,
      )}
    >
      <span
        aria-hidden
        className={cx(
          "grid size-8 shrink-0 place-items-center rounded-lg border",
          act && !done
            ? "border-status-act-soft bg-status-act-soft text-act"
            : "border-line-subtle bg-surface-sunken text-secondary",
        )}
      >
        <Mark size={16} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Stretch
          href={href}
          onClick={onOpen}
          className={cx("truncate type-body-14-medium", done ? "text-tertiary" : "text-primary")}
        >
          {title}
        </Stretch>
        <span className={cx("truncate type-small-13", done ? "text-tertiary" : "text-secondary")}>
          {reason}
        </span>
      </span>
      <span
        className="w-31 shrink-0 type-small-13 break-words text-secondary @max-2xl:hidden @min-4xl:w-52 @min-4xl:truncate @min-6xl:w-72"
        title={where}
      >
        {where.split("/").flatMap((part, i) => (i === 0 ? [part] : ["/", <wbr key={i} />, part]))}
      </span>
      <span className="w-10 shrink-0 text-right type-small-13 whitespace-nowrap text-tertiary">
        {age}
      </span>
      {onDone && !done && (
        <IconButton
          icon={Check}
          label="Mark done"
          size="xs"
          onClick={onDone}
          className="relative opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
        />
      )}
      <span className="relative flex w-28 shrink-0 justify-end @max-xl:w-auto">
        {done
          ? onUndo && (
              <button
                type="button"
                onClick={onUndo}
                className="cursor-pointer rounded-sm type-body-14 text-primary hov:underline"
              >
                Undo
              </button>
            )
          : action && (
              <Button
                size="xs"
                variant={action.primary ? "primary" : "secondary"}
                href={action.href}
                onClick={action.onClick}
              >
                {action.label}
              </Button>
            )}
      </span>
    </div>
  );
}
