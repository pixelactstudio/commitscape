import { useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";

/** Whether a media query holds, following it as it changes. False on the server. */
export function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (changed: () => void) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", changed);
      return () => m.removeEventListener("change", changed);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}

const watchTheme = (changed: () => void) => {
  const seen = new MutationObserver(changed);
  seen.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "class", "style"],
  });
  const dark = window.matchMedia("(prefers-color-scheme: dark)");
  dark.addEventListener("change", changed);
  return () => {
    seen.disconnect();
    dark.removeEventListener("change", changed);
  };
};

const themeNow = () => {
  const html = document.documentElement;
  return `${html.dataset.theme ?? ""}|${html.className}|${html.style.colorScheme}|${window.matchMedia("(prefers-color-scheme: dark)").matches}`;
};

/** Changes whenever the page's theme may have: the land then reads its colours again. */
export function useThemeStamp(): string {
  return useSyncExternalStore(watchTheme, themeNow, () => "");
}

const never = () => () => undefined;

let canDraw: boolean | null = null;
const webgl = (): boolean => {
  if (canDraw === null) {
    try {
      canDraw = !!document.createElement("canvas").getContext("webgl2");
    } catch {
      canDraw = false;
    }
  }
  return canDraw;
};

/** Whether this browser can draw the land in three dimensions; null on the server, which cannot tell. */
export function useWebgl(): boolean | null {
  return useSyncExternalStore<boolean | null>(never, webgl, () => null);
}

const learned = new Set<string>();

/** Whether a reader has done something before on this device, and how to remember that they have. True until the page knows better, so a hint never shows and goes. */
export function useOnce(name: string): [boolean, () => void] {
  const [knows, setKnows] = useState(true);
  useEffect(() => {
    try {
      setKnows(learned.has(name) || window.localStorage.getItem(name) === "1");
    } catch {
      setKnows(learned.has(name));
    }
  }, [name]);
  const learn = useCallback(() => {
    learned.add(name);
    setKnows(true);
    try {
      window.localStorage.setItem(name, "1");
    } catch {
      return;
    }
  }, [name]);
  return [knows, learn];
}

/** The size of an element as it resizes, through a ref that follows the element when it is replaced. */
export function useSize<T extends HTMLElement>(): [
  (el: T | null) => void,
  { width: number; height: number },
] {
  const [el, setEl] = useState<T | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    if (!el) return;
    const read = () => {
      const r = el.getBoundingClientRect();
      const next = { width: Math.round(r.width), height: Math.round(r.height) };
      setSize((was) => (was.width === next.width && was.height === next.height ? was : next));
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, [el]);
  return [setEl, size];
}
