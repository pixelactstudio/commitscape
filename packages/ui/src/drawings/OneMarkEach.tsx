import { useMemo } from "react";
import { paint } from "./math";
import { layoutMarks } from "./marksLayout";

/** A number that was reached, one mark for each, the newest outside. */
export function OneMarkEach({
  count,
  size,
  label,
  you = false,
}: {
  count: number;
  size: number;
  label: string;
  /** Drawn in your colour, on your own pages. */
  you?: boolean;
}) {
  const layout = useMemo(() => layoutMarks(count, size), [count, size]);
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={layout.each > 1 ? `${label}. A mark is ${layout.each}.` : label}
      overflow="visible"
      className="block max-w-full"
    >
      {layout.paths.map((p) => (
        <path key={p.token} d={p.d} fill={paint(you ? "data-you" : p.token)} />
      ))}
    </svg>
  );
}
