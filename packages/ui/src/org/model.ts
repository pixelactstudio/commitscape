import { KEEPER_DAYS, type Org, type Projects, type ProjectUse } from "@commitscape/data";
import { MONTHS } from "../drawings/format";
import { capital, spelled } from "../compare/model";

export type Keeper = { name: string; login: string | null };

export type Ask = Keeper & { why: "wrote_most" | "changed_last" | "wrote" };

/** One project of an account as the page draws it, from the Site's answer or from a Shared bundle. */
export type OrgProject = {
  id: string;
  owner: string;
  name: string;
  /** Its Report's page, when it has one here. */
  href: string | null;
  private: boolean;
  archived: boolean;
  says: string | null;
  lines: number | null;
  commits: number | null;
  lastCommit: number | null;
  weeks: number[] | null;
  /** Who looks after it, most first; null when it has not been read. */
  keepers: Keeper[] | null;
  ask: Ask | null;
  reading: boolean;
};

export type OrgData = {
  owner: string;
  at: number;
  projects: OrgProject[];
};

export function orgOfProjects(found: Projects): OrgData {
  return {
    owner: found.owner,
    at: found.at,
    projects: found.projects.map((p) => ({
      id: `${p.owner}/${p.name}`.toLowerCase(),
      owner: p.owner,
      name: p.name,
      href: p.readAt === null ? null : `/gh/${p.owner}/${p.name}`,
      private: p.private,
      archived: p.archived,
      says: p.description,
      lines: p.lines,
      commits: p.commits,
      lastCommit: p.lastCommit,
      weeks: p.weeks,
      keepers: p.keepers,
      ask: p.ask,
      reading: p.reading,
    })),
  };
}

/** A Shared org bundle, which holds each repository's Vitals and people and no links to the Site. */
export function orgOfBundle(org: Org): OrgData {
  return {
    owner: org.owner,
    at: org.read_at,
    projects: org.rows.map((row) => {
      const vitals = row.vitals;
      const [owner = org.owner] = row.remote?.split("/") ?? [];
      const keepers = vitals
        ? vitals.maintainers.map((m) => ({ name: m.person.name, login: m.person.login }))
        : null;
      const top = keepers?.length === 0 ? row.people[0] : undefined;
      const months = vitals?.months.slice(-12) ?? [];
      return {
        id: `${owner}/${row.name}`.toLowerCase(),
        owner,
        name: row.name,
        href: null,
        private: row.private ?? false,
        archived: row.archived ?? false,
        says: null,
        lines: vitals?.code_lines ?? null,
        commits: vitals ? months.reduce((n, m) => n + m.commits, 0) : null,
        lastCommit: vitals?.last_commit ?? null,
        weeks: months.length
          ? months.flatMap((m) => [m.commits / 4, m.commits / 4, m.commits / 4, m.commits / 4])
          : [],
        keepers,
        ask: top ? { name: top.person.name, login: top.person.login, why: "wrote" as const } : null,
        reading: false,
      };
    }),
  };
}

export type Grouped = {
  nobody: OrgProject[];
  one: OrgProject[];
  several: OrgProject[];
  unread: OrgProject[];
  archived: OrgProject[];
};

/** Every project in the group it is told in; archived ones are counted nowhere. */
export function grouping(projects: readonly OrgProject[]): Grouped {
  const out: Grouped = { nobody: [], one: [], several: [], unread: [], archived: [] };
  for (const p of projects) {
    if (p.archived) out.archived.push(p);
    else if (p.keepers === null) out.unread.push(p);
    else if (p.keepers.length === 0) out.nobody.push(p);
    else if (p.keepers.length === 1) out.one.push(p);
    else out.several.push(p);
  }
  out.nobody.sort((a, b) => (b.lines ?? 0) - (a.lines ?? 0));
  for (const list of [out.one, out.several])
    list.sort((a, b) => (b.commits ?? 0) - (a.commits ?? 0));
  return out;
}

export function headline(owner: string, groups: Grouped): string {
  const nobody = groups.nobody.length;
  const counted = nobody + groups.one.length + groups.several.length;
  if (!counted)
    return groups.unread.length
      ? `None of ${owner}’s projects is read yet`
      : `${owner} has no projects to look after`;
  if (groups.unread.length) {
    const read = `${owner}’s read so far`;
    if (!nobody) return `Somebody looks after every project of ${read}`;
    if (nobody < counted)
      return `Nobody looks after ${nobody} of the ${counted} projects of ${read}`;
    return counted === 1
      ? `Nobody looks after the one project of ${read}`
      : `Nobody looks after any of the ${counted} projects of ${read}`;
  }
  if (!nobody)
    return counted === 1
      ? `Somebody looks after ${owner}’s one project`
      : `Somebody looks after all ${counted} of ${owner}’s projects`;
  if (nobody === counted)
    return counted === 1
      ? `Nobody looks after ${owner}’s one project`
      : `Nobody looks after any of ${owner}’s ${counted} projects`;
  return `Nobody looks after ${nobody} of ${owner}’s ${counted} projects`;
}

export const RULE = `Somebody looks after a project when they changed it at least three times in the last ${KEEPER_DAYS} days.`;

export const decideTitle = (n: number): string => `${capital(spelled(n))} to decide`;

export const oneTitle = (n: number): string =>
  n === 1 ? "One stands on one person" : `${capital(spelled(n))} stand on one person each`;

export const severalTitle = (n: number): string =>
  n === 1 ? "One has two people or more" : `${capital(spelled(n))} have two people or more`;

const first = (name: string) => name.split(" ")[0] ?? name;

export function oneNote(one: readonly OrgProject[]): string {
  const rule = `Nobody else has worked there in ${KEEPER_DAYS} days.`;
  const held = new Map<string, number>();
  for (const p of one) {
    const name = p.keepers?.[0]?.name;
    if (name) held.set(name, (held.get(name) ?? 0) + 1);
  }
  const [most] = [...held].sort((a, b) => b[1] - a[1]);
  return most && most[1] > 1 && most[1] < one.length
    ? `${rule} ${capital(spelled(most[1]))} of them are ${first(most[0])}’s.`
    : rule;
}

const DAY = 86_400;

/** How long ago a day was, as a row says it. */
export function since(at: number, then: number): string {
  const days = Math.max(0, Math.floor((at - then) / DAY));
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 63) return `${Math.round(days / 7)} weeks ago`;
  if (days < 365) return `${Math.round(days / 30)} months ago`;
  const years = Math.round(days / 365);
  return `${years} ${years === 1 ? "year" : "years"} ago`;
}

function changes(p: OrgProject, at: number): string {
  if (p.lastCommit === null) return "No commit by a person in its history.";
  const last = new Date(p.lastCommit * 1000);
  const month = MONTHS[last.getUTCMonth()];
  if (!p.commits || at - p.lastCommit > 365 * DAY)
    return `No change since ${month} ${last.getUTCFullYear()}.`;
  return `${capital(spelled(p.commits))} ${p.commits === 1 ? "change" : "changes"} in 12 months, the last in ${month}.`;
}

/** What a project nobody looks after has to be decided with: its last changes and who else of the account uses it. */
export function decideWords(p: OrgProject, at: number, use: ProjectUse | null): string {
  const said = changes(p, at);
  if (!use || !use.read) return said;
  const by = use.usedBy[p.id]?.length ?? 0;
  if (by)
    return `${said} ${capital(spelled(by))} of your other projects still ${by === 1 ? "uses" : "use"} it, so it cannot simply go.`;
  return use.read === use.of ? `${said} No other project of yours uses it.` : said;
}

export function askWords(ask: Ask | null): string {
  if (!ask) return "Nobody is named in its history.";
  if (ask.why === "wrote_most") return `${ask.name} wrote most of it and is still here.`;
  if (ask.why === "wrote") return `${ask.name} wrote most of it.`;
  return `${ask.name} made the last change.`;
}

export const askShort = (ask: Ask | null): string =>
  !ask
    ? "Nobody to ask"
    : ask.why === "changed_last"
      ? `${first(ask.name)} changed it last`
      : `${first(ask.name)} wrote most of it`;

/** The question to send whoever is named, ready to paste. */
export function question(p: OrgProject): string {
  const who = p.ask
    ? p.ask.why === "changed_last"
      ? "You made the last change. "
      : "You wrote most of it. "
    : "";
  return `${p.ask ? `Hi ${first(p.ask.name)}, nobody` : "Nobody"} has changed ${p.owner}/${p.name} three times in the last ${KEEPER_DAYS} days, so nobody looks after it. ${who}Could you take it on, or should we archive it? https://github.com/${p.owner}/${p.name}`;
}
