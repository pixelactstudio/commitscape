import {
  FileMinus02,
  FilePlus02,
  GitBranch01,
  Lock01,
  UserCheck01,
  UserX01,
  Zap,
} from "@untitledui/icons";
import { cx } from "../ds";
import type { NoteIcon, ReviewNote } from "./insight";

const ICONS: Record<NoteIcon, typeof Zap> = {
  hotspot: Zap,
  missing: FileMinus02,
  yours: UserCheck01,
  behind: GitBranch01,
  tests: FilePlus02,
  gone: UserX01,
  island: Lock01,
};

const TONE = { act: "text-act", watch: "text-watch", note: "text-secondary" } as const;

const SPOKEN = { act: "Needs action: ", watch: "Worth watching: ", note: "" } as const;

/** What to know before a review, one thing a line, each with its shape. */
export function Notes({
  notes,
  roomy = false,
  wide = false,
}: {
  notes: ReviewNote[];
  roomy?: boolean;
  wide?: boolean;
}) {
  return (
    <ul
      className={cx(
        "max-sm:gap-4",
        wide
          ? "grid grid-cols-[repeat(auto-fill,minmax(min(100%,22rem),1fr))] gap-x-10 gap-y-5"
          : cx("flex flex-col", roomy ? "gap-5" : "gap-3"),
      )}
    >
      {notes.map((n) => {
        const Mark = ICONS[n.icon];
        return (
          <li
            key={n.key}
            className={cx(
              "flex items-start gap-3",
              roomy && n.level === "note" && n.key !== "yours" && "max-sm:hidden",
            )}
          >
            <span className="flex h-5 shrink-0 items-center max-sm:h-6 max-sm:w-6 max-sm:justify-center">
              <Mark size={16} className={cx("max-sm:size-5", TONE[n.level])} aria-hidden />
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="type-body-14-medium text-primary">
                <span className="sr-only">{SPOKEN[n.level]}</span>
                {n.title}
              </span>
              <span className="type-small-13 text-pretty text-secondary">{n.text}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
