import { Avatar } from "../ds/Avatar";
import { cx } from "../ds/cx";
import { grouped, short } from "../format";
import type { Scale } from "./tall";
import { examplesOf, partOf } from "./tall";
import type { Key } from "./paint";
import { STYLE } from "./rows";

const WIDE = 15;
const TALL = 34;
const FOOT = 3.5;

function Column({ x, base, tall }: { x: number; base: number; tall: number }) {
  const r = WIDE / 2;
  const top = base - tall;
  return (
    <g>
      <path
        d={`M${x - r} ${top}V${base}L${x} ${base + FOOT}V${top + FOOT}Z`}
        className="fill-data-amount-4"
        fillOpacity={0.78}
      />
      <path
        d={`M${x + r} ${top}V${base}L${x} ${base + FOOT}V${top + FOOT}Z`}
        className="fill-data-amount-5"
      />
      <path
        d={`M${x - r} ${top}L${x} ${top - FOOT}L${x + r} ${top}L${x} ${top + FOOT}Z`}
        className="fill-data-amount-3"
      />
    </g>
  );
}

/** How to read a column, drawn: three of them as tall as the land would draw files of so many lines. */
export function Reading({ scale, several }: { scale: Scale; several: boolean }) {
  const lines = examplesOf(scale);
  return (
    <figure className="flex shrink-0 items-center gap-3" data-reading>
      <svg width={124} height={58} viewBox="0 0 124 58" aria-hidden className="block">
        {lines.map((n, i) => {
          const x = 20 + i * 42;
          const tall = (1 / 8 + (partOf(n, scale) * 7) / 8) * TALL;
          return (
            <g key={n}>
              <Column x={x} base={40} tall={tall} />
              <text
                x={x}
                y={56}
                textAnchor="middle"
                className="fill-secondary type-label-12 tabular-nums"
              >
                {grouped(n)}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="flex flex-col type-label-12 text-secondary">
        <span className="type-label-12-medium text-primary">
          {several ? "A column is a few files" : "A column is a file"}
        </span>
        <span>Taller has more lines</span>
        <span>An island is a folder</span>
      </figcaption>
    </figure>
  );
}

/** What the colours of the land mean, with how many files each holds: pointing at one lights only those, pressing it keeps them lit. */
export function TerrainKey({
  keyOf,
  only,
  onOnly,
  onHover,
  className,
}: {
  keyOf: Key;
  only: number | null;
  onOnly: (row: number | null) => void;
  onHover: (row: number | null) => void;
  className?: string;
}) {
  return (
    <div className={cx("flex min-w-0 flex-1 flex-col justify-center gap-1", className)}>
      <ul
        aria-label={keyOf.title}
        onPointerLeave={() => onHover(null)}
        className="flex max-h-[60px] flex-wrap items-center gap-x-4 gap-y-1 overflow-hidden max-sm:max-h-none max-sm:flex-nowrap max-sm:overflow-x-auto"
      >
        <li className="shrink-0 type-label-12-medium whitespace-nowrap text-primary">
          {keyOf.title}
        </li>
        {keyOf.rows.map((r) => (
          <li key={r.label} className="shrink-0">
            <button
              type="button"
              aria-pressed={only === r.index}
              onClick={() => onOnly(only === r.index ? null : r.index)}
              onPointerEnter={(e) => e.pointerType === "mouse" && onHover(r.index)}
              onFocus={(e) => e.currentTarget.matches(":focus-visible") && onHover(r.index)}
              onBlur={() => onHover(null)}
              className={cx(
                "flex h-6 cursor-pointer items-center gap-1.5 rounded-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary max-sm:h-11",
                only !== null && only !== r.index && "opacity-50",
              )}
            >
              <Mark colour={r.colour} style={r.style} />
              {r.person !== undefined && <Avatar login={r.login} name={r.label} size={16} />}
              <span className="max-w-32 truncate type-label-12 text-secondary">{r.label}</span>
              <span className="type-label-12-medium whitespace-nowrap text-primary tabular-nums">
                {short(r.count)}
              </span>
            </button>
          </li>
        ))}
        {keyOf.aside > 0 && (
          <li
            title="Files that came in bulk, such as copies of other projects, and that nobody here keeps. They stand pale and small, and are not counted."
            className="flex h-6 shrink-0 items-center gap-1.5 type-label-12 whitespace-nowrap text-tertiary"
          >
            <span aria-hidden className="size-2.5 rounded-[2px] bg-data-ground opacity-60" />
            Copied in, not counted
            <span className="tabular-nums">{short(keyOf.aside)}</span>
          </li>
        )}
      </ul>
    </div>
  );
}

/** The mark of one colour of the key, hollow where the land is drawn so. */
export function Mark({ colour, style }: { colour: string; style: number }) {
  return (
    <span
      aria-hidden
      className={cx(
        "size-2.5 shrink-0 rounded-[2px]",
        style === STYLE.hollow && "border-2 bg-surface-sheet",
      )}
      style={
        style === STYLE.hollow
          ? { borderColor: `var(--${colour})` }
          : { background: `var(--${colour})` }
      }
    />
  );
}
