/** Commits in each period of the Window, everybody's with yours at the foot of each bar. */
export function Bars({
  counts,
  yours,
  label,
  width = 292,
  height = 44,
}: {
  counts: readonly number[];
  yours: readonly number[] | null;
  label: string;
  width?: number;
  height?: number;
}) {
  const most = Math.max(1, ...counts);
  const n = Math.max(1, counts.length);
  const step = width / n;
  const bar = Math.max(1, step - Math.min(2, step * 0.3));
  return (
    <svg
      role="img"
      aria-label={label}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="block max-w-full"
    >
      <path d={`M0 ${height - 0.5}H${width}`} className="stroke-line-default" />
      {counts.map((c, i) => {
        if (c <= 0) return null;
        const mine = Math.min(c, yours?.[i] ?? 0);
        const h = Math.max(2, (c / most) * (height - 2));
        const hm = mine > 0 ? Math.max(2, (mine / most) * (height - 2)) : 0;
        const x = i * step + (step - bar) / 2;
        return (
          <g key={i}>
            {h - hm > 0 && (
              <rect
                x={x}
                y={height - h}
                width={bar}
                height={h - hm}
                className="fill-data-amount-4"
              />
            )}
            {hm > 0 && (
              <rect x={x} y={height - hm} width={bar} height={hm} className="fill-data-you" />
            )}
          </g>
        );
      })}
    </svg>
  );
}
