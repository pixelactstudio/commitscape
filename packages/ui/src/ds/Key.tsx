import type { ReactNode } from "react";
import { cx } from "./cx";

export type KeyTone = "amount" | "changed" | "you" | "rest" | "line" | "act" | "old";

const MARK: Record<KeyTone, string> = {
  amount: "size-2 rounded-[2px] bg-data-amount-4",
  changed: "size-2 rounded-[2px] bg-data-amount-6",
  you: "size-2 rounded-[2px] bg-data-you",
  rest: "size-2 rounded-[2px] bg-data-rest",
  line: "h-0.5 w-2.5 bg-data-amount-6",
  act: "size-2 rounded-[2px] bg-status-act",
  old: "size-2 rounded-[2px] bg-data-old-1",
};

/** What one colour of a drawing means. */
export function Key({
  tone,
  children,
  className,
}: {
  tone: KeyTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cx("inline-flex items-center gap-1.5 type-small-13 text-secondary", className)}
    >
      <span aria-hidden className={cx("shrink-0", MARK[tone])} />
      {children}
    </span>
  );
}
