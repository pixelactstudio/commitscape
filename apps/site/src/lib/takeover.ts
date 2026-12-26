import { loadRoute, modulesOf, toRoute, type Route } from "@commitscape/ui";
import type { AnyRouter } from "@tanstack/react-router";
import { SCREEN_FILES } from "./screen-files";
import { parseSearch } from "./search-params";

const REPORT = /^\/(?:gh\/[^/]+\/[^/]+|s\/[^/]+)\/?$/;
const PERSON = /^\/u\/[^/]+\/(?!(?:work|copy)\/)[^/]+\/[^/]+\/?$/;

/** The screen an address's page draws a Report with, or null where it draws none. */
export function screenAt(pathname: string, search: string): Route | null {
  if (REPORT.test(pathname)) return toRoute(parseSearch(search));
  if (PERSON.test(pathname)) return { ...toRoute(parseSearch(search)), screen: "people", id: 0 };
  return null;
}

/** The files a page names in its head, so the browser fetches the code of its screen beside its own rather than after it. */
export function screenFiles(pathname: string, search: string, files = SCREEN_FILES): string[] {
  const route = screenAt(pathname, search);
  return route ? [...new Set(modulesOf(route).flatMap((module) => files[module] ?? []))] : [];
}

type Streamed = { $RB?: unknown[]; $RV?: (waiting: unknown[]) => void };

/** Puts in place, at once, the parts of the page the server sent late and React's script still holds back. */
export function placeLateParts({ $RB, $RV }: Streamed): void {
  if ($RB?.length) $RV?.($RB);
}

/** Gets the page ready to be taken over: where the server drew a Report its screen's code has come, and no part sent late is still waiting. What React has not taken over yet it draws anew as soon as something above it changes, losing what was typed into it or showing a part of it twice. */
export function beforeTakeover(router: AnyRouter, { pathname, search }: Location): void {
  const screen = screenAt(pathname, search);
  const fetchDrawn = () =>
    screen && document.querySelector("[data-report]")
      ? loadRoute(screen).catch(() => undefined)
      : undefined;
  const coming = fetchDrawn();
  const { hydrate } = router.options;
  router.options.hydrate = async (sent) => {
    await Promise.all([hydrate?.(sent), coming]);
    await fetchDrawn();
    placeLateParts(window as Streamed);
  };
}
