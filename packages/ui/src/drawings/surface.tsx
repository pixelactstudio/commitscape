import { useState, type CSSProperties, type ReactNode, type Ref } from "react";
import { useKeepInside, type usePointer } from "./hooks";
import { paint } from "./math";

const RAMPS = {
  amount: [
    [0, "data-hill-foot"],
    [0.12, "data-hill-low"],
    [0.38, "data-hill-mid"],
    [0.68, "data-hill-high"],
    [1, "data-hill-crest"],
  ],
  crest: [
    [0, "data-amount-4"],
    [0.2, "data-amount-5"],
    [0.6, "data-amount-6"],
    [1, "data-amount-7"],
  ],
  you: [
    [0, "data-you-foot"],
    [0.25, "data-you-low"],
    [0.65, "data-you-high"],
    [1, "data-you-crest"],
  ],
  rest: [
    [0, "data-rest-soft"],
    [1, "data-rest"],
  ],
} as const;

export type RampName = keyof typeof RAMPS;

/** A gradient that belongs to the scale: from the ground line to the top of the scale, so one colour is one number. */
export function Ramp({
  id,
  ramp,
  from,
  to,
  across,
}: {
  id: string;
  ramp: RampName;
  from: number;
  to: number;
  across?: boolean;
}) {
  return (
    <linearGradient
      id={id}
      gradientUnits="userSpaceOnUse"
      x1={across ? from : 0}
      y1={across ? 0 : from}
      x2={across ? to : 0}
      y2={across ? 0 : to}
    >
      {RAMPS[ramp].map(([offset, token]) => (
        <stop key={token} offset={offset} stopColor={paint(token)} />
      ))}
    </linearGradient>
  );
}

const KINDS = {
  label: { className: "type-label-12", baseline: 12 },
  "label-medium": {
    className: "type-label-12-medium",
    baseline: 12,
  },
  small: { className: "type-small-13", baseline: 13 },
  "small-medium": {
    className: "type-small-13-medium",
    baseline: 13,
  },
  body: { className: "type-body-14", baseline: 15 },
  "body-medium": { className: "type-body-14-medium", baseline: 15 },
  heading: { className: "type-heading-16", baseline: 16 },
  figure: { className: "type-figure-20", baseline: 19 },
} as const;

/** Words in a drawing. `y` is the top of their line, as in the design. */
export function Label({
  x,
  y,
  kind = "label",
  tone = "text-secondary",
  anchor,
  children,
}: {
  x: number;
  y: number;
  kind?: keyof typeof KINDS;
  tone?: string;
  anchor?: "start" | "middle" | "end";
  children: ReactNode;
}) {
  const { className, baseline } = KINDS[kind];
  return (
    <text x={x} y={y + baseline} textAnchor={anchor} className={className} fill={paint(tone)}>
      {children}
    </text>
  );
}

export type TipRow = { swatch?: string; name: string; value?: string };

export type TipSpec = {
  x: number;
  y: number;
  title: string;
  rows?: TipRow[];
  above?: boolean;
};

const TIP_WIDTH = 216;

/** What is said beside the pointer. It stands on the side with room, or above a finger. */
export function Tip({
  x,
  y,
  title,
  rows,
  width,
  height,
  above,
}: TipSpec & { width: number; height: number }) {
  const style: CSSProperties = above
    ? {
        left: Math.max(0, Math.min(width - TIP_WIDTH, x - TIP_WIDTH / 2)),
        bottom: height - y + 40,
      }
    : {
        ...(x > TIP_WIDTH + 14 || x > width / 2 ? { right: width - x + 14 } : { left: x + 14 }),
        top: Math.max(0, y - 12),
      };
  const kept = useKeepInside();
  return (
    <div
      ref={kept}
      data-drawing-tip=""
      className="pointer-events-none absolute z-10 flex max-w-[calc(100vw-1rem)] flex-col gap-2 rounded-lg border border-line-strong bg-surface-raised px-3 py-2.5 whitespace-nowrap shadow-pop"
      style={{
        ...style,
        minWidth: rows?.some((r) => r.value) ? TIP_WIDTH : undefined,
      }}
    >
      <div className="truncate type-small-13 text-tertiary">{title}</div>
      {rows?.map((row) => (
        <div key={row.name} className="flex items-center gap-1.5">
          {row.swatch ? (
            <span className="size-2 rounded-[2px]" style={{ background: paint(row.swatch) }} />
          ) : null}
          <span className="type-small-13 text-secondary">{row.name}</span>
          {row.value ? (
            <span className="ml-auto pl-3 type-label-12-medium text-primary">{row.value}</span>
          ) : null}
        </div>
      ))}
    </div>
  );
}

const spoken = (tip: TipSpec | null): string =>
  tip
    ? [tip.title, ...(tip.rows ?? []).map((r) => `${r.name} ${r.value ?? ""}`.trim())].join(", ")
    : "";

/**
 * The frame every drawing stands in: one element with a sentence for those who cannot see it, one
 * Tab stop when it answers, the tooltip, and the numbers as a table where the page has them nowhere.
 */
export function Surface({
  box,
  label,
  width,
  height,
  pointer,
  tip,
  table,
  overlay,
  children,
  hidden,
}: {
  box: Ref<HTMLDivElement>;
  label: string;
  width: number;
  height: number;
  pointer?: ReturnType<typeof usePointer<any>>;
  tip?: TipSpec | null;
  table?: ReactNode;
  overlay?: ReactNode;
  children: ReactNode;
  hidden?: boolean;
}) {
  const { ref, ...handlers } = pointer?.handlers ?? { ref: undefined };
  return (
    <div ref={box} data-drawing-box="" className="relative w-full min-w-0">
      <div
        {...handlers}
        ref={ref}
        role={hidden ? undefined : "img"}
        aria-label={hidden ? undefined : label}
        aria-hidden={hidden || undefined}
        tabIndex={pointer && !hidden ? 0 : undefined}
        className="relative w-full touch-pan-y select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--text-primary)"
        style={{ height }}
      >
        <svg
          width="100%"
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          overflow="visible"
          aria-hidden="true"
          className="block"
        >
          {children}
        </svg>
        {overlay}
        {tip ? (
          <Tip {...tip} width={width} height={height} above={tip.above || pointer?.touch} />
        ) : null}
      </div>
      {pointer ? (
        <span className="sr-only" aria-live="polite">
          {spoken(tip ?? null)}
        </span>
      ) : null}
      {table}
    </div>
  );
}

const ROWS_FIRST = 12;

/** The numbers of a drawing for those who cannot see it, where the page does not have them: how many rows there are, the first of them, and the rest when they are asked for. */
export function DataTable({
  caption,
  columns,
  rows,
}: {
  caption: string;
  columns: string[];
  rows: (string | number)[][];
}) {
  const [all, setAll] = useState(false);
  const read = (cell: string | number) =>
    typeof cell === "number" ? Math.round(cell * 100) / 100 : cell;
  const shown = all ? rows : rows.slice(0, ROWS_FIRST);
  return (
    <table className="sr-only" aria-rowcount={rows.length + 1}>
      <caption>{caption}</caption>
      <thead>
        <tr>
          {columns.map((c) => (
            <th key={c} scope="col">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {shown.map((row, i) => (
          <tr key={`${row[0]}-${i}`}>
            {row.map((cell, j) =>
              j === 0 ? (
                <th key={j} scope="row">
                  {read(cell)}
                </th>
              ) : (
                <td key={j}>{read(cell)}</td>
              ),
            )}
          </tr>
        ))}
        {shown.length < rows.length && (
          <tr>
            <td colSpan={columns.length}>
              <button type="button" tabIndex={-1} onClick={() => setAll(true)}>
                Read all {rows.length} rows
              </button>
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

/** Words that stand where a drawing would say nothing. */
export function Words({
  title,
  note,
  height = 120,
}: {
  title: string;
  note?: string;
  height?: number;
}) {
  return (
    <div
      className="flex w-full flex-col items-center justify-center gap-0.5 rounded-lg border border-line-default px-4 text-center"
      style={{ height }}
    >
      <p className="type-body-14-medium text-secondary">{title}</p>
      {note ? <p className="type-small-13 text-tertiary">{note}</p> : null}
    </div>
  );
}
