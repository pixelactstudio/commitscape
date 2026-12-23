import type { ReactNode } from "react";
import { ChevronSelectorVertical } from "@untitledui/icons";
import { many } from "../format";
import { cx, ringInside } from "./cx";

export type CodeLineProps = {
  kind: "context" | "added" | "removed" | "file";
  oldNumber?: ReactNode;
  newNumber?: ReactNode;
  children: ReactNode;
  blame?: ReactNode;
  className?: string;
};

/** One line of code, in a change or in a file. */
export function CodeLine({
  kind,
  oldNumber,
  newNumber,
  children,
  blame,
  className,
}: CodeLineProps) {
  const number = "shrink-0 text-right type-code-12 max-sm:type-code-14 text-tertiary select-none";
  return (
    <div
      className={cx(
        "flex min-h-5 min-w-max items-center pr-4",
        kind === "added" && "bg-data-added-soft",
        kind === "removed" && "bg-surface-sunken",
        className,
      )}
    >
      {kind === "file" ? (
        <>
          <span className={cx(number, "w-11")}>{newNumber}</span>
          <span className="w-5 shrink-0" />
        </>
      ) : (
        <>
          <span className={cx(number, "w-11")}>{oldNumber}</span>
          <span className={cx(number, "w-10")}>{newNumber}</span>
          <span className="w-8 shrink-0 text-center type-code-12 text-secondary select-none">
            {kind === "added" ? "+" : kind === "removed" ? "−" : ""}
          </span>
        </>
      )}
      <code
        className={cx(
          "flex-1 type-code-12 max-sm:type-code-14 whitespace-pre",
          kind === "removed" ? "text-secondary" : "text-primary",
        )}
      >
        {children}
      </code>
      {blame && (
        <span className="sticky right-4 shrink-0 pl-4 type-label-12 text-tertiary">{blame}</span>
      )}
    </div>
  );
}

/** Lines folded away, said in words; pressing shows them when they are there to show. */
export function CodeFold({
  lines,
  onOpen,
  label,
}: {
  lines?: number;
  onOpen?: () => void;
  label?: string;
}) {
  const words = label ?? `${many(lines ?? 0, "line", "lines")} without a change`;
  const look =
    "flex min-h-7 w-full items-center gap-1.5 bg-surface-sunken py-1 pr-4 pl-4 text-left type-small-13 text-secondary";
  const body = (
    <>
      <ChevronSelectorVertical size={14} className="shrink-0" aria-hidden />
      {words}
    </>
  );
  if (!onOpen) return <div className={look}>{body}</div>;
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cx(look, "cursor-pointer hov:text-primary", ringInside)}
    >
      {body}
    </button>
  );
}
