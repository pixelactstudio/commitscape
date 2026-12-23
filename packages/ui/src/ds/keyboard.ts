import { useEffect } from "react";
import { typing } from "../keys";

export type KeyHelp = { keys: readonly string[]; words: string };

export const KEYS: readonly KeyHelp[] = [
  { keys: ["/"], words: "Search" },
  { keys: ["J", "K"], words: "The next row of a list, the one before" },
  { keys: ["Enter"], words: "Open what has the focus" },
  { keys: ["E"], words: "Home: this is done" },
  { keys: ["F"], words: "Filter the list you are in" },
  { keys: ["Esc"], words: "Close what is open" },
  { keys: ["?"], words: "These keys, over any page" },
];

export const REPORT_KEYS: readonly KeyHelp[] = [
  { keys: ["1–9"], words: "Another page of this Report" },
  { keys: ["W", "Shift W"], words: "The next Window, the one before" },
];

const KEYS_EVENT = "commitscape:keys";

/** Shows the list of keys, as `?` does. */
export function openKeys() {
  window.dispatchEvent(new CustomEvent(KEYS_EVENT));
}

const ROW = "[data-row], [data-stretch]";
const TARGET = "[data-stretch], a[href], button";

const shown = (el: Element) => (el as HTMLElement).getClientRects().length > 0;

function rows(root: ParentNode): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(ROW)].filter(
    (el) => shown(el) && !el.parentElement?.closest("[data-row]"),
  );
}

const rowAt = (el: Element | null): HTMLElement | null =>
  el?.closest<HTMLElement>("[data-row]") ??
  (el?.matches("[data-stretch]") ? (el as HTMLElement) : null);

function focusRow(row: HTMLElement | undefined) {
  if (!row) return;
  const target = row.matches(`${TARGET}, [tabindex]`)
    ? row
    : row.querySelector<HTMLElement>(TARGET);
  target?.focus();
  row.scrollIntoView({ block: "nearest" });
}

function move(root: HTMLElement, by: 1 | -1) {
  const list = rows(root);
  const here = rowAt(document.activeElement);
  const at = here ? list.indexOf(here) : -1;
  focusRow(list[at < 0 ? 0 : Math.min(list.length - 1, Math.max(0, at + by))]);
}

function done(root: HTMLElement): boolean {
  const here = rowAt(document.activeElement);
  const row = here?.matches("[data-row]") ? here : here?.parentElement;
  const press = row?.querySelector<HTMLElement>('[data-key="e"]');
  if (!here || !press) return false;
  const at = rows(root).indexOf(here);
  press.click();
  const follow = new MutationObserver(() => {
    if (here.isConnected && here.contains(document.activeElement)) return;
    follow.disconnect();
    const list = rows(root);
    focusRow(list[Math.min(at, list.length - 1)]);
  });
  follow.observe(root, { childList: true, subtree: true });
  setTimeout(() => follow.disconnect(), 4000);
  return true;
}

function filter(root: HTMLElement): boolean {
  let around: Element | null = document.activeElement;
  while (around && around !== root && !around.querySelector("[data-filter]"))
    around = around.parentElement;
  const scope = around && root.contains(around) ? around : root;
  const field = [...scope.querySelectorAll<HTMLElement>("[data-filter]")].find(shown);
  field?.focus();
  return !!field;
}

/** The keys that are the same on every page: J and K move between the rows of the lists, E presses a row's `data-key="e"`, F goes to the filter of the list, `/` and Ctrl K open Search and `?` the list of keys. A row is `data-row`, or any row that opens by its `Stretch` link. */
export function useFrameKeys({ onSearch, onKeys }: { onSearch?: () => void; onKeys: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('[role="dialog"], [role="menu"], [aria-modal="true"]')) return;
      const search = (e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k";
      if (!search && (e.metaKey || e.ctrlKey || e.altKey || typing(e.target))) return;
      const root = document.getElementById("main");
      let taken = false;
      if (search || e.key === "/") {
        onSearch?.();
        taken = !!onSearch;
      } else if (e.key === "?") {
        onKeys();
        taken = true;
      } else if (root && (e.key === "j" || e.key === "k")) {
        move(root, e.key === "j" ? 1 : -1);
        taken = true;
      } else if (root && e.key === "e") taken = done(root);
      else if (root && e.key === "f") taken = filter(root);
      if (taken) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(KEYS_EVENT, onKeys);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(KEYS_EVENT, onKeys);
    };
  }, [onSearch, onKeys]);
}
