import { grouped, short } from "../format";
import { cx } from "../ds/cx";
import type { Key } from "./paint";
import { STYLE } from "./paint";

/** What the colours of the land mean, with how many files each holds; pressing one lights only those. */
export function TerrainKey({
  keyOf,
  only,
  onOnly,
  className,
}: {
  keyOf: Key | null;
  only: number | null;
  onOnly: (row: number | null) => void;
  className?: string;
}) {
  return (
    <div
      className={cx(
        "flex h-10 shrink-0 items-center gap-[18px] overflow-x-auto border-t border-line-subtle px-6",
        className,
      )}
    >
      {keyOf ? (
        <>
          <span className="shrink-0 type-label-12-medium whitespace-nowrap text-primary">
            {keyOf.title}
          </span>
          <ul aria-label={keyOf.title} className="flex items-center gap-[18px]">
            {keyOf.rows.map((r) => {
              const lit = only === null || only === r.index;
              return (
                <li key={r.label}>
                  <button
                    type="button"
                    aria-pressed={only === r.index}
                    onClick={() => onOnly(only === r.index ? null : r.index)}
                    className={cx(
                      "flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                      lit ? "" : "opacity-45",
                    )}
                  >
                    <Mark colour={r.colour} style={r.style} />
                    <span className="type-label-12 whitespace-nowrap text-secondary">
                      {r.label}
                    </span>
                    <span className="type-label-12-medium whitespace-nowrap text-primary">
                      {short(r.count)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <span className="min-w-4 flex-1" />
          {keyOf.deleted > 0 && (
            <span className="flex shrink-0 items-center gap-1.5">
              <span
                aria-hidden
                className="size-2.5 shrink-0 rounded-[2px] border border-line-default bg-data-shoal"
              />
              <span className="type-label-12 whitespace-nowrap text-secondary">Deleted</span>
              <span className="type-label-12-medium whitespace-nowrap text-primary">
                {grouped(keyOf.deleted)}
              </span>
            </span>
          )}
        </>
      ) : (
        <span aria-hidden className="h-2.5 w-80 rounded-sm bg-surface-sunken" />
      )}
    </div>
  );
}

/** The mark of one colour of the key, hollow or open at the top where the land is drawn so. */
export function Mark({ colour, style }: { colour: string; style: number }) {
  if (style === STYLE.hollow)
    return (
      <span
        aria-hidden
        className="size-2.5 shrink-0 rounded-[2px] border bg-surface-sheet"
        style={{ borderColor: `var(--${colour})` }}
      />
    );
  if (style === STYLE.open)
    return (
      <span
        aria-hidden
        className="size-2.5 shrink-0 rounded-[2px] border-2"
        style={{
          borderColor: `var(--${colour})`,
          background: `color-mix(in srgb, var(--${colour}) 45%, var(--surface-sheet))`,
        }}
      />
    );
  return (
    <span
      aria-hidden
      className="size-2.5 shrink-0 rounded-[2px]"
      style={{ background: `var(--${colour})` }}
    />
  );
}
