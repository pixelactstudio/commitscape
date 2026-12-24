import type { MouseEvent } from "react";
import { short } from "../format";
import { Avatar } from "./Avatar";
import { cx, rowRing } from "./cx";
import { Stretch } from "./Stretch";

export type CommitRowProps = {
  title: string;
  author: { name: string; login?: string | null };
  folder?: string | null;
  pull?: number | null;
  added: number | null;
  removed: number | null;
  time: string;
  selected?: boolean;
  href?: string;
  onOpen?: (event: MouseEvent<HTMLElement>) => void;
  className?: string;
  "data-preview"?: string;
};

/** One commit on one line. */
export function CommitRow({
  title,
  author,
  folder,
  pull,
  added,
  removed,
  time,
  selected = false,
  href,
  onOpen,
  className,
  "data-preview": preview,
}: CommitRowProps) {
  return (
    <div className="@container">
      <div
        data-preview={preview}
        className={cx(
          "relative flex h-11 items-center gap-2.5 border-b border-line-subtle pr-6 pl-5",
          selected ? "bg-surface-selected" : "hov:bg-surface-hover",
          rowRing,
          className,
        )}
      >
        <span title={author.name} className="shrink-0">
          <Avatar login={author.login} name={author.name} size={20} />
          <span className="sr-only">{author.name}: </span>
        </span>
        <Stretch
          href={href}
          onClick={onOpen}
          title={title}
          className="min-w-0 flex-1 truncate type-body-14 text-primary"
        >
          {title}
        </Stretch>
        {folder !== undefined && (
          <span
            className="w-37 shrink-0 truncate type-small-13 text-tertiary @max-[900px]:hidden"
            title={folder ?? undefined}
          >
            {folder}
          </span>
        )}
        <span className="w-13 shrink-0 type-small-13 whitespace-nowrap text-secondary @max-xl:hidden">
          {pull ? `#${pull}` : ""}
        </span>
        <span className="w-11.5 shrink-0 text-right type-small-13 whitespace-nowrap text-primary @max-lg:hidden">
          {added === null ? "" : `+${short(added)}`}
        </span>
        <span className="w-11.5 shrink-0 type-small-13 whitespace-nowrap text-tertiary @max-lg:hidden">
          {removed === null ? "" : `−${short(removed)}`}
        </span>
        <span className="w-9 shrink-0 text-right type-small-13 whitespace-nowrap text-secondary">
          {time}
        </span>
      </div>
    </div>
  );
}
