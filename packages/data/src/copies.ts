import type { BuildStats } from "./builds";
import type { Comparison } from "./comparison";
import type { GitStatus } from "./git";
import type { Facts } from "./lookup";
import type { PersonDays, Together } from "./person-days";
import type { EngineView, Profile } from "./profile";
import type { ProjectUse, Projects } from "./projects";
import type { Achievement, Archetype, ArchetypeCheck } from "./traits";
import type { Meta, Org } from "./types";
import type { VersusFull } from "./versus";
import type { Work, WorkMore } from "./work";
import type { Finding } from "./worth";

export type CopyKind = "report" | "profile" | "versus" | "work" | "compare" | "org";

export const COPY_WORDS: Record<CopyKind, string> = {
  report: "Report",
  profile: "Profile",
  versus: "Versus",
  work: "Proof of Work",
  compare: "comparison",
  org: "organisation",
};

/** Whether a Copy of this kind is about the repositories in it, so it ends when one of them closes; a Copy about people or an organisation only stops showing that one. */
export const endsWhole = (kind: CopyKind): boolean => kind === "report" || kind === "compare";

/** Everything said about a link that opens nothing, the same whether its Copy was never made, was deleted, or ended. */
export const NO_COPY =
  "This link opens nothing. It was deleted, or what it showed is no longer public.";

export type CopyHead = {
  id: string;
  title: string;
  path: string;
  at: number;
  takenOut: number;
};

export type CopiedReport = {
  part: number;
  owner: string;
  name: string;
  head: string | null;
  builtAt: number;
  facts: Facts | null;
  meta: Meta;
  stats: BuildStats | null;
  logins: [number, string][];
  git: GitStatus | null;
};

export type CopiedWindow = {
  span: "30d" | "90d" | "1y" | "all";
  from: number | null;
  to: number;
  contributions: number;
  before: number | null;
  activeDays: number;
  days: number;
  commits: number | null;
  prsOpened?: number | null;
  prsMerged: number | null;
  reviews: number | null;
  issues: number | null;
};

export type CopiedTraits = {
  archetypes: Archetype[];
  achievements: Achievement[];
  complete: boolean;
  checks?: ArchetypeCheck[];
};

export type Copy = CopyHead &
  (
    | { kind: "report"; reports: CopiedReport[] }
    | { kind: "compare"; reports: CopiedReport[]; comparison: Comparison | null }
    | {
        kind: "profile";
        profile: Profile;
        engine: EngineView;
        traits: CopiedTraits;
        windows: CopiedWindow[];
        days: PersonDays | null;
      }
    | {
        kind: "versus";
        versus: VersusFull;
        days: { a: PersonDays; b: PersonDays } | null;
        together: Together | null;
      }
    | { kind: "work"; work: Work; more: WorkMore | null }
    | {
        kind: "org";
        org: Org;
        languages: Record<string, string | null>;
        more: boolean;
        worth: Finding[] | null;
        projects: Projects | null;
        use: ProjectUse | null;
      }
  );

export type CopyAsk =
  | { kind: "report"; owner: string; repo: string }
  | { kind: "profile"; login: string }
  | { kind: "versus"; a: string; b: string }
  | {
      kind: "work";
      login: string;
      from: string;
      to: string;
      filter?: string | null;
      counts?: boolean;
      off?: string[];
      prsOnly?: boolean;
      reviews?: boolean;
    }
  | { kind: "compare"; repos: string[] }
  | { kind: "org"; owner: string };

export type MyCopy = {
  id: string;
  kind: CopyKind;
  title: string;
  path: string;
  at: number;
  ended: boolean;
};

const stable = (value: unknown): unknown =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value)
          .filter(([, v]) => v !== undefined)
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([k, v]) => [k, stable(v)]),
      )
    : value;

/** The name a question about pull requests, issues or branches is kept under in a Copy: the same for the same question, whatever order its parts come in. */
export const askedName = (name: string, ask: unknown = null): string =>
  ask === null ? name : `${name}:${JSON.stringify(stable(ask))}`;

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const NAMED_PULL = /^([^/\s]+\/[^/\s#]+)#\d+/;

const FULL_NAME = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/;

/** Every repository a value is about, as lower case "owner/name": where it says `owner` with `name` or `repo`, or gives the whole name as `repo` or `remote`, or names a pull request first in its `detail`. */
export function repositoriesIn(value: unknown): string[] {
  const found = new Set<string>();
  const add = (name: string) => FULL_NAME.test(name) && found.add(name.toLowerCase());
  const walk = (v: unknown): void => {
    if (v === null || typeof v !== "object") return;
    if (Array.isArray(v)) return v.forEach(walk);
    const o = v as Record<string, unknown>;
    for (const name of [o.name, o.repo])
      if (typeof o.owner === "string" && typeof name === "string") add(`${o.owner}/${name}`);
    for (const whole of [o.repo, o.remote]) if (typeof whole === "string") add(whole);
    if (typeof o.detail === "string") add(NAMED_PULL.exec(o.detail)?.[1] ?? "");
    Object.values(o).forEach(walk);
  };
  walk(value);
  return [...found];
}

/** A value without what mentions any of these repositories ("owner/name"): the smallest entry of a list, or of a record named by one, that says its name, links to it, or has it as `owner` and `name` is left out whole. Null when one is mentioned outside every list, so nothing of the value can be shown. */
export function withoutRepositories<T>(value: T, names: Iterable<string>): T | null {
  const gone = new Set([...names].map((n) => n.toLowerCase()));
  if (gone.size === 0) return value;
  const said = new RegExp(
    `(?<![\\w.-])(?:${[...gone].map(escaped).join("|")})(?:\\.git)?(?!\\.?[\\w-])`,
    "i",
  );
  const clean = (v: unknown): { v: unknown; hit: boolean } => {
    if (typeof v === "string") return { v, hit: said.test(v) || said.test(unescaped(v)) };
    if (v === null || typeof v !== "object") return { v, hit: false };
    if (Array.isArray(v))
      return {
        v: v
          .map(clean)
          .filter((x) => !x.hit)
          .map((x) => x.v),
        hit: false,
      };
    const o = v as Record<string, unknown>;
    const name = typeof o.name === "string" ? o.name : typeof o.repo === "string" ? o.repo : null;
    if (typeof o.owner === "string" && name && gone.has(`${o.owner}/${name}`.toLowerCase()))
      return { v, hit: true };
    let hit = false;
    const out: Record<string, unknown> = {};
    for (const [k, inner] of Object.entries(o)) {
      if (said.test(k)) continue;
      const c = clean(inner);
      hit ||= c.hit;
      out[k] = c.v;
    }
    return { v: out, hit };
  };
  const done = clean(value);
  return done.hit ? null : (done.v as T);
}

function unescaped(text: string): string {
  if (!text.includes("%")) return text;
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
