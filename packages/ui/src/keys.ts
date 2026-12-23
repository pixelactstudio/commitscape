import { useEffect, useLayoutEffect, useRef } from "react";

export type Shortcuts = Record<string, (e: KeyboardEvent) => void>;

export function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  if (el.closest("[data-owns-keys]")) return true;
  if (el.isContentEditable) return true;
  if (el.tagName === "TEXTAREA" || el.tagName === "SELECT") return true;
  if (el.tagName !== "INPUT") return false;
  const type = (el as HTMLInputElement).type;
  return !["checkbox", "radio", "button", "submit", "reset", "range", "color"].includes(type);
}

function inDialog(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest('[role="dialog"], [aria-modal="true"]');
}

/** Runs a page's keyboard shortcuts before anything else on the page hears the key, outside dialogs and text boxes. */
export function useShortcuts(shortcuts: Shortcuts) {
  const current = useRef(shortcuts);
  useLayoutEffect(() => {
    current.current = shortcuts;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || inDialog(e.target)) return;
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
        const run = current.current["mod+k"];
        if (run) {
          e.preventDefault();
          e.stopPropagation();
          run(e);
        }
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      const run = current.current[e.key];
      if (run) {
        e.preventDefault();
        e.stopPropagation();
        run(e);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
}

export const SHORTCUT_WORDS: [string, string][] = [
  ["1–9", "Choose a screen"],
  ["mod+k", "Jump to a screen, a person, a folder or a file"],
  ["/", "Search: the commits on Commits, otherwise people, folders and files"],
  ["w", "The next Window: 30 days, 90 days, a year, all time"],
  ["shift+w", "The Window before"],
  ["?", "Show or hide this help, every number's explanation, and the keys"],
  ["escape", "Close what is open"],
];

function focusRow(by: 1 | -1) {
  const rows = [
    ...document.querySelectorAll<HTMLElement>("[data-list] [data-stretch]"),
  ].filter((row) => row.offsetParent !== null);
  const at = rows.indexOf(document.activeElement as HTMLElement);
  const next = at < 0 ? (by > 0 ? 0 : rows.length - 1) : at + by;
  rows[Math.max(0, Math.min(rows.length - 1, next))]?.focus();
}

/** J and K move down and up the rows of the lists on the page. */
export function useListKeys() {
  useShortcuts({ j: () => focusRow(1), k: () => focusRow(-1) });
}
