import { count } from "./format";
import { peak } from "./math";

export type Post = {
  id: string;
  /** Its day, counted from the first day of the drawing. */
  day: number;
  repository: string;
  lines: number;
};

const NAMES_UNDER = 25;

export function layoutPosts(
  posts: readonly Post[],
  o: { width: number; height: number; from: number; days: number },
) {
  const span = Math.max(1, o.days - 1 - o.from);
  const x = (day: number) => 4 + ((o.width - 8) * (day - o.from)) / span;
  const most = peak(
    posts.map((p) => p.lines),
    1,
  );
  const perDay = new Map<number, number>();
  for (const p of posts) perDay.set(p.day, (perDay.get(p.day) ?? 0) + 1);
  const seen = new Map<number, number>();
  const placed = [...posts]
    .sort((a, b) => a.day - b.day)
    .map((p) => {
      const k = (seen.get(p.day) ?? 0) + 1;
      seen.set(p.day, k);
      return {
        ...p,
        x: x(p.day) + (k - (perDay.get(p.day)! + 1) / 2) * 4,
        height: 16 + Math.sqrt(p.lines / most) * (o.height - 54),
      };
    });

  const groups = new Map<string, typeof placed>();
  for (const p of placed) groups.set(p.repository, [...(groups.get(p.repository) ?? []), p]);
  const used: [number, number, number][] = [];
  const names = [...(posts.length < NAMES_UNDER ? groups : [])].flatMap(([repository, own]) => {
    const name = repository.split("/").at(-1)!;
    const tail = count(own.length, "commit");
    const width = (name.length + tail.length) * 6.3 + 6;
    const at = Math.round(Math.max(0, Math.min(o.width - width, own[0]!.x - 2)));
    let y =
      o.height -
      peak(placed.filter((q) => q.x > at - 4 && q.x < at + width + 4).map((q) => q.height)) -
      22;
    while (used.some(([a, b, v]) => a < at + width + 6 && b > at - 6 && Math.abs(v - y) < 17))
      y -= 18;
    if (y < 0) return [];
    used.push([at, at + width, y]);
    return [{ repository, name, tail, x: at, y: Math.round(y) }];
  });

  return {
    posts: placed,
    names,
    x,
    nearest(px: number): string | null {
      let best: string | null = null;
      let away = 14;
      for (const p of placed)
        if (Math.abs(p.x - px) < away) {
          away = Math.abs(p.x - px);
          best = p.id;
        }
      return best;
    },
  };
}
