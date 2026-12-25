import type { AnyRouter } from "@tanstack/react-router";

const INTERNAL = /^\/(?!\/|api\/)/;

const REST = 50;

const valueOf = (text: string): string | number =>
  text !== "" && String(Number(text)) === text ? Number(text) : text;

/** Where an address of the Site leads, as the router asks for it; null for files, API routes and other sites. */
export function placeOf(href: string | null | undefined) {
  if (!href || !INTERNAL.test(href)) return null;
  const url = new URL(href, "http://site");
  return {
    to: url.pathname,
    search: Object.fromEntries([...url.searchParams].map(([k, v]) => [k, valueOf(v)])),
    hash: url.hash ? url.hash.slice(1) : undefined,
  };
}

function linkAt(target: EventTarget | null) {
  const link = target instanceof Element ? target.closest("a") : null;
  if (!(link instanceof HTMLAnchorElement) || link.hasAttribute("download")) return null;
  if (link.target && link.target !== "_self") return null;
  const place = placeOf(link.getAttribute("href"));
  return place && { link, place };
}

/** Moves between the Site's pages without loading a new one, whichever link is pressed, and reads the page a pointer rests on or the focus reaches ahead of the press. One listener does it for the whole document, so a link is a plain anchor however many a page has. */
export function followLinks(router: AnyRouter): () => void {
  let over: HTMLAnchorElement | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const leave = () => {
    clearTimeout(timer);
    over = null;
  };
  const ahead = (target: EventTarget | null, after: number) => {
    const found = linkAt(target);
    if (found?.link === over && after > 0) return;
    leave();
    if (!found) return;
    over = found.link;
    timer = setTimeout(() => {
      router.preloadRoute(found.place).catch(() => undefined);
    }, after);
  };
  const press = (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const found = linkAt(e.target);
    if (!found) return;
    e.preventDefault();
    leave();
    void router.navigate(found.place);
  };
  const point = (e: PointerEvent) => {
    if (e.pointerType !== "touch") ahead(e.target, REST);
  };
  const down = (e: PointerEvent) => ahead(e.target, 0);
  const touch = (e: TouchEvent) => ahead(e.target, 0);
  const focus = (e: FocusEvent) => ahead(e.target, REST);
  document.addEventListener("click", press);
  document.addEventListener("pointerover", point);
  document.addEventListener("pointerdown", down);
  document.addEventListener("touchstart", touch, { passive: true });
  document.addEventListener("focusin", focus);
  document.addEventListener("focusout", leave);
  return () => {
    leave();
    document.removeEventListener("click", press);
    document.removeEventListener("pointerover", point);
    document.removeEventListener("pointerdown", down);
    document.removeEventListener("touchstart", touch);
    document.removeEventListener("focusin", focus);
    document.removeEventListener("focusout", leave);
  };
}
