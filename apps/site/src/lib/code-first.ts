import { loadRoute, toRoute, type Route } from "@commitscape/ui";
import type { AnyRouter } from "@tanstack/react-router";
import { parseSearch } from "./search-params";

const REPORT = /^\/(?:gh\/[^/]+\/[^/]+|s\/[^/]+)\/?$/;
const PERSON = /^\/u\/[^/]+\/(?!(?:work|copy)\/)[^/]+\/[^/]+\/?$/;

/** The screen an address's page draws a Report with, or null where it draws none. */
export function screenAt(pathname: string, search: string): Route | null {
  if (REPORT.test(pathname)) return toRoute(parseSearch(search));
  if (PERSON.test(pathname)) return { ...toRoute(parseSearch(search)), screen: "people", id: 0 };
  return null;
}

/** Fetches the code of the screen the server drew before React takes the page over. What React has not taken over yet it draws anew as soon as something above it changes, losing what was typed into it. */
export function codeFirst(router: AnyRouter, { pathname, search }: Location): void {
  const screen = screenAt(pathname, search);
  if (!screen) return;
  const coming = loadRoute(screen).catch(() => undefined);
  const { hydrate } = router.options;
  router.options.hydrate = async (sent) => {
    await Promise.all([hydrate?.(sent), coming]);
  };
}
