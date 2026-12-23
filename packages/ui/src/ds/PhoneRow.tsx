import type { ReactNode } from "react";
import { Check, GitPullRequest, ShieldOff } from "@untitledui/icons";
import { Avatar } from "./Avatar";
import type { Icon } from "./Button";
import { cx, rowRing } from "./cx";
import { IconButton } from "./IconButton";
import { Stretch } from "./Stretch";

export type PhoneRowProps = {
  title: ReactNode;
  reason: ReactNode;
  where?: string;
  age?: string;
  level?: "normal" | "act" | "watch";
  icon?: Icon;
  person?: { name: string; login?: string | null };
  href?: string;
  onOpen?: () => void;
  onDone?: () => void;
  className?: string;
  "data-preview"?: string;
};

/** On a phone, whatever is a row on the desktop: the words wrap and the whole row is touched. */
export function PhoneRow({
  title,
  reason,
  where,
  age,
  level = "normal",
  icon,
  person,
  href,
  onOpen,
  onDone,
  className,
  "data-preview": preview,
}: PhoneRowProps) {
  const Mark = icon ?? (level === "act" ? ShieldOff : GitPullRequest);
  return (
    <div
      data-preview={preview}
      className={cx("relative flex items-start gap-3 px-4 py-3.5", rowRing, className)}
    >
      {person ? (
        <Avatar login={person.login} name={person.name} size={28} />
      ) : (
        <span
          aria-hidden
          className={cx(
            "grid size-7 shrink-0 place-items-center",
            level === "act"
              ? "text-status-act"
              : level === "watch"
                ? "text-status-watch"
                : "text-secondary",
          )}
        >
          <Mark size={20} />
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Stretch href={href} onClick={onOpen} className="type-body-16-medium text-primary">
          {title}
        </Stretch>
        <span className="type-small-13 text-secondary">{reason}</span>
        {where && <span className="type-small-13 text-tertiary">{where}</span>}
      </span>
      {age && <span className="shrink-0 type-small-13 whitespace-nowrap text-tertiary">{age}</span>}
      {onDone && (
        <IconButton
          icon={Check}
          label="Mark done"
          size="touch"
          onClick={onDone}
          className="relative -my-2.5 -mr-2"
        />
      )}
    </div>
  );
}
