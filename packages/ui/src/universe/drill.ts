export type Tree = {
  count: number;
  folders: { parent: Int32Array; from: Int32Array; to: Int32Array };
  fileFolder: Int32Array;
};

const sizeOf = (t: Tree, d: number): number =>
  d <= 0 ? t.count : (t.folders.to[d] as number) - (t.folders.from[d] as number);

function chainOf(t: Tree, d: number): number[] {
  const out: number[] = [];
  for (let at = d; at > 0; at = t.folders.parent[at] as number) out.push(at);
  return out.reverse();
}

/** What a click on a file opens while `focus` is open: the folder one level down on its way to the file, skipping folders that hold everything their parent does, or -1 for the file itself. */
export function levelOf(t: Tree, rank: number, focus: number | null): number {
  const chain = chainOf(t, t.fileFolder[rank] as number);
  const up = new Set(focus === null ? [] : chainOf(t, focus));
  let i = 0;
  while (i < chain.length && up.has(chain[i] as number)) i++;
  let above = sizeOf(t, i === 0 ? 0 : (chain[i - 1] as number));
  for (; i < chain.length; i++) {
    const d = chain[i] as number;
    const n = sizeOf(t, d);
    if (n < 2) return -1;
    if (n < above) return d;
    above = n;
  }
  return -1;
}

/** The folders a breadcrumb lists down to `focus`, from the top: those a click can open. */
export function trailOf(t: Tree, focus: number | null): number[] {
  if (focus === null) return [];
  const out: number[] = [];
  let above = t.count;
  for (const d of chainOf(t, focus)) {
    const n = sizeOf(t, d);
    if (n < above) out.push(d);
    above = n;
  }
  if (out[out.length - 1] !== focus) out.push(focus);
  return out;
}

/** The folders one level down inside `focus`, each once, biggest first. */
export function levelsIn(t: Tree, focus: number | null): number[] {
  const from = focus === null ? 0 : (t.folders.from[focus] as number);
  const to = focus === null ? t.count : (t.folders.to[focus] as number);
  const seen = new Set<number>();
  let last = -2;
  for (let r = Math.max(0, from); r < to; r++) {
    const d = t.fileFolder[r] as number;
    if (d === last) continue;
    last = d;
    const l = levelOf(t, r, focus);
    if (l >= 0) seen.add(l);
  }
  return [...seen].sort((a, b) => sizeOf(t, b) - sizeOf(t, a));
}
