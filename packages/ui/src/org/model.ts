import {
  installRequest,
  KEEPER_DAYS,
  privateWords,
  type AppState,
  type Org,
  type Projects,
  type ProjectUse,
} from "@commitscape/data";
import { MONTHS } from "../drawings/format";
import { capital, spelled } from "../compare/model";
import { grouped, share } from "../format";

export type Keeper = { name: string; login: string | null; commits: number };

export type Ask = {
  name: string;
  login: string | null;
  why: "wrote_most" | "changed_last" | "wrote";
};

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
  /** Who looks after it, most first; null when nothing says. */
  keepers: Keeper[] | null;
  ask: Ask | null;
  reading: boolean;
  sizeKb: number | null;
  open: number | null;
  stars: number | null;
  language: string | null;
  languages: { name: string; bytes: number }[];
  commits90: number | null;
  /** Commits of the last twelve calendar months, the oldest first. */
  months: number[] | null;
  readable: "yes" | "app";
  step: string | null;
  /** The bot that changed it three times or more lately, when nobody looks after it; null otherwise. */
  bot: string | null;
};

export type OrgData = {
  owner: string;
  at: number;
  projects: OrgProject[];
  kind: "organization" | "user";
  app: AppState | null;
  stopped: { resetAt: number; done: number; of: number } | null;
};

export const MONTHS_SHOWN = 12;

const keepersOf = (p: Projects["projects"][number]): Keeper[] | null =>
  p.keepers && p.keepers.map((k) => ({ name: k.name, login: k.login, commits: k.commits }));

export function orgOfProjects(found: Projects): OrgData {
  return {
    owner: found.owner,
    at: found.at,
    kind: found.kind,
    app: found.app ?? null,
    stopped: found.reading?.stopped
      ? { ...found.reading.stopped, done: found.reading.done, of: found.reading.of }
      : null,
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
      keepers: keepersOf(p),
      ask: p.ask,
      reading: p.reading,
      sizeKb: p.sizeKb ?? null,
      open: p.open,
      stars: p.stars,
      language: p.language,
      languages: p.languages ?? [],
      commits90: p.commits90 ?? null,
      months: p.months ?? null,
      readable: p.readable ?? "yes",
      step: p.step ?? null,
      bot: p.bot?.name ?? null,
    })),
  };
}

/** A Shared org bundle, which holds each repository's Vitals and people and no links to the Site. */
export function orgOfBundle(org: Org): OrgData {
  return {
    owner: org.owner,
    at: org.read_at,
    kind: "organization",
    app: null,
    stopped: null,
    projects: org.rows.map((row) => {
      const vitals = row.vitals;
      const [owner = org.owner] = row.remote?.split("/") ?? [];
      const keepers = vitals
        ? vitals.maintainers.map((m) => ({
            name: m.person.name,
            login: m.person.login,
            commits: m.commits,
          }))
        : null;
      const top = keepers?.length === 0 ? row.people[0] : undefined;
      const months = vitals?.months.slice(-MONTHS_SHOWN) ?? [];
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
        sizeKb: null,
        open: null,
        stars: null,
        language: null,
        languages: [],
        commits90: null,
        months: vitals ? months.map((m) => m.commits) : null,
        readable: "yes" as const,
        step: null,
        bot: null,
      };
    }),
  };
}

export type Grouped = {
  nobody: OrgProject[];
  one: OrgProject[];
  several: OrgProject[];
  unknown: OrgProject[];
  archived: OrgProject[];
};

/** Every project in the group it is told in; archived ones are counted nowhere. */
export function grouping(projects: readonly OrgProject[]): Grouped {
  const out: Grouped = { nobody: [], one: [], several: [], unknown: [], archived: [] };
  for (const p of projects) {
    if (p.archived) out.archived.push(p);
    else if (p.keepers === null) out.unknown.push(p);
    else if (p.keepers.length === 0) out.nobody.push(p);
    else if (p.keepers.length === 1) out.one.push(p);
    else out.several.push(p);
  }
  out.nobody.sort((a, b) => weight(b) - weight(a));
  for (const list of [out.one, out.several])
    list.sort((a, b) => (b.commits ?? 0) - (a.commits ?? 0));
  return out;
}

const BOT_LINE_AT = 3;

/** One line for the projects nobody looks after that a bot changes, said when there are several. */
export function botWords(groups: Grouped): string | null {
  const n = groups.nobody.filter((p) => p.bot !== null).length;
  if (n < BOT_LINE_AT) return null;
  return `${grouped(n)} of the ${grouped(groups.nobody.length)} with nobody are changed by a bot.`;
}

/** What a row says of who looks after a project nobody does. */
export const onlyBot = (name: string): string => `Only a bot: ${name}`;

const weight = (p: OrgProject) => p.lines ?? (p.sizeKb !== null ? p.sizeKb * 20 : 0);

/** The finding, worked out from the projects whose history is known; `partial` says only some of the account's projects were read, so it counts those and says so. */
export function headline(owner: string, groups: Grouped, partial = false): string {
  const nobody = groups.nobody.length;
  const counted = nobody + groups.one.length + groups.several.length;
  if (!counted)
    return groups.unknown.length || partial
      ? `None of ${owner}’s projects is read yet`
      : `${owner} has no projects to look after`;
  if (groups.unknown.length || partial) {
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
  return `Nobody looks after ${grouped(nobody)} of ${owner}’s ${grouped(counted)} projects`;
}

export const RULE = `Somebody looks after a project when they changed it at least three times in the last ${KEEPER_DAYS} days.`;

export const decideTitle = (n: number): string => `${capital(spelled(n))} to decide`;

const first = (name: string) => name.split(" ")[0] ?? name;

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

export type Looker = {
  key: string;
  name: string;
  login: string | null;
  projects: number;
  commits: number;
};

/** The people who look after something, by how many projects, most first. */
export function lookers(projects: readonly OrgProject[]): Looker[] {
  const by = new Map<string, Looker>();
  for (const p of projects) {
    if (p.archived) continue;
    for (const k of p.keepers ?? []) {
      const key = (k.login ?? k.name).toLowerCase();
      const known = by.get(key) ?? { key, name: k.name, login: k.login, projects: 0, commits: 0 };
      known.projects++;
      known.commits += k.commits;
      by.set(key, known);
    }
  }
  return [...by.values()].sort(
    (a, b) => b.projects - a.projects || b.commits - a.commits || a.name.localeCompare(b.name),
  );
}

const count = (n: number, one: string, more: string) => `${grouped(n)} ${n === 1 ? one : more}`;

export function lookersTitle(rows: readonly Looker[]): string {
  const top = rows[0];
  if (!top) return "Nobody looks after a project";
  const tied = rows.filter((r) => r.projects === top.projects);
  if (tied.length > 1)
    return `${capital(spelled(tied.length))} people look after ${count(top.projects, "project", "projects")} each, the most`;
  return `${top.name} looks after ${count(top.projects, "project", "projects")}, more than anyone`;
}

/** The first moment of each of the last twelve calendar months, oldest first, in UTC seconds. */
export function monthStarts(at: number): number[] {
  const d = new Date(at * 1000);
  return Array.from({ length: MONTHS_SHOWN }, (_, i) =>
    Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - (MONTHS_SHOWN - 1 - i), 1) / 1000),
  );
}

export type Activity = { starts: number[]; totals: number[]; total: number; counted: number };

/** Changes of every project that is not archived over the last twelve calendar months. */
export function activity(projects: readonly OrgProject[], at: number): Activity {
  const totals = new Array<number>(MONTHS_SHOWN).fill(0);
  let counted = 0;
  for (const p of projects) {
    if (p.archived || !p.months) continue;
    counted++;
    p.months.slice(-MONTHS_SHOWN).forEach((n, i) => (totals[i] = (totals[i] ?? 0) + n));
  }
  return {
    starts: monthStarts(at),
    totals,
    total: totals.reduce((a, b) => a + b, 0),
    counted,
  };
}

export function activityTitle(a: Activity): string {
  if (a.total === 0) return "Nothing changed in the last 12 months";
  const top = a.totals.indexOf(Math.max(...a.totals));
  const month = MONTHS[new Date((a.starts[top] ?? 0) * 1000).getUTCMonth()];
  return `${count(a.total, "change", "changes")} in 12 months, most in ${month}`;
}

export type Spoken = { name: string; bytes: number; share: number; projects: number };

const LANGUAGES_SHOWN = 6;

/** The languages of every project that is not archived, by how much is written in each. */
export function languagesOf(projects: readonly OrgProject[]): Spoken[] {
  const by = new Map<string, { bytes: number; projects: number }>();
  let total = 0;
  for (const p of projects) {
    if (p.archived) continue;
    for (const l of p.languages) {
      const known = by.get(l.name) ?? { bytes: 0, projects: 0 };
      known.bytes += l.bytes;
      known.projects++;
      by.set(l.name, known);
      total += l.bytes;
    }
  }
  const rows = [...by]
    .map(([name, v]) => ({ name, ...v, share: total ? v.bytes / total : 0 }))
    .sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
  const named = rows.slice(0, LANGUAGES_SHOWN);
  const rest = rows.slice(LANGUAGES_SHOWN);
  if (!rest.length) return named;
  return [
    ...named,
    {
      name: "Others",
      bytes: rest.reduce((n, r) => n + r.bytes, 0),
      projects: rest.reduce((n, r) => n + r.projects, 0),
      share: rest.reduce((n, r) => n + r.share, 0),
    },
  ];
}

export function languagesTitle(rows: readonly Spoken[]): string {
  const top = rows[0];
  if (!top) return "No language is known";
  return `${top.name} is ${share(
    top.bytes,
    rows.reduce((n, r) => n + r.bytes, 0),
  )} of what is written`;
}

export type Show = "all" | "nobody" | "one" | "active" | "quiet" | "archived" | "private";

export const SHOWS: readonly { value: Show; label: string }[] = [
  { value: "all", label: "All" },
  { value: "nobody", label: "Nobody" },
  { value: "one", label: "One person" },
  { value: "active", label: "Active" },
  { value: "quiet", label: "Quiet" },
  { value: "archived", label: "Archived" },
  { value: "private", label: "Private" },
];

export function inShow(p: OrgProject, show: Show): boolean {
  switch (show) {
    case "all":
      return true;
    case "nobody":
      return !p.archived && p.keepers !== null && p.keepers.length === 0;
    case "one":
      return !p.archived && p.keepers?.length === 1;
    case "active":
      return !p.archived && (p.commits90 ?? 0) > 0;
    case "quiet":
      return !p.archived && p.commits90 === 0;
    case "archived":
      return p.archived;
    case "private":
      return p.private;
  }
}

export function matching(p: OrgProject, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [
    p.name,
    p.says,
    p.language,
    p.bot,
    ...(p.keepers ?? []).flatMap((k) => [k.name, k.login]),
  ].some((text) => text?.toLowerCase().includes(q));
}

export function countsOf(projects: readonly OrgProject[]): Record<Show, number> {
  return Object.fromEntries(
    SHOWS.map(({ value }) => [value, projects.filter((p) => inShow(p, value)).length]),
  ) as Record<Show, number>;
}

export type Sort = "changes" | "name" | "people" | "last" | "size" | "pulls";

export type Order = { by: Sort; down: boolean };

export const FIRST_ORDER: Order = { by: "changes", down: true };

/** The order a column starts in when it is chosen: names and people upward, the rest from most. */
export const startOf = (by: Sort): Order => ({ by, down: by !== "name" && by !== "people" });

const key = (p: OrgProject, by: Sort): number | string => {
  switch (by) {
    case "name":
      return p.name.toLowerCase();
    case "people":
      return p.keepers === null ? Number.POSITIVE_INFINITY : p.keepers.length;
    case "last":
      return p.lastCommit ?? 0;
    case "size":
      return p.sizeKb ?? -1;
    case "pulls":
      return p.open ?? -1;
    case "changes":
      return p.commits90 ?? p.commits ?? -1;
  }
};

export function sorted(projects: readonly OrgProject[], order: Order): OrgProject[] {
  const sign = order.down ? -1 : 1;
  return [...projects].sort((a, b) => {
    const x = key(a, order.by);
    const y = key(b, order.by);
    const by = typeof x === "string" ? x.localeCompare(String(y)) : Number(x) - Number(y);
    return by * sign || (b.lastCommit ?? 0) - (a.lastCommit ?? 0) || a.name.localeCompare(b.name);
  });
}

export const PAGE = 50;

export const READ_AT_ONCE = 20;

export type Reads = {
  read: number;
  reading: number;
  readable: number;
  blocked: number;
};

export function readsOf(projects: readonly OrgProject[]): Reads {
  const out: Reads = { read: 0, reading: 0, readable: 0, blocked: 0 };
  for (const p of projects) {
    if (p.href) out.read++;
    else if (p.reading) out.reading++;
    else if (p.archived) continue;
    else if (p.readable === "app") out.blocked++;
    else out.readable++;
  }
  return out;
}

export function readAllLabel(readable: number): string {
  if (readable <= 1) return "Read it";
  return readable <= READ_AT_ONCE ? `Read all ${readable}` : `Read the ${READ_AT_ONCE} most recent`;
}

export function readAllNote(readable: number): string {
  if (readable <= READ_AT_ONCE)
    return "A Report takes a few minutes. 20 an hour is the limit from your address.";
  const hours = Math.ceil(readable / READ_AT_ONCE);
  return `${grouped(readable)} can be read. 20 an hour is the limit from your address, so all of them take about ${hours} hours.`;
}

export type Needs = {
  words: string;
  install?: string;
  manage?: string;
  ask?: string;
  owners?: string;
};

/** What the private projects the App cannot read need, in words, with the ways to give it. Nothing when there are none or it is not for this reader to do anything about. */
export function needs(app: AppState | null, owner: string, blocked: number): Needs | null {
  if (!app || blocked === 0) return null;
  const words = privateWords(owner, app, blocked);
  if (!app.configured) return { words };
  if (app.installed) return { words, ...(app.manage ? { manage: app.manage } : {}) };
  return {
    words,
    ...(app.install ? { install: app.install } : {}),
    ...(app.owners ? { owners: app.owners, ask: installRequest(owner, app.install) } : {}),
  };
}

/** How large a repository is on disk, as GitHub counts it. */
export function sizeWords(kb: number | null): string {
  if (kb === null) return "—";
  if (kb < 1_000) return `${grouped(kb)} KB`;
  if (kb < 1_000_000) return `${sized(kb / 1_000)} MB`;
  return `${sized(kb / 1_000_000)} GB`;
}

const sized = (n: number): string => (n >= 10 ? grouped(n) : String(Math.round(n * 10) / 10));

/** The step of a Build in words a row can say. */
export function stepWords(step: string | null): string {
  if (step === "queued" || step === null) return "Waiting";
  return step === "cloning" ? "Fetching" : step === "uploading" ? "Saving" : "Reading";
}
