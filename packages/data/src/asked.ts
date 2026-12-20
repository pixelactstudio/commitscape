import {
  LIST_PARAMS,
  LIST_TOP_MAX,
  LISTS,
  ROLE_WORDS,
  STRENGTH_WORDS,
  type ListSpec,
} from "./lists";
import type { Params } from "./source";
import type { ListPage } from "./types";

const ASKED = [
  "window",
  "from",
  "to",
  "id",
  "ids",
  "path",
  "base",
  "tag",
  "rank",
  "sha",
  "pull",
  ...LIST_PARAMS,
];

export const TOP_MAX = LIST_TOP_MAX;

export const EVERY_ROLE = "all";

export const SPANS: Record<string, number | null> = { "30d": 30, "90d": 90, "1y": 365, all: null };

export type Ask = {
  list: string | null;
  top: number | null;
  offset: number;
  sort: string | null;
  prefix: string | null;
  roles: string[] | null;
  strengths: string[] | null;
  facets?: Record<string, string>;
};

export const PLAIN: Ask = {
  list: null,
  top: null,
  offset: 0,
  sort: null,
  prefix: null,
  roles: null,
  strengths: null,
};

const FACETS = ["family", "channel", "line"];

const DEFAULT_STRENGTHS = ["strong", "moderate"];

const given = (v: Params[string]): v is string | number =>
  v !== undefined && v !== null && v !== "";

/** How many rows of a list a request asks for, or null for the list's default. */
export function topOf(params: Params): number | null {
  const raw = params.top;
  if (!given(raw)) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= TOP_MAX ? n : null;
}

/** How many rows of a list a request skips: a whole number, else none. */
export function offsetOf(params: Params): number {
  const raw = params.offset;
  if (!given(raw)) return 0;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? Math.min(n, 4_294_967_295) : 0;
}

/** The Roles a `roles` param names, as a comma list of Role words or `all`, in the Roles' own order; null when it names none. */
export function rolesOf(text: string): string[] | null {
  if (text.trim().toLowerCase() === EVERY_ROLE) return [...ROLE_WORDS];
  const asked = new Set(text.split(",").map((w) => w.trim().toLowerCase()));
  const roles = ROLE_WORDS.filter((r) => asked.has(r));
  return roles.length > 0 ? roles : null;
}

/** The Change Coupling strengths a `strength` param names, as a comma list of `strong`, `moderate` and `weak` or `all`, in that order; null when it names none. */
export function strengthsOf(text: string): string[] | null {
  const asked = new Set(text.split(",").map((w) => w.trim().toLowerCase()));
  const out = STRENGTH_WORDS.filter((w) => asked.has(EVERY_ROLE) || asked.has(w));
  return out.length > 0 ? out : null;
}

/** Whether a `sort` param names a field: lower-case letters, digits and `_`, dotted into nested ones, after an optional `-`. */
export function isSort(text: string): boolean {
  return /^-?[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)*$/.test(text);
}

/** The page of one list a request asks for. */
export function askOf(params: Params): Ask {
  const text = (k: string) => (given(params[k]) ? String(params[k]) : null);
  const sort = text("sort");
  const roles = text("roles");
  const strength = text("strength");
  const facets: Record<string, string> = {};
  for (const f of FACETS) {
    const v = text(f);
    if (v !== null) facets[f] = v;
  }
  return {
    list: text("list"),
    top: topOf(params),
    offset: offsetOf(params),
    sort: sort !== null && isSort(sort) ? sort : null,
    prefix: text("prefix"),
    roles: roles === null ? null : rolesOf(roles),
    strengths: strength === null ? null : strengthsOf(strength),
    ...(Object.keys(facets).length > 0 ? { facets } : {}),
  };
}

/** A request's params without the ones that page a list, as a Report holds the answer. */
export function withoutList(params: Params): Params {
  const out: Params = {};
  for (const [k, v] of Object.entries(params)) if (!LIST_PARAMS.includes(k)) out[k] = v;
  return out;
}

/** The answers a person Focus narrows: the only ones that read `person`. */
export const PERSON_PATHS: readonly string[] = ["/api/activity"];

/** A request's params with only those an answer depends on, so one question has one key; `person` only for an answer at a path that reads it. */
export function askedOf(params: Params, path?: string): Params {
  const out: Params = {};
  for (const k of ASKED) if (given(params[k])) out[k] = params[k];
  if (path !== undefined && PERSON_PATHS.includes(path) && given(params.person))
    out.person = params.person;
  return out;
}

type Row = Record<string, unknown>;

const field = (row: unknown, path: string): unknown =>
  path
    .split(".")
    .reduce<unknown>(
      (v, k) => (v !== null && typeof v === "object" ? (v as Row)[k] : undefined),
      row,
    ) ?? null;

const rank = (v: unknown) =>
  typeof v === "number"
    ? 0
    : typeof v === "string"
      ? 1
      : typeof v === "boolean"
        ? 2
        : v === null
          ? 4
          : 3;

function compare(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") return a < b ? -1 : a > b ? 1 : 0;
  if (typeof a === "string" && typeof b === "string") return a < b ? -1 : a > b ? 1 : 0;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  return rank(a) - rank(b);
}

function sorted(rows: unknown[], sort: string): unknown[] {
  const down = sort.startsWith("-");
  const path = down ? sort.slice(1) : sort;
  return [...rows].sort((a, b) => {
    const [x, y] = [field(a, path), field(b, path)];
    if (x === null || y === null) return Number(x === null) - Number(y === null);
    const o = compare(x, y);
    return down ? -o : o;
  });
}

const rolesIn = (spec: ListSpec, row: unknown): string[] =>
  spec.roles.flatMap((f) => {
    const v = field(row, f);
    return typeof v === "string" && ROLE_WORDS.includes(v) ? [v] : [];
  });

const under = (spec: ListSpec, row: unknown, prefix: string) =>
  spec.paths.some((f) => {
    const v = field(row, f);
    return typeof v === "string" && v.startsWith(prefix);
  });

function page(
  spec: ListSpec,
  ask: Ask,
  rows: unknown[],
  prior: ListPage | null,
  answer: Row,
): [unknown[], ListPage] {
  const top = ask.top ?? spec.top;
  const sort = ask.sort !== null && isSort(ask.sort) ? ask.sort : null;
  const cut = (all: unknown[]) => {
    const ordered = sort === null ? all : sorted(all, sort);
    const from = Math.min(ask.offset, ordered.length);
    return ordered.slice(from, top === null ? undefined : from + top);
  };
  if (prior !== null && !prior.complete) {
    const from = Math.min(ask.offset, rows.length);
    const shown = cut(rows);
    return [
      shown,
      { ...prior, offset: prior.offset + from, shown: shown.length, sort: sort ?? prior.sort },
    ];
  }
  const prefix =
    ask.prefix !== null && ask.prefix !== "" && spec.paths.length > 0 ? ask.prefix : null;
  const prefixed = prefix === null ? rows : rows.filter((r) => under(spec, r, prefix));
  let kept = prefixed;
  let roles: string[] | null = null;
  let byRole: Record<string, number> | null = null;
  if (spec.roles.length > 0) {
    const wanted =
      ask.roles ?? (spec.default_roles.length > 0 ? spec.default_roles : [...ROLE_WORDS]);
    const counts: Record<string, number> = {};
    kept = prefixed.filter((r) => {
      const has = ROLE_WORDS.filter((w) => rolesIn(spec, r).includes(w));
      for (const h of has) counts[h] = (counts[h] ?? 0) + 1;
      return has.length === 0 || has.some((h) => wanted.includes(h));
    });
    roles = [...wanted];
    byRole = counts;
  }
  let strengths: string[] | null = null;
  let byStrength: Record<string, number> | null = null;
  const strength = spec.strength;
  if (strength !== null) {
    const wanted = ask.strengths ?? DEFAULT_STRENGTHS;
    const counts: Record<string, number> = {};
    kept = kept.filter((r) => {
      const word = field(r, strength);
      if (typeof word !== "string") return true;
      counts[word] = (counts[word] ?? 0) + 1;
      return wanted.includes(word);
    });
    strengths = [...wanted];
    byStrength = counts;
  }
  let facets: Record<string, string> | null = null;
  if (spec.facets.length > 0) {
    facets = {};
    for (const f of spec.facets) {
      const fromAnswer = f.field === null ? null : answer[f.field];
      const asked = ask.facets?.[f.name];
      const wanted =
        asked !== undefined && asked !== ""
          ? asked
          : (f.default ?? (typeof fromAnswer === "string" ? fromAnswer : EVERY_ROLE));
      if (wanted !== EVERY_ROLE)
        kept = kept.filter((r) => (r as Row)[f.name] === undefined || field(r, f.name) === wanted);
      facets[f.name] = wanted;
    }
  }
  const from = Math.min(ask.offset, kept.length);
  const shown = cut(kept);
  return [
    shown,
    {
      total: kept.length,
      offset: from,
      shown: shown.length,
      sort,
      prefix,
      roles,
      by_role: byRole,
      strengths,
      by_strength: byStrength,
      facets,
      complete: true,
    },
  ];
}

/** An answer with every list cut to one page and what each page is of under `lists`, as the engine cuts it: the list `ask` names (the path's first when it names none) as asked, every other by its defaults. A list a Shared Report holds only part of keeps its total and is paged within the rows it holds. Other answers as they are. */
export function limited(path: string, ask: Ask, value: unknown): unknown {
  const specs = LISTS[path];
  if (!specs || value === null || typeof value !== "object" || Array.isArray(value)) return value;
  const out: Row = { ...(value as Row) };
  const priorLists =
    out.lists !== null && typeof out.lists === "object"
      ? (out.lists as Record<string, ListPage | undefined>)
      : {};
  const lists: Record<string, ListPage> = { ...(priorLists as Record<string, ListPage>) };
  let cut = false;
  specs.forEach((spec, i) => {
    const rows = out[spec.name];
    if (!Array.isArray(rows)) return;
    const asked = ask.list === null ? i === 0 : ask.list === spec.name;
    const [shown, made] = page(
      spec,
      asked ? ask : PLAIN,
      rows,
      priorLists[spec.name] ?? null,
      value as Row,
    );
    out[spec.name] = shown;
    lists[spec.name] = made;
    cut = true;
  });
  if (cut) out.lists = lists;
  return out;
}

/** The total of one list of an answer: what `lists` says, else how many rows it holds (an answer written before lists said their totals). */
export function totalOf(
  value: { lists?: Record<string, ListPage | undefined> } | null | undefined,
  name: string,
  rows: readonly unknown[],
): number {
  return value?.lists?.[name]?.total ?? rows.length;
}
