import { useMemo, useSyncExternalStore } from "react";
import type { Paint } from "./Islands";
import { lookOf, type Look } from "./look";

const DARK = "(prefers-color-scheme: dark)";

function watchTheme(changed: () => void): () => void {
  const media = window.matchMedia(DARK);
  media.addEventListener("change", changed);
  const watch = new MutationObserver(changed);
  watch.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "class", "style"],
  });
  return () => {
    media.removeEventListener("change", changed);
    watch.disconnect();
  };
}

const themeKey = () =>
  `${document.documentElement.dataset.theme ?? ""}|${window.matchMedia(DARK).matches}`;

let pixel: CanvasRenderingContext2D | null = null;

function resolve(probe: HTMLElement, css: string): string {
  probe.style.color = "";
  probe.style.color = css;
  pixel ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!pixel) return getComputedStyle(probe).color;
  pixel.clearRect(0, 0, 1, 1);
  pixel.fillStyle = "#000";
  pixel.fillStyle = getComputedStyle(probe).color;
  pixel.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0] = pixel.getImageData(0, 0, 1, 1).data;
  return `rgb(${r} ${g} ${b})`;
}

/** The map's colours as a canvas can use them: the key's rows and the inks, resolved in the page's theme and resolved again when it changes. */
export function usePaint(rows: readonly string[]): Paint | null {
  const theme = useSyncExternalStore(watchTheme, themeKey, () => "");
  const wanted = rows.join("|");
  return useMemo(() => {
    if (!theme) return null;
    const probe = document.createElement("span");
    probe.style.cssText = "position:absolute;visibility:hidden;pointer-events:none";
    document.body.appendChild(probe);
    const paint: Paint = {
      rows: wanted.split("|").map((c) => resolve(probe, c)),
      ink: resolve(probe, "var(--color-text-primary)"),
      ink2: resolve(probe, "var(--color-text-secondary)"),
      ink4: resolve(probe, "var(--color-text-disabled)"),
      surface: resolve(probe, "var(--surface)"),
    };
    probe.remove();
    return paint;
  }, [theme, wanted]);
}

/** The 3D map's look for the page's theme, worked out again when the theme changes. */
export function useLook(): Look | null {
  const theme = useSyncExternalStore(watchTheme, themeKey, () => "");
  return useMemo(() => (theme ? lookOf(document.body) : null), [theme]);
}
