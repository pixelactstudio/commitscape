import { useState } from "react";

/** A time series' zoom: the range brushed across it, the items shown, and Reset. Brushing inside a zoomed range zooms further; `set` places the range on the whole series. */
export function useZoom<T>(items: readonly T[]) {
  const [range, setRange] = useState<[number, number] | null>(null);
  const valid = range && range[1] < items.length ? range : null;
  const offset = valid?.[0] ?? 0;
  const set = (from: number, to: number) => {
    const a = Math.max(0, Math.min(from, to));
    const b = Math.min(items.length - 1, Math.max(from, to));
    setRange(a === 0 && b === items.length - 1 ? null : [a, b]);
  };
  return {
    range: valid,
    offset,
    shown: valid ? items.slice(valid[0], valid[1] + 1) : items,
    zoom: (from: number, to: number) =>
      setRange([offset + Math.min(from, to), offset + Math.max(from, to)]),
    set,
    reset: () => setRange(null),
  };
}
