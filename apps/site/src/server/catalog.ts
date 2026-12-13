import "@tanstack/react-start/server-only";
import {
  CATALOG,
  CATALOG_WINDOWS,
  LIST_PARAMS,
  type CatalogEntry,
  type Params,
} from "@commitscape/data";
import { SiteError } from "./http";

export type Catalog = {
  answers: readonly CatalogEntry[];
  windows: readonly string[];
  list_params: readonly string[];
  asking: { route: string; csv: string; errors: string };
};

/** Every answer a Report has, with its params, whether it takes a Window, its lists and whether it comes as CSV, and how to ask for one. */
export function catalog(): Catalog {
  return {
    answers: CATALOG,
    windows: CATALOG_WINDOWS,
    list_params: LIST_PARAMS,
    asking: {
      route:
        "GET /api/reports/<owner>/<repo>/answer?path=<path>&<param>=<value>, or ?key=<path>?<params> as the Site's pages ask",
      csv: "Add format=csv to an answer that has lists: the list named by `list` (else its first) comes as CSV, one row per item, nested fields as dotted columns.",
      errors:
        "An error is JSON { error, reason }: error is words a screen can show, reason is a word a script can act on.",
    },
  };
}

/** The catalog entry of an answer's path, or undefined when a Report has no such answer. */
export function entryOf(path: string): CatalogEntry | undefined {
  return CATALOG.find((e) => e.path === path);
}

const given = (v: Params[string]) => v !== undefined && v !== null && v !== "";

/** Refuses a question to a known answer that leaves out a param it needs, naming the param. */
export function checkAsked(path: string, params: Params): void {
  const entry = entryOf(path);
  const missing = entry?.params.find((p) => p.required && !given(params[p.name]));
  if (entry && missing)
    throw new SiteError(400, `${entry.title} needs ${missing.name}: ${missing.about}`, {
      reason: "missing_param",
      param: missing.name,
    });
}

/** Why an answer was not found: the Report does not hold it, or no Report has an answer at that path. */
export const missingReason = (path: string): string =>
  entryOf(path) ? "not_in_report" : "unknown_answer";

const NOT_KEY = new Set(["key", "path", "format", "at"]);

/** The key of the question an API request asks: its `key`, else its `path` and every other param. */
export function keyOfQuery(query: URLSearchParams): string {
  const key = query.get("key");
  if (key !== null) return key;
  const path = query.get("path");
  if (path === null) return "";
  const rest = new URLSearchParams([...query].filter(([k]) => !NOT_KEY.has(k)));
  const asked = rest.toString();
  return asked ? `${path}?${asked}` : path;
}

type Row = Record<string, unknown>;

function flat(value: unknown, at: string, out: Map<string, unknown>): void {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const entries = Object.entries(value as Row);
    if (entries.length === 0) out.set(at, "");
    for (const [k, v] of entries) flat(v, at ? `${at}.${k}` : k, out);
    return;
  }
  out.set(at, value);
}

function cell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let text: string;
  if (Array.isArray(value))
    text = value.every((v) => v === null || typeof v !== "object")
      ? value.join(";")
      : JSON.stringify(value);
  else if (typeof value === "string") text = /^[=+@\t\r]/.test(value) ? `'${value}` : value;
  else text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** One list of an answer as CSV: a header of every field (nested ones dotted) and a row per item; a 400 naming the lists when the answer has no such list. */
export function csvOf(path: string, value: unknown, list: string | null): string {
  const entry = entryOf(path);
  const names = entry?.lists.map((l) => l.name) ?? [];
  const name = list ?? names[0] ?? null;
  const rows =
    name !== null && value !== null && typeof value === "object" ? (value as Row)[name] : undefined;
  if (name === null || !Array.isArray(rows)) {
    const which =
      names.length > 0
        ? `Ask for one of its lists: ${names.join(", ")}.`
        : "It has no list to put in rows; ask for it as JSON.";
    throw new SiteError(
      400,
      `This answer has no list${name ? ` called ${name}` : ""} to send as CSV. ${which}`,
      { reason: "not_a_table", lists: names },
    );
  }
  const flats = rows.map((r) => {
    const out = new Map<string, unknown>();
    flat(r, "", out);
    return out;
  });
  const columns: string[] = [];
  const seen = new Set<string>();
  for (const f of flats)
    for (const k of f.keys())
      if (!seen.has(k)) {
        seen.add(k);
        columns.push(k);
      }
  const lines = [
    columns.map((c) => cell(c || "value")).join(","),
    ...flats.map((f) => columns.map((c) => cell(f.get(c))).join(",")),
  ];
  return `${lines.join("\r\n")}\r\n`;
}
