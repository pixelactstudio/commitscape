export type PatchLine = {
  kind: "context" | "added" | "removed";
  old: number | null;
  new: number | null;
  text: string;
};

export type PatchRow =
  | ({ type: "line" } & PatchLine)
  | { type: "gap"; key: string; lines: number };

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** A unified patch as the lines to draw, with what lies unchanged between its hunks counted. */
export function patchRows(patch: string): PatchRow[] {
  const out: PatchRow[] = [];
  let old = 0;
  let next = 0;
  let inside = false;
  for (const text of patch.replace(/\n$/, "").split("\n")) {
    const hunk = HUNK.exec(text);
    if (hunk) {
      const from = Number(hunk[1]);
      const gap = from - old;
      if (inside && gap > 0) out.push({ type: "gap", key: `gap-${from}`, lines: gap });
      old = from;
      next = Number(hunk[3]);
      inside = true;
      continue;
    }
    if (!inside) continue;
    const sign = text[0];
    if (sign === "\\") continue;
    if (sign === "+")
      out.push({ type: "line", kind: "added", old: null, new: next++, text: text.slice(1) });
    else if (sign === "-")
      out.push({ type: "line", kind: "removed", old: old++, new: null, text: text.slice(1) });
    else
      out.push({ type: "line", kind: "context", old: old++, new: next++, text: text.slice(1) });
  }
  return out;
}

export type Shown = { rows: PatchRow[]; added: number; removed: number; rest: number };

/** The first `most` lines of a patch, and how many added and removed lines are folded after them. */
export function firstLines(rows: readonly PatchRow[], most: number): Shown {
  if (rows.length <= most + 8) return { rows: [...rows], added: 0, removed: 0, rest: 0 };
  const hidden = rows.slice(most);
  const lines = hidden.filter((r) => r.type === "line");
  return {
    rows: rows.slice(0, most),
    added: lines.filter((r) => r.kind === "added").length,
    removed: lines.filter((r) => r.kind === "removed").length,
    rest: hidden.length,
  };
}
