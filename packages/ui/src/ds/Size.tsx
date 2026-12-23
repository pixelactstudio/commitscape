import { grouped } from "../format";
import { cx } from "./cx";

const SIZES = [
  { name: "XS", under: 10 },
  { name: "S", under: 50 },
  { name: "M", under: 250 },
  { name: "L", under: 1000 },
  { name: "XL", under: Infinity },
] as const;

export type SizeName = (typeof SIZES)[number]["name"];

/** The size a change of this many lines has. */
export function sizeOf(lines: number): SizeName {
  return SIZES.find((size) => lines < size.under)!.name;
}

/** How big a change is, as five bars and a letter. */
export function Size({ lines, className }: { lines: number; className?: string }) {
  const index = SIZES.findIndex((size) => lines < size.under);
  const name = SIZES[index]!.name;
  return (
    <span
      className={cx("inline-flex items-center gap-1.5", className)}
      title={`${grouped(lines)} lines`}
    >
      <svg width="19" height="12" viewBox="0 0 19 12" className="shrink-0" aria-hidden>
        {SIZES.map((size, i) => (
          <rect
            key={size.name}
            x={i * 4}
            y={9 - i * 2}
            width="3"
            height={3 + i * 2}
            rx=".75"
            className={i <= index ? "fill-secondary" : "fill-data-track"}
          />
        ))}
      </svg>
      <span className="w-4 type-label-12-medium text-secondary">{name}</span>
      <span className="sr-only">, {grouped(lines)} lines</span>
    </span>
  );
}
