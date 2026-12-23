export type Place = { host: string | null; routes: readonly string[]; screens?: readonly string[] };

type Scored = { route: string; literal: number; length: number; splat: boolean };

function scoreOf(route: string, parts: string[]): Scored | null {
  const pattern = route.split("/").filter(Boolean);
  let literal = 0;
  for (let i = 0; i < pattern.length; i++) {
    const want = pattern[i] ?? "";
    if (want === "$")
      return parts.length > i ? { route, literal, length: pattern.length, splat: true } : null;
    const got = parts[i];
    if (got === undefined) return null;
    if (want.startsWith("$")) continue;
    if (want !== got) return null;
    literal++;
  }
  return parts.length === pattern.length
    ? { route, literal, length: pattern.length, splat: false }
    : null;
}

/** The route pattern that serves a path, as TanStack Router names it (`/api/reports/$owner/$repo/answer`): the most literal match, a splat (`$`) only when nothing else matches. Null when no route does. */
export function routeOf(path: string, routes: readonly string[]): string | null {
  const parts = path.split("/").filter(Boolean);
  let best: Scored | null = null;
  for (const route of routes) {
    const s = scoreOf(route.replace(/\/$/, "") || "/", parts);
    if (!s) continue;
    if (
      !best ||
      Number(best.splat) - Number(s.splat) > 0 ||
      (best.splat === s.splat &&
        (s.literal > best.literal || (s.literal === best.literal && s.length > best.length)))
    )
      best = s;
  }
  return best?.route ?? null;
}

const KEPT_PATHS = /^\/(?:(?:assets|fonts)\/|_serverFn(?:\/|$))/;

/** A path of ours as it may leave the Site: its route's pattern, never the names, ids or words in it. */
export function plainPath(path: string, routes: readonly string[]): string {
  const bare = path.replace(/[?#].*$/s, "");
  if (KEPT_PATHS.test(bare)) return bare;
  if (bare.includes("$") && routes.includes(bare.replace(/_(?=\/|$)/g, ""))) return bare;
  return routeOf(bare, routes) ?? "/$";
}

/** An address as it may leave the Site: a page of ours by its route's pattern, another site by its host alone, without a query or a fragment. */
export function plainAddress(address: string, place: Place): string {
  if (address.startsWith("/") && !address.startsWith("//")) return plainPath(address, place.routes);
  try {
    const url = new URL(address);
    if (url.protocol !== "http:" && url.protocol !== "https:") return `${url.protocol}…`;
    return url.host === place.host
      ? `${url.origin}${plainPath(url.pathname, place.routes)}`
      : `${url.origin}/`;
  } catch {
    return "…";
  }
}

const ADDRESS = /^(?:https?:\/\/|\/(?!\/))/i;
const NAMED_IN = /\[[\w-]+=(?:"[^"]*"|'[^']*')\]/g;
const ADDRESS_IN = /\bhttps?:\/\/[^\s"'<>`]+/gi;
const PATH_IN = /(?<![\w.:/$)\]-])\/[\w$@.%-][^\s"'<>`]*/g;
const REPOSITORY_IN = /(?<![\w.$@/-])[\w.-]+(?:\/[\w.-]+)+/g;

/** Text such as an error's message as it may leave the Site: addresses and paths by their patterns, and anything that could be a repository's or a file's name (`owner/name`) as `…/…`. */
export function plainText(text: string, place: Place): string {
  return text
    .replace(NAMED_IN, "")
    .replace(ADDRESS_IN, (a) => plainAddress(a, place))
    .replace(PATH_IN, (p) => plainPath(p, place.routes))
    .replace(REPOSITORY_IN, "…/…");
}

type Bag = Record<string, unknown>;

const isBag = (v: unknown): v is Bag => typeof v === "object" && v !== null && !Array.isArray(v);

const WORDS =
  /^(?:\$?title|ph_keyword|\$el_text|\$selected_content|\$external_click_url|attr__.*)$/;
const OWN_PICTURE = "avatar";

function plainProperty(value: unknown, key: string, place: Place): unknown {
  if (typeof value === "string")
    return key !== OWN_PICTURE && (ADDRESS.test(value) || /pathname$/i.test(key))
      ? plainAddress(value, place)
      : value;
  if (Array.isArray(value)) return value.map((v) => plainProperty(v, key, place));
  if (isBag(value)) return plainProperties(value, place);
  return value;
}

function plainProperties(from: Bag, place: Place): Bag {
  const out: Bag = {};
  for (const [key, value] of Object.entries(from)) {
    if (WORDS.test(key)) continue;
    const name = ADDRESS.test(key) ? plainAddress(key, place) : key;
    const plain = key === "$snapshot_data" ? value : plainProperty(value, key, place);
    const had = out[name];
    out[name] = Array.isArray(had) && Array.isArray(plain) ? [...had, ...plain] : plain;
  }
  return out;
}

function screenOf(address: unknown, place: Place): string | null {
  const [first] = place.screens ?? [];
  if (!first || typeof address !== "string" || !URL.canParse(address)) return null;
  const url = new URL(address);
  if (url.host !== place.host || !url.pathname.startsWith("/gh/")) return null;
  const asked = url.searchParams.get("screen");
  return place.screens?.find((s) => s === asked) ?? first;
}

export type CountedEvent = {
  event: string;
  properties: Bag;
  $set?: Bag | undefined;
  $set_once?: Bag | undefined;
};

/** An event of a page as PostHog may have it: every address by its route's pattern with the Report's screen beside it, no title and no text of what was clicked or copied. Null when it happened on a page `closed` says no visit to is recorded; what was gathered there and is sent later is taken out. */
export function plainEvent<E extends CountedEvent>(
  e: E,
  place: Place,
  closed: (path: string) => boolean,
): E | null {
  const onClosed = (address: unknown) =>
    typeof address === "string" &&
    URL.canParse(address) &&
    new URL(address).host === place.host &&
    closed(new URL(address).pathname);
  const held = [e.properties, ...Object.values(e.properties).filter(isBag)];
  if (held.some((p) => onClosed(p.$current_url))) return null;
  const properties = { ...e.properties };
  const heat = properties.$heatmap_data;
  if (isBag(heat))
    properties.$heatmap_data = Object.fromEntries(
      Object.entries(heat).filter(([address]) => !onClosed(address)),
    );
  if (
    typeof properties.$prev_pageview_pathname === "string" &&
    closed(properties.$prev_pageview_pathname)
  )
    for (const key of Object.keys(properties))
      if (key.startsWith("$prev_pageview_")) delete properties[key];
  const screen = screenOf(properties.$current_url, place);
  return {
    ...e,
    properties: { ...plainProperties(properties, place), ...(screen ? { screen } : {}) },
    ...(e.$set ? { $set: plainProperties(e.$set, place) } : {}),
    ...(e.$set_once ? { $set_once: plainProperties(e.$set_once, place) } : {}),
  } as E;
}

const DRAWN =
  /^(?:class|style|_csstext|rr_(?!src|dataurl).*|type|role|lang|dir|rel|media|hidden|disabled|checked|selected|open|colspan|rowspan|tabindex|aria-(?:hidden|expanded|selected|checked|pressed|current|busy|live|modal|orientation|sort|disabled)|data-(?:state|theme|mode|side|align|orientation|size|variant|density|selected|open|done|stretch)|width|height|x|y|x1|x2|y1|y2|cx|cy|r|rx|ry|d|dx|dy|points|transform|viewbox|preserveaspectratio|xmlns|fill|stroke|color|opacity|offset|(?:fill|stroke|stop|clip|marker|text|font|dominant|letter|vector|shape|paint|gradient|pattern|mask)[\w-]*)$/i;

/** An attribute of the page as a recording may have it: what the page needs to be drawn again, our own stylesheets and pictures, and nothing that can hold a name, an id or a word. */
export function plainAttribute(name: string, value: string, place: Place): string {
  if (/^(?:href|src)$/i.test(name)) {
    const path = URL.canParse(value)
      ? new URL(value).host === place.host
        ? new URL(value).pathname
        : ""
      : value;
    return /^\/(?:assets|fonts)\//.test(path) ? value : "";
  }
  if (!DRAWN.test(name)) return "";
  return /^style$/i.test(name) && /url\(/i.test(value) ? "" : value;
}

const LEFT_AS_IS =
  /^(?:stacktrace|debug_meta|sdk|modules|user_agent(?:\.original)?|sentry\.(?:sdk|release|op|origin).*|trace_id|span_id|event_id|parent_span_id|release|content_type|.*content[-_.]type)$/;
const DROPPED =
  /^(?:url\.path\.parameter\..*|params\..*|query_string|(?:url|http)\.(?:query|fragment)|cookies|headers|http\.(?:request|response)\.header\..*)$/;

function plainFrames(stack: unknown, place: Place): unknown {
  if (!isBag(stack) || !Array.isArray(stack.frames)) return stack;
  const at = (v: unknown) =>
    typeof v === "string" && /^https?:/i.test(v) ? plainAddress(v, place) : v;
  return {
    ...stack,
    frames: stack.frames.map((f: unknown) =>
      isBag(f) ? { ...f, filename: at(f.filename), abs_path: at(f.abs_path), vars: undefined } : f,
    ),
  };
}

/** An error, a span or a line of the log as Sentry may have it: every text in it plain, without the parts of an address, and its stack trace as it was. */
export function plainReport<T>(report: T, place: Place): T {
  const walk = (value: unknown, key: string, depth: number): unknown => {
    if (typeof value === "string") return plainText(value, place);
    if (depth > 12) return undefined;
    if (Array.isArray(value)) return value.map((v) => walk(v, key, depth + 1));
    if (!isBag(value)) return value;
    const proto: unknown = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return value;
    const out: Bag = {};
    for (const [k, v] of Object.entries(value)) {
      if (DROPPED.test(k)) continue;
      if (k === "stacktrace") out[k] = plainFrames(v, place);
      else out[k] = LEFT_AS_IS.test(k) ? v : walk(v, k, depth + 1);
    }
    return out;
  };
  return walk(report, "", 0) as T;
}
