import { sum } from "./math";

export type StripPart = {
  id: string;
  name: string;
  lines: number;
  /** Commits a file, or null where nobody counted them. */
  density: number | null;
};

export type StripFolder = { id: string; name: string; lines: number; parts: StripPart[] };

export type StripSegment = {
  id: string;
  folder: string;
  name: string;
  lines: number;
  x: number;
  width: number;
  /** The step of the amount ramp, or null where nothing was counted. */
  step: number | null;
};

export type StripBlock = { id: string; name: string; lines: number; x: number; width: number };

export const STRIP_HEAD = 30;
export const STRIP_BODY = 76;
export const STRIP_HEIGHT = STRIP_HEAD + STRIP_BODY + 4;

const GAP = 4;
const PART_GAP = 1;
const NARROWEST = 6;

/** The sixth step is the top tenth of commits a file, the second the lowest fifth. */
export function densityStep(rank: number): number {
  return rank > 0.9 ? 6 : rank > 0.7 ? 5 : rank > 0.45 ? 4 : rank > 0.2 ? 3 : 2;
}

/** Folders that would be narrower than a finger can tell apart are drawn as one, "more". */
export function gather(folders: readonly StripFolder[], width: number): StripFolder[] {
  const sorted = [...folders].filter((f) => f.lines > 0).sort((a, b) => b.lines - a.lines);
  const total = sum(sorted.map((f) => f.lines));
  let keep = sorted.length;
  while (keep > 1 && ((width - GAP * keep) * sorted[keep - 1]!.lines) / total < NARROWEST) keep--;
  if (keep >= sorted.length - 1) return sorted;
  const rest = sorted.slice(keep);
  return [
    ...sorted.slice(0, keep),
    {
      id: "",
      name: `${rest.length} more`,
      lines: sum(rest.map((f) => f.lines)),
      parts: [],
    },
  ];
}

export function layoutFolderStrip(folders: readonly StripFolder[], width: number) {
  const shown = gather(folders, width);
  const total = sum(shown.map((f) => f.lines)) || 1;
  const room = width - GAP * Math.max(0, shown.length - 1);
  const known = shown.flatMap((f) =>
    f.parts.flatMap((p) => (p.density === null ? [] : [p.density])),
  );
  known.sort((a, b) => a - b);
  const rankOf = (v: number) => {
    let n = 0;
    while (n < known.length && known[n]! <= v) n++;
    return n / known.length;
  };
  const blocks: StripBlock[] = [];
  const segments: StripSegment[] = [];
  let x = 0;
  for (const folder of shown) {
    const w = (room * folder.lines) / total;
    blocks.push({ id: folder.id, name: folder.name, lines: folder.lines, x, width: w });
    const parts = [...folder.parts].filter((p) => p.lines > 0).sort((a, b) => b.lines - a.lines);
    const inner = sum(parts.map((p) => p.lines)) || 1;
    const usable = Math.max(0, w - PART_GAP * Math.max(0, parts.length - 1));
    let at = x;
    for (const part of parts) {
      const size = (usable * part.lines) / inner;
      segments.push({
        id: part.id,
        folder: folder.id,
        name: part.name,
        lines: part.lines,
        x: at,
        width: size,
        step: part.density === null ? null : densityStep(rankOf(part.density)),
      });
      at += size + PART_GAP;
    }
    x += w + GAP;
  }
  return { blocks, segments };
}
