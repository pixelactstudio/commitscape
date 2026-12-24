import { HEX_DX, HEX_DZ, type Land } from "../drawings/land";
import type { Laid, Scene } from "./engine";
import { partOf } from "./tall";

/** The same land for the flat drawing: every column in its place, its one file the number of the column. */
export function flatLand({ level, scale }: Laid, scene: Scene): Land {
  const land: Land = {
    per: 1,
    scale: scale.top,
    columns: [],
    islands: level.islands.map((q) => ({
      name: q.name,
      x: q.middle[0],
      z: q.middle[1],
      radius: Math.max(1, ...q.hull.map((p) => Math.hypot(p[0] - q.middle[0], p[1] - q.middle[1]))),
      files: q.files,
      columns: [],
    })),
    regions: level.islands.map((q, island) => ({
      island,
      name: "",
      x: q.middle[0],
      z: q.middle[1],
      columns: [],
    })),
    bounds: level.bounds,
  };
  const order = Array.from({ length: level.count }, (_, r) => r)
    .filter((r) => scene.there[r])
    .sort((a, b) => level.z[a]! - level.z[b]! || level.x[a]! - level.x[b]!);
  for (const r of order) {
    const x = level.x[r] as number;
    const z = level.z[r] as number;
    const row = Math.round(z / HEX_DZ);
    const island = level.island[r] as number;
    land.islands[island]?.columns.push(land.columns.length);
    land.regions[island]?.columns.push(land.columns.length);
    land.columns.push({
      row,
      col: Math.round(x / HEX_DX - (row & 1) / 2),
      x,
      z,
      tall: 1 / 8 + (partOf(scene.lines[r] as number, scale) * 7) / 8,
      cut: false,
      lines: scene.lines[r] as number,
      deleted: false,
      island,
      region: island,
      files: [r],
    });
  }
  return land;
}
