import { markPath, sortRows, type ApartRow } from "./apartLayout";
import { written } from "./format";
import { clamp, f1, paint } from "./math";

const PAD = 12;
const FILLS = ["", "data-amount-4", "data-amount-6", "surface-sheet"];
const STROKES = ["", "surface-sheet", "surface-sheet", "data-amount-5"];

/** A mark of one repository, the same shape wherever it stands. */
export function ApartMark({ mark }: { mark: number }) {
  return (
    <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden className="shrink-0">
      {mark === 0 ? (
        <path d="M8 1V15" stroke={paint("text-primary")} strokeWidth={2} />
      ) : (
        <path
          d={markPath(mark, 8, 8)}
          fill={paint(FILLS[mark]!)}
          stroke={paint(STROKES[mark]!)}
          strokeWidth={mark === 3 ? 2.25 : 2}
        />
      )}
    </svg>
  );
}

/**
 * How far apart on a phone: a track a measure, the first repository the upright line on it, the one
 * chosen to stand beside it named at the right, the others keeping their marks.
 */
export function ApartTracks({
  rows,
  names,
  chosen,
}: {
  rows: ApartRow[];
  names: string[];
  /** The index in `names` of the repository named at the right. */
  chosen: number;
}) {
  const logs = rows.flatMap((r) =>
    r.values.slice(1).flatMap((v) => (v && r.values[0] ? [Math.log(v / r.values[0])] : [])),
  );
  const low = Math.max(-6.9, Math.min(0, ...logs));
  const high = Math.min(6.9, Math.max(0, ...logs));
  const word = (r: ApartRow, i: number) => {
    const v = r.values[i];
    return r.words?.[i] ?? (v === null || v === undefined ? "Not read" : written(v));
  };
  const { apart, alike } = sortRows(rows);
  return (
    <ul className="flex w-full flex-col divide-y divide-line-subtle">
      {[...apart, ...alike].map((row) => {
        const base = row.values[0] || 1;
        const at = (v: number) =>
          clamp((Math.log(Math.max(v, base / 1000) / base) - low) / (high - low || 1), 0, 1);
        const x = (share: number) => f1(PAD + share * 334);
        const zero = x((0 - low) / (high - low || 1));
        const value = row.values[chosen];
        return (
          <li key={row.id} className="flex flex-col gap-1.5 py-3">
            <div className="flex items-baseline gap-2">
              <span className="w-21 shrink-0 type-body-14 text-secondary">
                <span className="sr-only">{names[0]}: </span>
                {word(row, 0)}
              </span>
              <span className="min-w-0 flex-1 text-center type-body-14 text-primary">
                {row.name}
              </span>
              <span className="w-21 shrink-0 text-right type-body-14-medium text-primary">
                <span className="sr-only">{names[chosen]}: </span>
                {word(row, chosen)}
              </span>
            </div>
            <svg
              viewBox="0 0 358 24"
              preserveAspectRatio="none"
              className="h-6 w-full overflow-visible"
              aria-hidden
            >
              <path d="M0 12H358" stroke={paint("line-default")} />
              <path d={`M${zero} 1V23`} stroke={paint("text-primary")} strokeWidth={2} />
              {value === null || value === undefined ? null : (
                <path
                  d={`M${Math.min(zero, x(at(value)))} 12H${Math.max(zero, x(at(value)))}`}
                  stroke={paint("text-primary")}
                  strokeWidth={2}
                />
              )}
              {row.values
                .slice(1)
                .map((v, i) =>
                  v === null ? null : (
                    <path
                      key={names[i + 1]}
                      d={markPath(i + 1, x(at(v)), 12)}
                      fill={paint(FILLS[i + 1]!)}
                      stroke={paint(STROKES[i + 1]!)}
                      strokeWidth={i === 2 ? 2.25 : 2}
                    />
                  ),
                )}
            </svg>
            {names.length > 2 ? (
              <span className="sr-only">
                {names
                  .slice(1)
                  .flatMap((n, i) => (i + 1 === chosen ? [] : [`${n}: ${word(row, i + 1)}`]))
                  .join(", ")}
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
