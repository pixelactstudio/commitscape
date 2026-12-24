import type { ReactNode } from "react";
import { ChevronRight, ClockCheck, Package, UserX01 } from "@untitledui/icons";
import type { Icon } from "./Button";
import { cx, rowRing } from "./cx";
import { Stretch } from "./Stretch";

export type FindingLevel = "act" | "watch" | "good";

const LOOK: Record<FindingLevel, { mark: Icon; tone: string; words: string }> = {
  act: { mark: UserX01, tone: "text-act", words: "Needs action" },
  watch: { mark: Package, tone: "text-watch", words: "Worth watching" },
  good: { mark: ClockCheck, tone: "text-secondary", words: "Good" },
};

export type FindingProps = {
  level: FindingLevel;
  title: ReactNode;
  reason: ReactNode;
  action: string;
  href?: string;
  onOpen?: () => void;
  icon?: Icon;
  className?: string;
  "data-preview"?: string;
};

/** Something in a repository worth opening, from a written rule. The whole row opens it. */
export function Finding({
  level,
  title,
  reason,
  action,
  href,
  onOpen,
  icon,
  className,
  "data-preview": preview,
}: FindingProps) {
  const look = LOOK[level];
  const Mark = icon ?? look.mark;
  return (
    <div
      data-preview={preview}
      className={cx(
        "relative flex gap-3 py-4 pr-5 pl-6 hov:bg-surface-hover max-sm:py-3.5 max-sm:pr-4",
        rowRing,
        className,
      )}
    >
      <span className="flex h-5 shrink-0 items-center max-sm:size-7 max-sm:justify-center">
        <Mark size={16} className={cx(look.tone, "max-sm:size-5")} aria-hidden />
        <span className="sr-only">{look.words}: </span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1 max-sm:gap-0.5">
        <span className="type-body-14-medium text-primary">{title}</span>
        <span className="type-small-13 text-secondary">{reason}</span>
        <Stretch
          href={href}
          onClick={onOpen}
          className="flex items-center gap-1 pt-1 type-small-13 text-primary max-sm:-mt-0.5 max-sm:pt-0"
        >
          <span className="max-sm:sr-only">{action}</span>
          <ChevronRight size={14} className="text-tertiary max-sm:hidden" aria-hidden />
        </Stretch>
      </span>
    </div>
  );
}
