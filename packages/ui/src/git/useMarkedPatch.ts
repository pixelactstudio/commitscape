import { useEffect, useMemo, useState } from "react";
import { languageOf } from "@commitscape/data";
import type { PatchRow } from "../commits/patch";
import { highlight, type Marked } from "./highlight";

/** A patch's lines as one text, and for each of its rows the number of the line of that text it is, -1 for a row that is no line. */
export function textOfPatch(rows: readonly PatchRow[]): { text: string; at: number[] } {
  const text: string[] = [];
  const at: number[] = [];
  for (const r of rows) {
    at.push(r.type === "line" ? text.length : -1);
    if (r.type === "line") text.push(r.text);
  }
  return { text: text.join("\n"), at };
}

/** The syntax of a patch's lines, worked out off the page's thread: for a row, its words as [text, slot] pieces, undefined for a gap, an unknown language or until the colours are in. */
export function useMarkedPatch(
  rows: readonly PatchRow[],
  path: string,
): (row: number) => [string, number][] | undefined {
  const lang = languageOf(path);
  const { text, at } = useMemo(() => textOfPatch(rows), [rows]);
  const [marked, setMarked] = useState<{ text: string; lang: string; value: Marked | null } | null>(
    null,
  );
  useEffect(() => {
    if (text === "") return;
    let current = true;
    void highlight(text, lang).then((value) => {
      if (current) setMarked({ text, lang, value });
    });
    return () => {
      current = false;
    };
  }, [text, lang]);
  const value = marked?.text === text && marked.lang === lang ? marked.value : null;
  return (row) => value?.lines[at[row] ?? -1];
}
