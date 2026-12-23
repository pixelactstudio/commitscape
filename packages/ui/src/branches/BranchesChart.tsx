import { useMemo, useState, type CSSProperties, type KeyboardEvent } from "react";
import { Avatar } from "../ds/Avatar";
import { cx, ringInside } from "../ds/cx";
import { Pressable } from "../ds/Pressable";
import { grouped } from "../format";
import { axisOf, STATE_WORDS, thicknessOf, type OpenState, type Piece } from "./model";

export type BranchesChartProps = {
  pieces: readonly Piece[];
  label: string;
  counts: Record<OpenState, number>;
  mine: boolean;
  active: string | null;
  onActive: (key: string | null) => void;
  onSelect: (piece: Piece) => void;
  hrefOf: (piece: Piece) => string | undefined;
  describe: (piece: Piece) => string;
};

const TONE: Record<OpenState | "you", string> = {
  flight: "bg-data-amount-5",
  waiting: "bg-data-quiet",
  abandoned: "bg-data-held ring-1 ring-line-control",
  you: "bg-data-you",
};

const COLUMNS = "grid-cols-[17rem_minmax(0,1fr)] max-sm:grid-cols-1";

const toneOf = (p: Piece): string => TONE[p.you && p.state !== "abandoned" ? "you" : p.state];

const KEYS = ["ArrowDown", "ArrowUp", "Home", "End"];

const pct = (place: number): string => `${Math.round(place * 10_000) / 100}%`;

/** Every open branch, or what one person has open, as a line on a time axis: from its newest last commit to its oldest, as thick as the commits the default branch does not have. Nothing overlaps, and each name stands in its own place. */
export function BranchesChart({
  pieces,
  label,
  counts,
  mine,
  active,
  onActive,
  onSelect,
  hrefOf,
  describe,
}: BranchesChartProps) {
  const axis = useMemo(() => axisOf(pieces), [pieces]);
  const [focus, setFocus] = useState(0);
  const lines = axis.ticks.slice(1).map((t) => pct(t.at));
  const grid: CSSProperties = {
    backgroundImage: lines
      .map(() => "linear-gradient(var(--line-subtle), var(--line-subtle))")
      .join(","),
    backgroundSize: lines.map(() => "1px 100%").join(","),
    backgroundPosition: lines.map((at) => `${at} 0`).join(","),
    backgroundRepeat: "no-repeat",
  };

  const move = (e: KeyboardEvent<HTMLElement>) => {
    if (!KEYS.includes(e.key)) return;
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-piece]")];
    if (items.length === 0) return;
    const at = items.findIndex((el) => el === document.activeElement);
    const next =
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? items.length - 1
          : Math.max(0, Math.min(items.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)));
    e.preventDefault();
    items[next]?.focus();
    setFocus(Number(items[next]?.dataset.piece ?? 0));
  };

  return (
    <div
      role="group"
      aria-label={label}
      onKeyDown={move}
      className="flex flex-col gap-2 px-6 pt-4 pb-3 max-sm:px-4"
    >
      <p className="flex flex-wrap items-center gap-x-5 gap-y-1.5 type-small-13 text-secondary">
        {(["flight", "waiting", "abandoned"] as const).map((state) => (
          <span key={state} className="flex items-center gap-2">
            <span aria-hidden className={cx("size-2.5 rounded-full", TONE[state])} />
            {STATE_WORDS[state]} {grouped(counts[state])}
          </span>
        ))}
        {mine && (
          <span className="flex items-center gap-2">
            <span aria-hidden className={cx("size-2.5 rounded-full", TONE.you)} />
            Yours
          </span>
        )}
      </p>
      <div
        aria-hidden
        className={cx("grid gap-x-4 type-label-12 text-tertiary max-sm:hidden", COLUMNS)}
      >
        <span className="flex">
          <span className="ml-auto w-12 pl-2 text-right">Commits</span>
        </span>
        <span />
      </div>
      <ul className="flex flex-col">
        {pieces.map((p, i) => {
          const left = axis.at(p.newest);
          const right = axis.at(p.oldest);
          const thick = thicknessOf(p.ahead);
          const href = hrefOf(p);
          const live = p.open !== null || p.filter !== null;
          const row = (
            <>
              <span className="flex min-w-0 items-center gap-2">
                {p.kind === "rest" ? (
                  <span aria-hidden className="size-4 shrink-0" />
                ) : (
                  <Avatar login={p.login} name={p.author} size={16} />
                )}
                <span
                  className={cx(
                    "min-w-0 truncate type-body-14-medium",
                    p.you ? "text-you" : "text-primary",
                  )}
                >
                  {p.title}
                </span>
                {p.kind !== "branch" && (
                  <span className="shrink-0 truncate type-small-13 text-tertiary">{p.note}</span>
                )}
                <span className="ml-auto w-12 shrink-0 pl-2 text-right type-small-13 text-secondary">
                  {grouped(p.ahead)}
                </span>
              </span>
              <span aria-hidden style={grid} className="relative mx-3 block h-full min-h-7.5">
                <span
                  className={cx(
                    "absolute top-1/2 block -translate-y-1/2 rounded-full shadow-[0_2px_0_0_var(--data-shade-far)]",
                    toneOf(p),
                  )}
                  style={{
                    left: `calc(${pct(left)} - ${thick / 2}px)`,
                    width: `calc(${pct(right - left)} + ${thick}px)`,
                    height: thick,
                  }}
                />
              </span>
            </>
          );
          const shared = cx(
            "relative grid min-h-7.5 w-full items-center gap-x-4 rounded-sm text-left max-sm:gap-y-1 max-sm:py-2",
            COLUMNS,
            active === p.key && "bg-surface-hover",
          );
          return (
            <li key={p.key}>
              {live ? (
                <Pressable
                  href={href}
                  data-piece={i}
                  tabIndex={i === focus ? 0 : -1}
                  aria-label={describe(p)}
                  title={describe(p)}
                  onClick={(e) => {
                    if (href !== undefined && p.open !== null) {
                      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
                        return;
                      e.preventDefault();
                    }
                    onSelect(p);
                  }}
                  onPointerEnter={() => onActive(p.key)}
                  onPointerLeave={() => onActive(null)}
                  onFocus={() => onActive(p.key)}
                  onBlur={() => onActive(null)}
                  className={cx("cursor-pointer no-underline", shared, ringInside)}
                >
                  {row}
                </Pressable>
              ) : (
                <div
                  role="img"
                  aria-label={describe(p)}
                  title={describe(p)}
                  onPointerEnter={() => onActive(p.key)}
                  onPointerLeave={() => onActive(null)}
                  className={shared}
                >
                  {row}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div aria-hidden className={cx("grid gap-x-4", COLUMNS)}>
        <span className="max-sm:hidden" />
        <span className="relative mx-3 block h-5">
          {axis.ticks.map((t) => (
            <span
              key={t.label}
              style={{ left: pct(t.at) }}
              className={cx(
                "absolute top-0 type-label-12 whitespace-nowrap text-tertiary",
                t.at > 0.03 && "-translate-x-1/2",
              )}
            >
              {t.label}
            </span>
          ))}
        </span>
      </div>
    </div>
  );
}
