import type { ReactNode } from "react";
import { Tag01 } from "@untitledui/icons";
import { Avatar } from "./Avatar";
import type { Icon } from "./Button";
import { cx } from "./cx";

/** Something that happened, newest first: one sentence, who first. */
export function FeedRow({
  text,
  when,
  person,
  icon: Mark = Tag01,
  className,
}: {
  text: ReactNode;
  when: ReactNode;
  person?: { name: string; login?: string | null };
  icon?: Icon;
  className?: string;
}) {
  return (
    <div className={cx("flex items-start gap-3", className)}>
      {person ? (
        <Avatar
          login={person.login}
          name={person.name}
          size={24}
          className="max-sm:size-7!"
        />
      ) : (
        <span
          aria-hidden
          className="grid size-6 shrink-0 place-items-center rounded-full bg-data-track text-secondary max-sm:size-7 max-sm:bg-transparent"
        >
          <Mark size={14} className="max-sm:size-5" />
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 pt-0.5 max-sm:pt-0">
        <span className="type-body-14 text-primary max-sm:type-body-16-medium">{text}</span>
        <span className="type-small-13 text-tertiary max-sm:text-secondary">{when}</span>
      </span>
    </div>
  );
}
