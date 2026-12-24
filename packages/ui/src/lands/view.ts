import { fitted, FOV, panned, projector, REST, type Cam, type Insets } from "../terrain/camera";
import { BEACH_HEIGHT, type Plan } from "./plan";

/** The stage a small land is drawn on, in pixels, with what stays free around it. */
export type Stage = { width: number; height: number; insets: Insets };

const COLUMN_AT_MOST = 27;
const NAME_BELOW = 2.6;
const TALL = 0.45;
const PHONE = 640;

/** The stage of a land of some width and height. */
export const stageOf = (width: number, height: number): Stage => {
  const side = width < PHONE ? 10 : 28;
  return { width, height, insets: { top: 34, right: side, bottom: 14, left: side } };
};

/** From where the whole of a land is seen, seen from a side and a height, with no column larger than it is on Terrain. */
export function viewOf(plan: Plan, { width, height, insets }: Stage, az = 0, el = REST): Cam {
  const { bounds, count, x, z } = plan.place;
  const points = plan.islands.flatMap((i) => i.hull.flat());
  points.push((bounds.minX + bounds.maxX) / 2, bounds.maxZ + NAME_BELOW);
  const over = Array.from({ length: points.length / 2 }, () => 1);
  const tallest = plan.height.reduce((a, b) => Math.max(a, b), 0);
  for (let r = 0; r < count; r++) {
    if (plan.height[r]! < tallest * TALL) continue;
    points.push(x[r]!, z[r]!);
    over.push(plan.height[r]!);
  }
  const cam = fitted(points, over, width, height, insets, az, el);
  const least = height / (2 * Math.tan((FOV * Math.PI) / 360) * COLUMN_AT_MOST);
  if (cam.dist >= least) return cam;
  const dx = (insets.left - insets.right) / 2;
  const dy = (insets.top - insets.bottom) / 2;
  return panned({ ...panned(cam, -dx, -dy, height), dist: least }, dx, dy, height);
}

const CORNERS = Array.from({ length: 6 }, (_, k) => {
  const a = Math.PI / 6 + (k * Math.PI) / 3;
  return [Math.cos(a), Math.sin(a)] as const;
});
const SIDES = Array.from({ length: 6 }, (_, k) => {
  const a = ((k + 1) * Math.PI) / 3;
  return [Math.cos(a) * Math.sqrt(3), Math.sin(a) * Math.sqrt(3)] as const;
});

const HALF = Math.sqrt(3) / 2;

const keyOf = (x: number, z: number) => `${Math.round(x / HALF)} ${Math.round(z * 2)}`;

/** The coasts of a land as one path for an SVG, where its beaches lie on the stage before any column stands. */
export function coastPath(plan: Plan, stage: Stage): string {
  const { x, z, ground } = plan.place;
  const xs = [...x, ...ground.x];
  const zs = [...z, ...ground.z];
  const land = new Set(xs.map((v, i) => keyOf(v, zs[i]!)));
  const next = new Map<string, [number, number]>();
  xs.forEach((cx, i) => {
    const cz = zs[i]!;
    SIDES.forEach(([dx, dz], k) => {
      if (land.has(keyOf(cx + dx, cz + dz))) return;
      const [ax, az] = CORNERS[k]!;
      const [bx, bz] = CORNERS[(k + 1) % 6]!;
      next.set(keyOf(cx + ax, cz + az), [cx + bx, cz + bz]);
    });
  });
  const at = projector(viewOf(plan, stage), stage.width, stage.height);
  let path = "";
  for (const start of next.keys()) {
    let px = 0;
    let py = 0;
    let first = true;
    for (let key = start, to = next.get(key); to; to = next.get(key)) {
      next.delete(key);
      const spot = at(to[0], BEACH_HEIGHT, to[1]);
      const sx = Math.round(spot[0]);
      const sy = Math.round(spot[1]);
      path += first ? `M${sx} ${sy}` : `l${sx - px} ${sy - py}`;
      [px, py, first] = [sx, sy, false];
      key = keyOf(to[0], to[1]);
    }
    if (!first) path += "z";
  }
  return path;
}
