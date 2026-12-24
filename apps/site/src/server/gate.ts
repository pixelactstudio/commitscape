import "@tanstack/react-start/server-only";
import {
  HOME,
  isLinkPage,
  isOpenPage,
  isRouted,
  returnTo,
  SIGN_IN,
  signInFor,
} from "#/lib/access";

const OPEN_API = [
  /^\/api\/cards\//,
  /^\/api\/shares(\/|$)/,
  /^\/api\/work\/s\//,
  /^\/api\/auth(\/|$)/,
  /^\/api\/health$/,
  /^\/api\/github\/webhooks$/,
  /^\/api\/telemetry$/,
  /^\/api\/feeds\/[^/]+\/[^/]+$/,
];

const COPY_API = /^\/api\/copies\/[A-Za-z0-9_-]{22}\/\d\/(answer|commits|git|atlas)$/;

const OPEN_FILES = [
  /^\/assets\//,
  /^\/fonts\//,
  /^\/favicon\.svg$/,
  /^\/robots\.txt$/,
  /^\/mcp$/,
  /^\/ingest\//,
];

export const SIGN_IN_WORDS = "Sign in with GitHub to use commitscape.";

export type GateOptions = {
  fnBase: string;
  openFns: ReadonlySet<string>;
  landing?: string;
  signedIn: () => Promise<boolean>;
  tokenHolder?: () => Promise<boolean>;
};

export type Access =
  | { kind: "open" }
  | { kind: "redirect"; to: string }
  | { kind: "refuse"; as: "json" | "text" };

const OPEN: Access = { kind: "open" };

/** What a request may do: Cards, Shared Reports, reading Copies, signing in, health, webhooks, digest feeds (which check the personal API token in their address), the command's usage counts, files and the counting PostHog does through the Site are open; Report answers also open to a personal API token; an address nothing of the Site has is open to read, to say so; anything else needs a session, so a page sends someone signed out to sign in and back, and the API and server functions answer 401. */
export async function accessOf(url: URL, method: string, options: GateOptions): Promise<Access> {
  const path = url.pathname;
  const reading = method === "GET" || method === "HEAD";
  if (OPEN_FILES.some((p) => p.test(path))) return OPEN;
  if (path.startsWith("/api/reports/") && (await options.tokenHolder?.())) return OPEN;
  if (reading && COPY_API.test(path)) return OPEN;
  if (path.startsWith("/api/"))
    return OPEN_API.some((p) => p.test(path)) || (await options.signedIn())
      ? OPEN
      : { kind: "refuse", as: "json" };
  if (path.startsWith(options.fnBase))
    return options.openFns.has(path) || (await options.signedIn())
      ? OPEN
      : { kind: "refuse", as: "text" };
  if (path === "/" && reading)
    return {
      kind: "redirect",
      to: (await options.signedIn()) ? HOME : (options.landing ?? SIGN_IN),
    };
  if (path === SIGN_IN && reading && (await options.signedIn()))
    return { kind: "redirect", to: returnTo(url.searchParams.get("next")) };
  if (isOpenPage(path) || (reading && !isRouted(path)) || (await options.signedIn())) return OPEN;
  return reading
    ? { kind: "redirect", to: signInFor(`${path}${url.search}`) }
    : { kind: "refuse", as: "json" };
}

/** The answer for a request the gate stops, or null when it may go on. */
export async function gate(request: Request, options: GateOptions): Promise<Response | null> {
  const access = await accessOf(new URL(request.url), request.method, options);
  const headers = { "cache-control": "no-store", vary: "cookie" };
  if (access.kind === "open") return null;
  if (access.kind === "redirect")
    return new Response(null, { status: 302, headers: { ...headers, location: access.to } });
  if (access.as === "text")
    return new Response(SIGN_IN_WORDS, {
      status: 401,
      headers: { ...headers, "content-type": "text/plain; charset=utf-8" },
    });
  return new Response(JSON.stringify({ error: SIGN_IN_WORDS, reason: "sign_in" }), {
    status: 401,
    headers: { ...headers, "content-type": "application/json" },
  });
}

const KEPT_API = /^\/api\/(reports|work\/u)\//;

/** A response as it leaves the Site: an answer only somebody signed in may ask for is kept by their own browser at most, never by a cache on the way; a page a link opens is kept by nothing and listed by no search engine, so once its Copy is gone nobody is shown it, and no server function's answer is kept either. */
export function unkept(request: Request, response: Response, fnBase: string): Response {
  const { pathname } = new URL(request.url);
  const link = isLinkPage(pathname);
  const own = KEPT_API.test(pathname);
  if (!link && !own && !pathname.startsWith(fnBase)) return response;
  const headers = new Headers(response.headers);
  const kept = headers.get("cache-control") ?? "no-store";
  headers.set("cache-control", own ? kept.replace(/^public\b/, "private") : "private, no-store");
  if (link) headers.set("x-robots-tag", "noindex");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
