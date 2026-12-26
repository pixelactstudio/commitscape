import { f1 } from "./math";

export type Dot = { x: number; y: number; r: number; look: string };

/** Dots in the order they are drawn, as few paths: dots of one look share a path when none of them covers another and nothing drawn between them does. A path has no length at each dot, so a round line as wide as the dot draws it. */
export function dotPaths(dots: readonly Dot[]): { look: string; d: string }[] {
  const layers: Map<string, string>[] = [];
  const at: number[] = [];
  dots.forEach((dot, i) => {
    let layer = 0;
    for (let j = 0; j < i; j++) {
      if (at[j]! < layer) continue;
      const under = dots[j]!;
      if ((dot.x - under.x) ** 2 + (dot.y - under.y) ** 2 < (dot.r + under.r) ** 2)
        layer = at[j]! + 1;
    }
    at.push(layer);
    const looks = (layers[layer] ??= new Map<string, string>());
    looks.set(dot.look, `${looks.get(dot.look) ?? ""}M${f1(dot.x)} ${f1(dot.y)}h0`);
  });
  return layers.flatMap((looks) => [...looks].map(([look, d]) => ({ look, d })));
}
