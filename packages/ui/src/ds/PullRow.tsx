import type { MouseEvent, ReactNode } from "react";
import { tight } from "../format";
import { Avatar } from "./Avatar";
import { Checks, type ChecksState } from "./Checks";
import { cx, rowRing } from "./cx";
import { Label, MoreLabels } from "./Label";
import { Size } from "./Size";
import { Stretch } from "./Stretch";

type Who = { name: string; login?: string | null };

export type PullRowProps = {
  number: number;
  title: string;
  checks: ChecksState;
  failed?: number;
  mark?: ReactNode;
  labels?: readonly string[];
  author: Who;
  lines: number;
  reviewers?: readonly Who[];
  waiting: string;
  selected?: boolean;
  href?: string;
  onOpen?: (event: MouseEvent<HTMLElement>) => void;
  className?: string;
  "data-preview"?: string;
};

/** One open pull request on one line. */
export function PullRow({
  number,
  title,
  checks,
  failed,
  mark,
  labels = [],
  author,
  lines,
  reviewers = [],
  waiting,
  selected = false,
  href,
  onOpen,
  className,
  "data-preview": preview,
}: PullRowProps) {
  const [first, ...more] = labels;
  return (
    <div className="@container">
      <div
        data-preview={preview}
        data-selected={selected || undefined}
        className={cx(
          "relative flex h-11.5 items-center gap-3 border-b border-line-subtle pr-6 pl-5",
          selected ? "bg-surface-selected" : "hov:bg-surface-hover",
          rowRing,
          className,
        )}
      >
        {mark ?? <Checks state={checks} failed={failed} word={false} />}
        <span className="w-14 shrink-0 type-small-13 whitespace-nowrap text-tertiary">
          #{number}
        </span>
        <Stretch
          href={href}
          onClick={onOpen}
          aria-current={selected ? "true" : undefined}
          title={title}
          className="min-w-0 flex-1 truncate type-body-14 text-primary"
        >
          {title}
        </Stretch>
        {first && (
          <span className="flex shrink-0 items-center @max-[900px]:hidden">
            <Label name={first} />
            {more.length > 0 && <MoreLabels names={more} />}
          </span>
        )}
        <span className="shrink-0 @max-xl:hidden" title={author.name}>
          <Avatar login={author.login} name={author.name} size={20} />
          <span className="sr-only">by {author.name}</span>
        </span>
        <Size lines={lines} className="w-11 shrink-0 @max-lg:hidden" />
        <span className="w-11 shrink-0 text-right type-small-13 whitespace-nowrap text-secondary @max-2xl:hidden">
          {tight(lines)}
        </span>
        <span
          className="flex w-13 shrink-0 -space-x-1 @max-2xl:hidden"
          title={
            reviewers.length > 0
              ? `Reviewers: ${reviewers.map((r) => r.name).join(", ")}`
              : "No reviewers"
          }
        >
          {reviewers.slice(0, 3).map((r) => (
            <Avatar
              key={r.name}
              login={r.login}
              name={r.name}
              size={20}
              className="ring-1 ring-surface-sheet"
            />
          ))}
        </span>
        <span className="w-11.5 shrink-0 text-right type-small-13 whitespace-nowrap text-secondary">
          {waiting}
        </span>
      </div>
    </div>
  );
}
