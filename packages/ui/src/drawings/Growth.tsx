import { useId, useMemo } from "react";
import { useWidth } from "./hooks";
import { paint } from "./math";
import { layoutSign } from "./signsLayout";
import { Label, Ramp } from "./surface";

/** A count that only grows, as land rising from its first day to now. */
export function Growth({
  values,
  from,
  label,
  height = 80,
}: {
  values: readonly number[];
  from: string;
  label: string;
  height?: number;
}) {
  const uid = useId();
  const [box, width] = useWidth(320);
  const layout = useMemo(() => layoutSign(values, { width, height }), [values, width, height]);
  return (
    <div ref={box} className="w-full">
      <svg width={width} height={height + 16} role="img" aria-label={label} overflow="visible">
        <defs>
          <Ramp id={`${uid}a`} ramp="amount" from={height} to={6} />
          <Ramp id={`${uid}e`} ramp="crest" from={height} to={6} />
        </defs>
        <path d={layout.area} fill={`url(#${uid}a)`} />
        <path d={layout.line} fill="none" stroke={`url(#${uid}e)`} strokeWidth={1.5} />
        <path d={`M0 ${height + 0.5}H${width}`} stroke={paint("line-strong")} />
        <Label x={0} y={height + 4} tone="text-tertiary">
          {from}
        </Label>
        <Label x={width} y={height + 4} anchor="end" tone="text-tertiary">
          Now
        </Label>
      </svg>
    </div>
  );
}
