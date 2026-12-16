import "@tanstack/react-start/server-only";
import type { PlaceCount, Places } from "@commitscape/data";
import { githubGraphql } from "@commitscape/server";
import type { Deps, Viewer } from "./repos";

export const PLACES_PATH = "/api/affiliation";
export const PEOPLE_ASKED = "/api/people?window=all&top=1000";
export const PEOPLE_MAX = 100;
export const PLACE_MIN = 2;
export const PROFILE_TTL = 7 * 86_400;
export const PROFILE_MS = 10_000;
const BATCH = 50;
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

export type Profile = { company: string | null; location: string | null };

const clean = (text: string | null, company: boolean): string | null => {
  const t = (text ?? "").trim().replace(/\s+/g, " ");
  const named = company ? t.replace(/^@/, "") : t;
  return named === "" ? null : named.slice(0, 80);
};

function counted(values: (string | null)[]): { listed: PlaceCount[]; other: number; none: number } {
  const by = new Map<string, PlaceCount>();
  let none = 0;
  for (const v of values) {
    if (v === null) {
      none++;
      continue;
    }
    const key = v.toLowerCase();
    const at = by.get(key);
    if (at) at.people++;
    else by.set(key, { name: v, people: 1 });
  }
  const all = [...by.values()].sort((a, b) => b.people - a.people || a.name.localeCompare(b.name));
  const listed = all.filter((p) => p.people >= PLACE_MIN);
  return {
    listed,
    other: all.filter((p) => p.people < PLACE_MIN).reduce((n, p) => n + p.people, 0),
    none,
  };
}

/** Where a repository's Active people say they work and live, from their GitHub profiles, as counts only: a company or place is named when at least two of them give it, the rest are counted together, so no one person's company or location can be read. */
export function placesOf(people: number, profiles: Profile[], unread: string | null): Places {
  const companies = counted(profiles.map((p) => clean(p.company, true)));
  const locations = counted(profiles.map((p) => clean(p.location, false)));
  return {
    people,
    read: profiles.length,
    companies: companies.listed,
    other_companies: companies.other,
    no_company: companies.none,
    locations: locations.listed,
    other_locations: locations.other,
    no_location: locations.none,
    unread,
  };
}

type Row = { person?: { login?: string | null }; state?: string | null; commits?: number };

/** The GitHub logins of the Active people in a People answer, most commits first, at most `max`. */
export function activeLogins(people: unknown, max = PEOPLE_MAX): string[] {
  const rows = ((people as { people?: Row[] } | null)?.people ?? []).filter(
    (r) => r.state === "active" && typeof r.person?.login === "string",
  );
  const sorted = [...rows].sort((a, b) => (b.commits ?? 0) - (a.commits ?? 0));
  const logins = sorted.map((r) => r.person?.login ?? "").filter((l) => LOGIN.test(l));
  return [...new Set(logins)].slice(0, max);
}

async function profilesOf(deps: Deps, token: string, logins: string[]): Promise<Profile[]> {
  const out: Profile[] = [];
  for (let at = 0; at < logins.length; at += BATCH) {
    const batch = logins.slice(at, at + BATCH);
    const declared = batch.map((_, i) => `$l${i}: String!`).join(", ");
    const fields = batch.map((_, i) => `u${i}: user(login: $l${i}) { company location }`).join(" ");
    const got = await githubGraphql<Record<string, Profile | null>>(deps.db, {
      api: deps.github.api,
      query: `query(${declared}) { ${fields} }`,
      variables: Object.fromEntries(batch.map((l, i) => [`l${i}`, l])),
      token,
      scope: "public",
      ttl: PROFILE_TTL,
      fetcher: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(PROFILE_MS) }),
    });
    const data = got.body?.data;
    if (got.status !== 200 || !data) throw new Error(`GitHub answered ${got.status}`);
    for (let i = 0; i < batch.length; i++) {
      const p = data[`u${i}`];
      if (p) out.push({ company: p.company ?? null, location: p.location ?? null });
    }
  }
  return out;
}

/** An Affiliation answer with `places` beside its email domains: the companies and places the repository's Active people give on GitHub, read with the viewer's own token, cached a week, at most 100 people. When they cannot be read, `places.unread` says why and the answer is otherwise unchanged. */
export async function withPlaces(
  deps: Deps,
  viewer: Viewer,
  value: unknown,
  ask: (key: string) => Promise<unknown>,
): Promise<unknown> {
  if (value === null || typeof value !== "object") return value;
  const logins = activeLogins(await ask(PEOPLE_ASKED).catch(() => null));
  const token = await viewer.token().catch(() => null);
  if (!token)
    return {
      ...value,
      places: placesOf(logins.length, [], "Sign in with GitHub to read profiles."),
    };
  try {
    return {
      ...value,
      places: placesOf(logins.length, await profilesOf(deps, token, logins), null),
    };
  } catch (e) {
    return {
      ...value,
      places: placesOf(
        logins.length,
        [],
        `GitHub profiles could not be read: ${(e as Error).message}`,
      ),
    };
  }
}
