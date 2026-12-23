import { BufferAttribute, BufferGeometry } from "three";

export const BEVEL = 0.085;

const TOP = 0;
const RIM = 1;
const WALL = 2;

/** One column as six wedges, so every wedge knows the side it belongs to. `corner` is where a vertex sits around the hexagon and how far out, `part` whether it is on the flat top, the bevelled rim or the wall, and which end of it. */
export function prism(bevelled: boolean): BufferGeometry {
  const position: number[] = [];
  const corner: number[] = [];
  const side: number[] = [];
  const inner = bevelled ? 1 - BEVEL : 1;
  const add = (k: number, turn: number, out: number, part: number, end: number) => {
    const a = Math.PI / 6 + ((k - 1 + turn) * Math.PI) / 3;
    position.push(Math.cos(a) * out, 0, Math.sin(a) * out);
    corner.push(turn, out, part, end);
    side.push(k);
  };
  for (let k = 0; k < 6; k++) {
    add(k, 0.5, 0, TOP, 0);
    add(k, 1, inner, TOP, 1);
    add(k, 0, inner, TOP, 1);
    const band = (part: number, outTop: number, outLow: number) => {
      add(k, 0, outTop, part, 0);
      add(k, 1, outTop, part, 0);
      add(k, 1, outLow, part, 1);
      add(k, 0, outTop, part, 0);
      add(k, 1, outLow, part, 1);
      add(k, 0, outLow, part, 1);
    };
    if (bevelled) band(RIM, inner, 1);
    band(WALL, 1, 1);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute("aCorner", new BufferAttribute(new Float32Array(corner), 4));
  g.setAttribute("aSide", new BufferAttribute(new Float32Array(side), 1));
  return g;
}
