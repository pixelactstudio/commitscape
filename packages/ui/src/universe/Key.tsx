import type { ReactNode } from "react";
import { Eye, MousePointerClick } from "lucide-react";
import { grouped, share } from "../format";
import { Segmented, ShareBar, Skel } from "../sheet";
import { Button } from "../sheet/controls";
import { LENSES, type LensName } from "./lenses";
import type { KeyDef } from "./model";

/** A hex in a key's colour; faded when no file has the colour right now. */
export function HexMark({ colour, faded = false }: { colour: string; faded?: boolean }) {
  return (
    <svg width="12" height="13" viewBox="0 0 12 13" aria-hidden className="shrink-0">
      <path
        d="M6 0.6 L10.9 3.45 V9.15 L6 12 L1.1 9.15 V3.45 Z"
        fill={colour}
        fillOpacity={faded ? 0.3 : 1}
      />
    </svg>
  );
}

const CARD =
  "flex w-72 flex-col gap-3 rounded-xl border border-rule bg-canvas/95 p-3 shadow-md backdrop-blur-sm";

/** The small card over the map's top right: what the colours mean, how many files stand now, and a row a colour with its count; a row lights only its files. */
export function KeyCard({
  lens,
  onLens,
  value,
  unit,
  sub,
  def,
  counts,
  only,
  onOnly,
  lit,
}: {
  lens: LensName;
  onLens: (l: LensName) => void;
  value: number;
  unit: string;
  sub: string;
  def: KeyDef;
  counts: readonly number[];
  only: number | null;
  onOnly: (row: number | null) => void;
  lit: string;
}) {
  const total = counts.reduce((a, b) => a + b, 0);
  return (
    <div data-atlas-cover aria-label="Key" className={CARD}>
      <Segmented
        label="Colour each file by"
        value={lens}
        onChange={onLens}
        options={LENSES.map((l) => ({ value: l.value, label: l.label }))}
        className="w-full [&>*]:flex-1 [&>*]:justify-center"
      />
      <div className="flex flex-col">
        <span className="flex items-baseline gap-1.5">
          <span className="t-h2 text-ink tabular-nums">{grouped(value)}</span>
          <span className="t-small text-ink-3">{unit}</span>
        </span>
        <span className="t-micro text-ink-3">{sub}</span>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="t-small-m text-ink">{def.title}</span>
        <ShareBar
          height={6}
          parts={def.rows.map((r, k) => ({
            value: counts[k] ?? 0,
            colour: r.colour,
            label: r.label,
          }))}
        />
        <div className="-mx-1.5 flex flex-col">
          {def.rows.map((r, k) => {
            const n = counts[k] ?? 0;
            const zero = n === 0;
            const on = only === k;
            return (
              <button
                key={r.label}
                type="button"
                aria-pressed={on}
                disabled={zero && !on}
                onClick={() => onOnly(on ? null : k)}
                className={`plain-button focus-ring flex h-7 items-center gap-2 rounded-md px-1.5 text-start enabled:hover:bg-hover ${on ? "bg-hover shadow-[inset_0_0_0_1px_var(--line-strong)]" : ""}`}
              >
                <HexMark colour={r.colour} faded={zero} />
                <span
                  className={`min-w-0 flex-1 truncate t-small ${zero ? "text-ink-4" : "text-ink"}`}
                >
                  {r.label}
                </span>
                <span
                  className={`text-end t-small-m tabular-nums ${zero ? "text-ink-4" : "text-ink"}`}
                >
                  {grouped(n)}
                </span>
                <span
                  className={`w-8 text-end t-micro tabular-nums ${zero ? "text-ink-4" : "text-ink-3"}`}
                >
                  {zero ? "0%" : share(n, total)}
                </span>
              </button>
            );
          })}
        </div>
        {only === null ? (
          <span className="flex items-center gap-1.5 text-ink-3">
            <MousePointerClick size={12} aria-hidden />
            <span className="t-micro">Click a row to light only its files</span>
          </span>
        ) : (
          <div className="flex items-center gap-2 rounded-lg bg-sunken py-1.5 ps-2 pe-1">
            <Eye size={14} aria-hidden className="shrink-0 text-ink-2" />
            <span className="min-w-0 flex-1 t-micro text-ink-2 text-pretty">{lit}</span>
            <Button variant="ghost" size="sm" onClick={() => onOnly(null)}>
              Show all
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

/** The key card's place while the Atlas loads. */
export function KeyCardSkeleton() {
  return (
    <div className={CARD}>
      <Skel h={26} />
      <Skel w={140} h={22} />
      <Skel w={120} h={12} />
      <Skel h={6} />
      {[0, 1, 2, 3, 4].map((k) => (
        <div key={k} className="flex h-7 items-center gap-2">
          <Skel w={12} h={13} />
          <Skel w={110} h={10} />
          <span className="flex-1" />
          <Skel w={30} h={10} />
        </div>
      ))}
    </div>
  );
}

function Pillars() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden className="shrink-0 text-ink-3">
      <rect x="0.5" y="8" width="3.4" height="5.5" rx="0.8" fill="currentColor" />
      <rect x="5.3" y="4.5" width="3.4" height="9" rx="0.8" fill="currentColor" />
      <rect x="10.1" y="0.5" width="3.4" height="13" rx="0.8" fill="currentColor" />
    </svg>
  );
}

/** The strip over the map's bottom left that says what a pillar's height and colour mean and what a click does. */
export function MapKey({
  colour,
  marks,
  hint,
}: {
  colour: string;
  marks: readonly string[];
  hint: string;
}) {
  const item = (mark: ReactNode, words: string) => (
    <span className="flex h-6 items-center gap-1.5 px-1">
      {mark}
      <span className="t-small whitespace-nowrap text-ink-2">{words}</span>
    </span>
  );
  return (
    <div
      data-atlas-cover
      aria-label="How to read the map"
      className="flex h-9 max-w-full items-center gap-1 overflow-hidden rounded-lg border border-rule bg-canvas/95 ps-1.5 pe-3 shadow-xs backdrop-blur-sm"
    >
      {item(<Pillars />, "Height: commits to the file")}
      {item(
        <span className="flex -space-x-1">
          {marks.map((c) => (
            <HexMark key={c} colour={c} />
          ))}
        </span>,
        `Colour: ${colour}`,
      )}
      {item(<HexMark colour="var(--color-text-disabled)" faded />, "Under water: deleted")}
      <span aria-hidden className="mx-1 h-4 w-px bg-rule" />
      <span className="flex items-center gap-1.5 text-ink-3 max-lg:hidden">
        <MousePointerClick size={14} aria-hidden />
        <span className="t-small whitespace-nowrap">{hint}</span>
      </span>
    </div>
  );
}
