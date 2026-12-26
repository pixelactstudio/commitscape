import { useLayoutEffect, type ReactNode } from "react";
import { THEME_NAME, type Mode } from "./mode";

/** The Site's look for everything inside it, in the colour mode chosen. The theme's CSS is in the stylesheet already, so Astryx's own `Theme`, which works it out in the browser, is not needed. */
export function SiteTheme({ mode, children }: { mode: Mode; children: ReactNode }) {
  const forced = mode === "system" ? undefined : mode;
  useLayoutEffect(() => {
    const root = document.documentElement;
    for (const name of ["data-theme", "data-astryx-scheme"])
      if (forced) root.setAttribute(name, forced);
      else root.removeAttribute(name);
  }, [forced]);
  return (
    <div
      className="site-theme"
      data-astryx-theme={THEME_NAME}
      data-astryx-theme-colors=""
      data-theme={forced}
    >
      {children}
    </div>
  );
}
