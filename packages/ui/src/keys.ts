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
