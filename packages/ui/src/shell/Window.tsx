import type { ReactNode } from "react";
import { Segmented } from "../sheet/controls";

export type WindowSpan = { value: string; label: string };

/** The Window: the spans as a segmented control, the whole history as a strip with the Window bracketed in purple, then the dates. Personal screens drop the strip. */
export function WindowControl({
  spans,
  value,
  onChange,
  history,
  from,
  range,
  disabled = false,
  reason,
}: {
  spans: readonly WindowSpan[];
  value: string | null;
  onChange: (value: string) => void;
  history?: readonly { value: number; inWindow: boolean }[];
  from?: string;
  range?: ReactNode;
  disabled?: boolean;
  reason?: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3" title={disabled ? reason : undefined}>
      <Segmented
        label="Window"
        size="md"
        value={value}
        options={spans}
        onChange={onChange}
        disabled={disabled}
      />
      {history && history.length > 0 && !disabled && <HistoryStrip bars={history} from={from} />}
      {disabled
        ? reason && <span className="t-micro text-ink-3">{reason}</span>
        : range && (
            <span className="t-micro text-ink-2 tabular-nums whitespace-nowrap">{range}</span>
          )}
    </div>
  );
}

/** The repository's whole history in 188 px, the Window bracketed. */
export function HistoryStrip({
  bars,
  from,
  width = 188,
  height = 22,
}: {
  bars: readonly { value: number; inWindow: boolean }[];
  from?: string;
  width?: number;
  height?: number;
}) {
  const max = Math.max(1, ...bars.map((b) => b.value));
  const bw = width / bars.length;
  const first = bars.findIndex((b) => b.inWindow);
  const last = bars.length - 1 - [...bars].reverse().findIndex((b) => b.inWindow);
  return (
    <span className="hidden items-center gap-2 xl:flex">
      {from && <span className="t-micro text-ink-3 tabular-nums">{from}</span>}
      <svg width={width} height={height} aria-hidden className="block">
        {bars.map((b, i) => {
          const h = Math.max(1.5, (b.value / max) * (height - 4));
          return (
            <rect
              key={i}
              x={i * bw}
              y={height - h}
              width={Math.max(0.6, bw - 0.6)}
              height={h}
              fill={b.inWindow ? "var(--data)" : "var(--data-past)"}
            />
          );
        })}
        {first >= 0 && (
          <rect
            x={first * bw - 2}
            y={0.5}
            width={(last - first + 1) * bw + 2}
            height={height - 1}
            rx={3}
            fill="var(--data)"
            fillOpacity={0.08}
            stroke="var(--data)"
          />
        )}
      </svg>
    </span>
  );
}
