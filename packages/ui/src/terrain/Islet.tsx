import { useMemo } from "react";
import type { Ground } from "./engine";
import { NO_ROW } from "./paint";

const W = 56;
const H = 32;

/** One island seen from above, small: a dot a column in the colour the land gives it. */
export function Islet({
  ground,
  island,
  row,
  tones,
}: {
  ground: Ground;
  island: number;
  row: Uint8Array;
  tones: readonly { colour: string }[];
}) {
  const at = ground.islands[island];
  const dots = useMemo(() => {
    if (!at) return [];
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (let r = at.from; r < at.to; r++) {
      x0 = Math.min(x0, ground.x[r] as number);
      x1 = Math.max(x1, ground.x[r] as number);
      z0 = Math.min(z0, ground.z[r] as number);
      z1 = Math.max(z1, ground.z[r] as number);
    }
    const k = Math.min((W - 4) / Math.max(1, x1 - x0), (H - 4) / Math.max(1, (z1 - z0) * 0.6));
    const ox = (W - (x1 - x0) * k) / 2;
    const oy = (H - (z1 - z0) * 0.6 * k) / 2;
    const out: { x: number; y: number; r: number; rank: number }[] = [];
    for (let r = at.from; r < at.to; r++)
      out.push({
        x: ox + ((ground.x[r] as number) - x0) * k,
        y: oy + ((ground.z[r] as number) - z0) * 0.6 * k,
        r: Math.max(0.6, k * 0.8),
        rank: r,
      });
    return out;
  }, [ground, at]);
  return (
    <svg aria-hidden width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block">
      {dots.map((d) => {
        const k = row[d.rank] as number;
        const fill =
          k === NO_ROW ? "var(--data-shoal)" : `var(--${tones[k]?.colour ?? "data-ground"})`;
        return <circle key={d.rank} cx={d.x} cy={d.y} r={d.r} fill={fill} />;
      })}
    </svg>
  );
}
