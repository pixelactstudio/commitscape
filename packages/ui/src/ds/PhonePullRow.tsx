import type { ReactNode } from "react";
import { tight } from "../format";
import { Checks, type ChecksState } from "./Checks";
import { cx, rowRing } from "./cx";
import { Stretch } from "./Stretch";

export type PhonePullRowProps = {
  number: number;
  title: string;
  author: string;
  yours?: boolean;
  mark?: ReactNode;
  lines?: number;
  checks: ChecksState;
  waiting: string;
  href?: string;
  onOpen?: () => void;
  className?: string;
};

/** A pull request in a list on a phone: a title of up to two lines and one sentence. */
export function PhonePullRow({
  number,
  title,
  author,
  yours = false,
  mark,
  lines,
  checks,
  waiting,
  href,
  onOpen,
  className,
}: PhonePullRowProps) {
  return (
    <div className={cx("relative flex items-start gap-3 px-4 py-3", rowRing, className)}>
      <span className="flex h-6 shrink-0 items-center">
        {mark ?? <Checks state={checks} word={false} />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Stretch href={href} onClick={onOpen} className="line-clamp-2 type-body-16 text-primary">
          {title}
        </Stretch>
        <span className="truncate type-small-13 text-secondary">
          #{number}
          {yours ? ", yours" : ` by ${author}`}
          {lines === undefined ? "" : `, ${tight(lines)} lines`}
        </span>
      </span>
      <span className="shrink-0 type-small-13 whitespace-nowrap text-secondary">{waiting}</span>
    </div>
  );
}
