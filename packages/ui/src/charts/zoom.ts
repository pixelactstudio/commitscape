import { useState } from "react";

/** A time series' zoom: the range brushed across it, the items shown, and Reset. Brushing inside a zoomed range zooms further. */
export function useZoom<T>(items: readonly T[]) {
  const [range, setRange] = useState<[number, number] | null>(null);
  const valid = range && range[1] < items.length ? range : null;
  const offset = valid?.[0] ?? 0;
  return {
    range: valid,
    shown: valid ? items.slice(valid[0], valid[1] + 1) : items,
    zoom: (from: number, to: number) =>
      setRange([offset + Math.min(from, to), offset + Math.max(from, to)]),
    reset: () => setRange(null),
  };
}
