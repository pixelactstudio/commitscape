const INTENT = "commitscape:intent";
const INTENT_FOR = 15 * 60_000;

export type Intent = { action: string; data: unknown; path: string; at: number };

export const here = () =>
  `${window.location.pathname}${window.location.search}${window.location.hash}`;

/** Remembers in this tab what somebody pressed before they went to GitHub, so it is done when they are back on the same page. */
export function keepIntent(action: string, data: unknown): void {
  const kept: Intent = { action, data, path: window.location.pathname, at: Date.now() };
  try {
    window.sessionStorage.setItem(INTENT, JSON.stringify(kept));
  } catch {
    return;
  }
}

/** Takes what was pressed before signing in, once: only this action, on the page it was pressed on, and within a quarter of an hour. */
export function takeIntent(action: string): { data: unknown } | null {
  let kept: Intent | null = null;
  try {
    kept = JSON.parse(window.sessionStorage.getItem(INTENT) ?? "null") as Intent | null;
    if (kept?.action !== action) return null;
    window.sessionStorage.removeItem(INTENT);
  } catch {
    return null;
  }
  return kept.path === window.location.pathname && Date.now() - kept.at < INTENT_FOR
    ? { data: kept.data }
    : null;
}
