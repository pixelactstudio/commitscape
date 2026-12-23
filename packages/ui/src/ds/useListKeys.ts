import type { RefObject } from "react";
import { useShortcuts } from "../keys";

/** J and K move to the next and the previous row of the list inside `ref`. */
export function useListKeys(ref: RefObject<HTMLElement | null>) {
  const step = (by: number) => {
    const rows = [...(ref.current?.querySelectorAll<HTMLElement>("[data-stretch]") ?? [])];
    if (rows.length === 0) return;
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const next = at < 0 ? (by > 0 ? 0 : rows.length - 1) : at + by;
    rows[Math.max(0, Math.min(rows.length - 1, next))]?.focus();
  };
  useShortcuts({ j: () => step(1), k: () => step(-1) });
}
