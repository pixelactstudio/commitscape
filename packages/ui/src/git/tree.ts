const score = (text: string, q: string): number | null => {
  let at = 0;
  let total = 0;
  let run = 0;
  for (const ch of q) {
    const j = text.indexOf(ch, at);
    if (j === -1) return null;
    run = j === at ? run + 1 : 0;
    total += 1 + run * 2 + (j === 0 || "/._-".includes(text[j - 1] ?? "") ? 4 : 0);
    at = j + 1;
  }
  return total;
};

/** Paths that contain the letters typed in order, best first: a match in the file's own name, a run of letters, the start of a word and a short name score higher. */
export function find(paths: readonly string[], query: string, limit: number): number[] {
  const q = query.trim().toLowerCase();
  if (q === "") return [];
  const scored: [number, number][] = [];
  for (let i = 0; i < paths.length; i++) {
    const p = (paths[i] as string).toLowerCase();
    const name = p.slice(p.lastIndexOf("/") + 1);
    const inName = score(name, q);
    const inPath = inName === null ? score(p, q) : null;
    if (inName === null && inPath === null) continue;
    const bonus = inName === null ? 0 : 20 + inName * 3 + (name.startsWith(q) ? 10 : 0);
    scored.push([
      i,
      (inName === null ? (inPath as number) : 0) + bonus - name.length * 0.3 - p.length * 0.05,
    ]);
  }
  scored.sort((a, b) => b[1] - a[1]);
  return scored.slice(0, limit).map(([i]) => i);
}
