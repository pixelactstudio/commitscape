import { cx } from "./cx";

const bar = "block rounded-[3px] bg-data-track";

/** The shape of a row or a chart that is still coming, so nothing moves when it does. It does not shimmer. */
export function SkeletonRow({
  shape = "one",
  className,
}: {
  shape?: "one" | "two" | "chart";
  className?: string;
}) {
  if (shape === "chart")
    return (
      <div aria-hidden className={cx("h-40 px-5 py-4", className)}>
        <svg viewBox="0 0 760 128" preserveAspectRatio="none" className="size-full">
          <path
            d="M0 127V96C60 90 90 60 150 66S240 100 300 84S390 34 450 48S560 92 620 70S720 50 760 58V127Z"
            className="fill-data-track"
          />
          <path
            d="M0 127.5H760"
            className="stroke-line-default"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </div>
    );
  return (
    <div
      aria-hidden
      className={cx(
        "flex items-center border-b border-line-subtle px-6",
        shape === "one" ? "h-11.5 gap-3" : "h-17 gap-4",
        className,
      )}
    >
      <span
        className={cx(
          "shrink-0 bg-data-track",
          shape === "one" ? "size-4 rounded-full" : "size-8 rounded-lg",
        )}
      />
      {shape === "one" ? (
        <>
          <span className={cx(bar, "h-2.5 w-65 max-w-[50%]")} />
          <span className="flex-1" />
          <span className={cx(bar, "h-2.5 w-15")} />
          <span className={cx(bar, "h-2.5 w-9")} />
        </>
      ) : (
        <span className="flex min-w-0 flex-1 flex-col gap-2">
          <span className={cx(bar, "h-2.5 w-65 max-w-[60%]")} />
          <span className={cx(bar, "h-2 w-95 max-w-[90%]")} />
        </span>
      )}
      {shape === "two" && (
        <>
          <span className={cx(bar, "h-2.5 w-15")} />
          <span className={cx(bar, "h-2.5 w-9")} />
        </>
      )}
    </div>
  );
}
