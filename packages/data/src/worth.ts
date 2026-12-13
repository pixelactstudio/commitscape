import type { Dependency, Presence, Severity, Vitals } from "./types";

export type FindingKind =
  | "holder_gone"
  | "vulnerable"
  | "holder_quiet"
  | "waiting_pulls"
  | "nobody_active"
  | "one_person";

export type FindingScreen = "people" | "deps" | "pulls" | "risk";

export type Finding = {
  kind: FindingKind;
  repo: string;
  name: string;
  title: string;
  why: string;
  screen: FindingScreen;
};

export type Holder = { name: string; state: Presence | null; share: number; last: number | null };

export type Waiting = { open: number; oldest: number };

export type WorthInput = {
  repo: string;
  name: string;
  vitals: Vitals | null;
  holder?: Holder | null;
  people?: number;
  vulnerable?: readonly Pick<Dependency, "name" | "resolved" | "wanted" | "vulns">[];
  waiting?: Waiting | null;
};

const ORDER: Record<FindingKind, number> = {
  holder_gone: 0,
  vulnerable: 1,
  holder_quiet: 2,
  waiting_pulls: 3,
  nobody_active: 4,
  one_person: 5,
};

const SEVERITY: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3, unknown: 4 };

const DAY = 86_400;

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const pct = (share: number) => `${Math.round(share * 100)}%`;

const monthOf = (at: number) => {
  const d = new Date(at * 1000);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

function holderFinding(input: WorthInput): Finding | null {
  const { vitals: v, holder: h } = input;
  if (!v || v.bus_factor !== 1 || !h) return null;
  if (h.state === "gone" || h.state === "quiet") {
    const word = h.state === "gone" ? "Gone" : "Quiet";
    return {
      kind: h.state === "gone" ? "holder_gone" : "holder_quiet",
      repo: input.repo,
      name: input.name,
      title: `${input.name} rests on someone ${word}`,
      why: `${h.name}, ${word}${h.last ? ` since ${monthOf(h.last)}` : ""}, made ${pct(h.share)} of its commits. Bus Factor 1.`,
      screen: "people",
    };
  }
  if (h.share >= 0.9 && (input.people ?? 0) > 1)
    return {
      kind: "one_person",
      repo: input.repo,
      name: input.name,
      title: `${input.name} is one person's`,
      why: `${h.name} made ${pct(h.share)} of its commits. Bus Factor 1.`,
      screen: "people",
    };
  return null;
}

function vulnerableFinding(input: WorthInput): Finding | null {
  const list = [...(input.vulnerable ?? [])].filter((d) => d.vulns.length > 0);
  if (list.length === 0) return null;
  const worst = (d: (typeof list)[number]) => Math.min(...d.vulns.map((x) => SEVERITY[x.severity]));
  list.sort((a, b) => worst(a) - worst(b) || a.name.localeCompare(b.name));
  const first = list[0];
  if (!first) return null;
  const version = first.resolved ?? first.wanted;
  const fixed = first.vulns.map((x) => x.fixed).find((f) => !!f);
  const named = `${first.name}${version ? ` ${version}` : ""}${fixed ? `, fixed in ${fixed}` : ""}`;
  const more = list.length - 1;
  return {
    kind: "vulnerable",
    repo: input.repo,
    name: input.name,
    title:
      list.length === 1
        ? `${input.name} uses a vulnerable package`
        : `${input.name} uses ${list.length} vulnerable packages`,
    why: more > 0 ? `${named}, and ${more} more.` : `${named}.`,
    screen: "deps",
  };
}

function waitingFinding(input: WorthInput, now: number): Finding | null {
  const { vitals: v, waiting: w } = input;
  if (!v || !w || w.open <= 0 || (v.status !== "quiet" && v.status !== "abandoned")) return null;
  const waited = Math.max(0, Math.floor((now - w.oldest) / DAY));
  const since = v.last_commit
    ? `No Maintainer, last commit in ${monthOf(v.last_commit)}`
    : "No Maintainer";
  return {
    kind: "waiting_pulls",
    repo: input.repo,
    name: input.name,
    title: `${input.name} has ${w.open} open ${w.open === 1 ? "pull request" : "pull requests"}`,
    why: `${since}; the oldest waits ${days(waited)}.`,
    screen: "pulls",
  };
}

function nobodyFinding(input: WorthInput): Finding | null {
  const k = input.vitals?.knowledge;
  if (!k || k.lines === 0 || k.active_share >= 0.5) return null;
  const parts = [
    k.gone_share > 0 ? `${pct(k.gone_share)} to people who are Gone` : null,
    k.quiet_share > 0 ? `${pct(k.quiet_share)} to Quiet ones` : null,
    k.nobody_share > 0 ? `${pct(k.nobody_share)} to nobody` : null,
  ].filter(Boolean);
  return {
    kind: "nobody_active",
    repo: input.repo,
    name: input.name,
    title: `Nobody Active holds ${input.name}`,
    why: `Only ${pct(k.active_share)} of its code lines have an Active main owner${parts.length ? `: ${parts.join(", ")}` : ""}.`,
    screen: "risk",
  };
}

/** What across an organisation's repositories is worth a look, most pressing first: a Bus Factor of 1 whose holder is Gone or Quiet, vulnerable dependencies, a Quiet repository with open pull requests, code that nobody Active holds, and a repository one person made. */
export function worthALook(inputs: readonly WorthInput[], now: number): Finding[] {
  const found: Finding[] = [];
  for (const input of inputs) {
    if (input.vitals?.status === "archived") continue;
    const holder = holderFinding(input);
    const nobody = holder && holder.kind !== "one_person" ? null : nobodyFinding(input);
    for (const f of [holder, vulnerableFinding(input), waitingFinding(input, now), nobody])
      if (f) found.push(f);
  }
  return found.sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || a.name.localeCompare(b.name));
}
