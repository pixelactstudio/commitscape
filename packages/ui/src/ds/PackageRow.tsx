import { AlertTriangle, Calendar, Check, Eye } from "@untitledui/icons";
import type { Icon } from "./Button";
import { cx, rowRing } from "./cx";
import { Stretch } from "./Stretch";

export type PackageNeed = "act" | "plan" | "watch" | "fine";

const NEED: Record<PackageNeed, { mark: Icon; word: string; tone: string; text: string }> = {
  act: { mark: AlertTriangle, word: "Act", tone: "text-act", text: "type-body-14-medium text-act" },
  plan: {
    mark: Calendar,
    word: "Plan",
    tone: "text-secondary",
    text: "type-body-14-medium text-primary",
  },
  watch: { mark: Eye, word: "Watch", tone: "text-watch", text: "type-body-14-medium text-watch" },
  fine: { mark: Check, word: "Fine", tone: "text-tertiary", text: "type-body-14 text-secondary" },
};

export type PackageRowProps = {
  need: PackageNeed;
  name: string;
  used: string;
  latest: string | null;
  behind: string;
  runs: string;
  files?: string;
  addedBy: string;
  selected?: boolean;
  href?: string;
  onOpen?: () => void;
  className?: string;
  "data-preview"?: string;
};

/** One dependency: what it needs, how far behind it is, where it runs and who added it. */
export function PackageRow({
  need,
  name,
  used,
  latest,
  behind,
  runs,
  files,
  addedBy,
  selected = false,
  href,
  onOpen,
  className,
  "data-preview": preview,
}: PackageRowProps) {
  const look = NEED[need];
  const Mark = look.mark;
  return (
    <div className="@container">
      <div
        data-preview={preview}
        className={cx(
          "relative flex h-11.5 items-center gap-4 px-6",
          selected ? "bg-surface-selected" : "hov:bg-surface-hover",
          rowRing,
          className,
        )}
      >
        <span className="flex w-21 shrink-0 items-center gap-2">
          <Mark size={16} className={cx("shrink-0", look.tone)} aria-hidden />
          <span className={look.text}>{look.word}</span>
        </span>
        <Stretch
          href={href}
          onClick={onOpen}
          title={name}
          className="min-w-0 flex-1 truncate type-body-14-medium text-primary"
        >
          {name}
        </Stretch>
        <span className="w-21 shrink-0 truncate type-code-12 text-secondary" title={used}>
          {used}
        </span>
        <span
          className="w-21 shrink-0 truncate type-code-12 text-primary @max-3xl:hidden"
          title={latest ?? undefined}
        >
          {latest ?? "Unknown"}
        </span>
        <span
          className="w-44 shrink-0 truncate type-small-13 text-secondary @max-2xl:hidden"
          title={behind}
        >
          {behind}
        </span>
        <span className="w-24 shrink-0 truncate type-small-13 text-secondary @max-4xl:hidden">
          {runs}
        </span>
        {files !== undefined && (
          <span className="w-18 shrink-0 text-right type-small-13 whitespace-nowrap text-secondary @max-4xl:hidden">
            {files}
          </span>
        )}
        <span
          className="w-30 shrink-0 truncate type-small-13 text-secondary @max-5xl:hidden"
          title={addedBy}
        >
          {addedBy}
        </span>
      </div>
    </div>
  );
}
