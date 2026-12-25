import "@tanstack/react-start/server-only";
import { visitorAddress } from "@commitscape/data/posthog";

export class SiteError extends Error {
  readonly status: number;
  readonly detail: Record<string, unknown>;
  constructor(status: number, message: string, detail: Record<string, unknown> = {}) {
    super(message);
    this.name = "SiteError";
    this.status = status;
    this.detail = detail;
  }
}

/** GitHub's own refusal of a person's token: an answer for as long as GitHub's word holds, where a failure to ask it is none. */
export class Refused extends SiteError {
  constructor(message: string) {
    super(502, message);
  }
}

export function json(value: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });
}

const REASONS: Record<number, string> = {
  400: "bad_question",
  401: "sign_in",
  403: "not_allowed",
  404: "not_found",
  409: "conflict",
  429: "too_many",
  503: "unavailable",
};

export function says(status: number, words: string): Response {
  return json({ error: words, reason: REASONS[status] ?? "failed" }, status);
}

/** The reason a screen or script can act on for a SiteError: the one it names, else one for its status. */
export function reasonOf(e: SiteError): string {
  const named = e.detail.reason;
  return typeof named === "string" ? named : (REASONS[e.status] ?? "failed");
}

export async function answer(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof SiteError)
      return json({ error: e.message, ...e.detail, reason: reasonOf(e) }, e.status);
    throw e;
  }
}

/** The visitor's address from the proxy's header; an IPv6 address counts as its /64. */
export function clientAddress(request: Request, header: string): string {
  const raw = visitorAddress(request.headers, header) ?? "local";
  if (!raw.includes(":")) return raw;
  const [head = "", tail = ""] = raw.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = raw.includes("::") && tail ? tail.split(":") : [];
  const groups = raw.includes("::")
    ? [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right]
    : left;
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

/** Whether a request comes from the Site's own pages: its Origin is the public address the Site is served at, or the address the request itself was sent to. */
export function sameOrigin(request: Request, site: string): boolean {
  const origin = request.headers.get("origin");
  if (origin === null) return true;
  if (origin === new URL(site).origin) return true;
  try {
    const from = new URL(origin);
    const to = new URL(request.url);
    return from.host === (request.headers.get("host") ?? to.host) && from.protocol === to.protocol;
  } catch {
    return false;
  }
}
