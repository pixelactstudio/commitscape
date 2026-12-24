export const SIGN_IN = "/sign-in";

export const HOME = "/dashboard";

const COPY_PAGE =
  /^\/(?:gh\/[^/]+\/[^/]+|u\/[^/]+|vs\/[^/]+\/[^/]+|org\/[^/]+|compare)\/copy\/[A-Za-z0-9_-]{22}\/?$/;

const LINK_PAGES = [/^\/s\/[^/]+\/?$/, /^\/u\/[^/]+\/work\/[^/]+\/?$/, COPY_PAGE];

const OPEN_PAGES = [/^\/sign-in\/?$/, /^\/privacy\/?$/, ...LINK_PAGES];

/** Whether a page is one a link opens for whoever has it: a Copy, a Shared Report or a shared Proof of Work. No search engine lists it, nothing keeps it, and no visit to it is recorded. */
export function isLinkPage(path: string): boolean {
  return LINK_PAGES.some((p) => p.test(path));
}

/** Whether a page opens without signing in: signing in itself, what we keep, and the pages a link opens. */
export function isOpenPage(path: string): boolean {
  return OPEN_PAGES.some((p) => p.test(path));
}

const ROUTED = [
  /^\/(?:api|ingest|mcp|_serverfn)(?:\/|$)/,
  /^\/(?:compare|dashboard|me|monday|privacy|repositories|sign-in|vs|welcome|you)?\/?$/,
  /^\/(?:gh\/[^/]+\/[^/]+|org\/[^/]+|vs\/[^/]+\/[^/]+|compare)(?:\/copy\/[^/]+)?\/?$/,
  /^\/s\/[^/]+\/?$/,
  /^\/u\/[^/]+(?:\/(?:cards|work(?:\/[^/]+)?|copy\/[^/]+|[^/]+\/[^/]+))?\/?$/,
];

/** Whether something of the Site may answer this address, written any way the router reads it; one nothing has answers 404 to anyone, signed in or not. */
export function isRouted(path: string): boolean {
  let at: string;
  try {
    at = decodeURI(path);
  } catch {
    return true;
  }
  const plain = at.toLowerCase().replace(/\/{2,}/g, "/");
  return ROUTED.some((p) => p.test(plain));
}

const ELSEWHERE = "https://site.invalid";

function pathIn(next: string): string | null {
  for (const c of next) if (c < " " || c === "\u007f" || c === "\\") return null;
  try {
    const url = new URL(next, ELSEWHERE);
    return url.origin === ELSEWHERE && !url.pathname.startsWith("//") ? url.pathname : null;
  } catch {
    return null;
  }
}

/** Where to send someone once they have signed in: a page of this Site they asked for, else the dashboard; never another site, never the sign-in page again. */
export function returnTo(next: unknown): string {
  if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//")) return HOME;
  const path = pathIn(next);
  if (
    path === null ||
    path === "/" ||
    path === SIGN_IN ||
    path.startsWith(`${SIGN_IN}/`) ||
    path.startsWith("/api/")
  )
    return HOME;
  return next;
}

/** The sign-in page's address that comes back to `next` afterwards. */
export function signInFor(next: string): string {
  const back = returnTo(next);
  return back === HOME ? SIGN_IN : `${SIGN_IN}?${new URLSearchParams({ next: back })}`;
}
