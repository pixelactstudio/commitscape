export type Box = readonly [left: number, top: number, right: number, bottom: number];

export type Wanted = {
  key: number;
  width: number;
  height: number;
  weight: number;
  spots: readonly (readonly [x: number, y: number])[];
};

const meets = (a: Box, b: Box, gap: number) =>
  a[0] < b[2] + gap && a[2] > b[0] - gap && a[1] < b[3] + gap && a[3] > b[1] - gap;

/** Gives names their places: the weightiest first, each at the first of its spots (the middle of its upper edge) that is on the stage and touches no other name. A name without a free spot is left out. */
export function placed(
  wanted: readonly Wanted[],
  stage: { width: number; height: number },
  taken: readonly Box[],
  gap = 5,
): Map<number, [number, number]> {
  const boxes: Box[] = [...taken];
  const out = new Map<number, [number, number]>();
  for (const w of [...wanted].sort((a, b) => b.weight - a.weight || a.key - b.key)) {
    for (const [x, y] of w.spots) {
      const left = Math.round(x - w.width / 2);
      const top = Math.round(y);
      const box: Box = [left, top, left + w.width, top + w.height];
      if (left < 6 || top < 6 || box[2] > stage.width - 6 || box[3] > stage.height - 6) continue;
      if (boxes.some((b) => meets(box, b, gap))) continue;
      boxes.push(box);
      out.set(w.key, [left, top]);
      break;
    }
  }
  return out;
}

/** The outer points of a set of points on the ground, in order around it. */
export function outline(points: readonly (readonly [number, number])[]): [number, number][] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p.map(([x, y]) => [x, y]);
  const half = (list: readonly (readonly [number, number])[]) => {
    const h: [number, number][] = [];
    for (const [x, y] of list) {
      for (;;) {
        const a = h[h.length - 2];
        const b = h[h.length - 1];
        if (!a || !b || (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) > 0) break;
        h.pop();
      }
      h.push([x, y]);
    }
    h.pop();
    return h;
  };
  return [...half(p), ...half([...p].reverse())];
}
