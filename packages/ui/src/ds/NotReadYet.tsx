import { monotone } from "./monotone";
import { cx } from "./cx";

export type NotReadShape = "hills" | "river" | "strata" | "land";

const steps = Array.from({ length: 13 }, (_, i) => i * 30);

const HILLS = [
  { y: 24, a: 5, q: 0 },
  { y: 46, a: 8, q: 40 },
  { y: 72, a: 14, q: -60 },
  { y: 108, a: 26, q: 20 },
];

const hill = ({ y, a, q }: (typeof HILLS)[number]) =>
  monotone(
    steps.map(
      (x) => [x, y - a * (0.55 + 0.45 * Math.sin((x + q) / 57) * Math.cos((x - q) / 31))] as const,
    ),
  );

const bank = (side: 1 | -1) =>
  monotone(
    steps.map((x) => [x, 60 + side * (30 + 13 * Math.sin(x / 62) + 7 * Math.cos(x / 29))] as const),
  );

const STRATA = [92, 70, 54, 46, 38, 32].reduce<{ x: number; w: number }[]>((all, width) => {
  const last = all.at(-1);
  return [...all, { x: last ? last.x + last.w + 9 : 0.5, w: width - 4 }];
}, []);

const dashed = {
  fill: "none",
  strokeWidth: 1.25,
  strokeDasharray: "3 5",
  vectorEffect: "non-scaling-stroke",
} as const;

/** A place kept for a drawing that has not been read: the outline of what will stand there. */
export function NotReadYet({ shape, className }: { shape: NotReadShape; className?: string }) {
  return (
    <svg
      viewBox="0 0 360 120"
      preserveAspectRatio="none"
      role="img"
      aria-label="Not read yet"
      className={cx("h-30 w-full", className)}
    >
      {shape === "hills" &&
        HILLS.map((row) => (
          <g key={row.y}>
            <path d={hill(row)} {...dashed} className="stroke-line-control" />
            <path
              d={`M0 ${row.y + 4}H360`}
              className="stroke-line-subtle"
              vectorEffect="non-scaling-stroke"
            />
          </g>
        ))}
      {shape === "river" && (
        <>
          <path d={bank(-1)} {...dashed} className="stroke-line-control" />
          <path d={bank(1)} {...dashed} className="stroke-line-control" />
        </>
      )}
      {shape === "strata" &&
        STRATA.map(({ x, w }) => (
          <path
            key={x}
            d={`M${x} .5h${w}V119.5h-${w}Z M${x} 44h${w} M${x} 82h${w}`}
            {...dashed}
            className="stroke-line-control"
          />
        ))}
      {shape === "land" && (
        <path
          d="M44 62C52 28 118 14 170 22S206 60 188 82S70 104 44 62Z M214 40C232 20 306 18 322 46S296 92 254 86S198 60 214 40Z"
          {...dashed}
          className="stroke-line-control"
        />
      )}
    </svg>
  );
}
