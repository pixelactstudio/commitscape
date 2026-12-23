import type { ReactNode } from "react";
import { ChevronRight } from "@untitledui/icons";
import { Button, cx, Pressable, ringInside, WaitingPane } from "../ds";

/** A part that is still coming: the room it will take, so nothing moves when it does, a spinner after a moment and, after two seconds, words on what is being read. */
export function Waiting({ height, label }: { height: number; label: string }) {
  return (
    <WaitingPane
      height={height}
      words={label}
      chart={height >= 260}
      rows={Math.max(2, Math.min(5, Math.floor(height / 72)))}
      className="w-full"
    />
  );
}

/** A part that could not be read, said in its own place. */
export function Failed({
  words,
  onRetry,
  height,
}: {
  words: string;
  onRetry?: () => void;
  height?: number;
}) {
  return (
    <div
      role="alert"
      style={height === undefined ? undefined : { minHeight: height }}
      className="flex w-full flex-col items-start justify-center gap-2"
    >
      <p className="type-body-14 text-secondary">{words}</p>
      {onRetry && (
        <Button size="sm" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

/** A link under a list: "All 27 repositories". */
export function More({
  href,
  onClick,
  children,
  className,
}: {
  href?: string;
  onClick?: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Pressable
      href={href}
      onClick={onClick}
      className={cx(
        "inline-flex w-fit cursor-pointer items-center gap-1 rounded-sm type-body-14 text-primary no-underline hov:underline max-sm:min-h-11 max-sm:type-body-16-medium",
        ringInside,
        className,
      )}
    >
      {children}
      <ChevronRight size={16} className="shrink-0 text-tertiary" aria-hidden />
    </Pressable>
  );
}

/** A line under a hairline, or a heading with the line that says what is drawn. */
export function Head({
  title,
  note,
  level = "heading",
  id,
  aside,
  className,
}: {
  title: ReactNode;
  note?: ReactNode;
  level?: "page" | "lead" | "heading";
  id?: string;
  aside?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("flex items-start gap-4", className)}>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h2
          id={id}
          className={cx(
            "text-balance text-primary",
            level === "page"
              ? "type-title-28"
              : level === "lead"
                ? "type-heading-20"
                : "type-heading-16 max-sm:type-heading-20",
          )}
        >
          {title}
        </h2>
        {note !== undefined && (
          <p
            className={cx(
              "text-pretty text-secondary",
              level === "heading" ? "type-small-13" : "type-body-14",
            )}
          >
            {note}
          </p>
        )}
      </div>
      {aside}
    </div>
  );
}
