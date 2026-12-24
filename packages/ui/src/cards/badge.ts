import type { Vitals } from "@commitscape/data";
import type { CardTheme } from "./palette";

export const REPO_BADGES = [
  "badge-status",
  "badge-bus-factor",
  "badge-maintainers",
  "badge-last-release",
] as const;

export type BadgeKind = (typeof REPO_BADGES)[number];

/** Whether a Card kind is one of the repository badges. */
export const isBadge = (kind: string): kind is BadgeKind =>
  (REPO_BADGES as readonly string[]).includes(kind);

export type BadgeTone = "good" | "fair" | "poor" | "none";

export type Badge = { label: string; value: string; tone: BadgeTone };

export const BADGE_HEIGHT = 20;

const LABEL: Record<BadgeKind, string> = {
  "badge-status": "status",
  "badge-bus-factor": "bus factor",
  "badge-maintainers": "maintainers",
  "badge-last-release": "last release",
};

export const BADGE_TITLES: Record<BadgeKind, { title: string; about: string }> = {
  "badge-status": {
    title: "Status badge",
    about: "Active, quiet, abandoned or archived, as Vitals says.",
  },
  "badge-bus-factor": {
    title: "Bus Factor badge",
    about: "The fewest people who made more than 80% of the last year's commits.",
  },
  "badge-maintainers": {
    title: "Maintainers badge",
    about: "People with 3 or more commits in the last 90 days.",
  },
  "badge-last-release": {
    title: "Last release badge",
    about: "Days since the last release tag.",
  },
};

const COLOURS: Record<CardTheme, Record<BadgeTone | "label", string>> = {
  light: { label: "#555555", good: "#2e8b3d", fair: "#b07800", poor: "#c4312b", none: "#8a8984" },
  dark: { label: "#33332f", good: "#238636", fair: "#9e6a03", poor: "#b62324", none: "#6b6a65" },
};

const DAY = 86_400;

const tiered = (n: number, fair: number, good: number): BadgeTone =>
  n >= good ? "good" : n >= fair ? "fair" : "poor";

/** What a repository's badge says, from its Vitals; `at` is the time it is drawn, so the days since the last release keep counting after the Build. */
export function badgeOf(kind: BadgeKind, vitals: Vitals, at: number): Badge {
  const label = LABEL[kind];
  if (kind === "badge-status") {
    const tone: Record<Vitals["status"], BadgeTone> = {
      active: "good",
      quiet: "fair",
      abandoned: "poor",
      archived: "none",
    };
    return { label, value: vitals.status, tone: tone[vitals.status] };
  }
  if (kind === "badge-bus-factor")
    return vitals.bus_factor === null
      ? { label, value: "unknown", tone: "none" }
      : { label, value: String(vitals.bus_factor), tone: tiered(vitals.bus_factor, 2, 3) };
  if (kind === "badge-maintainers") {
    const n = vitals.maintainers.length;
    return { label, value: String(n), tone: tiered(n, 1, 2) };
  }
  const since = vitals.releases.since_last_days;
  if (since === null) return { label, value: "none", tone: "none" };
  const days = since + Math.max(0, Math.floor((at - vitals.anchor) / DAY));
  return {
    label,
    value: days === 0 ? "today" : days === 1 ? "1 day ago" : `${days} days ago`,
    tone: days <= 90 ? "good" : days <= 365 ? "fair" : "poor",
  };
}

/** The badge of a repository commitscape has not built. */
export function notBuilt(kind: BadgeKind): Badge {
  return { label: LABEL[kind], value: "not built", tone: "none" };
}

const NARROW = new Set("ijlrtf.,:;'!| ()[]1");
const WIDE = new Set("mwMW@%");

function textWidth(text: string): number {
  let w = 0;
  for (const c of text)
    w += NARROW.has(c) ? 4 : WIDE.has(c) ? 10 : c >= "A" && c <= "Z" ? 7.5 : 6.6;
  return Math.ceil(w);
}

const escape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** How wide a badge is: each half its text and 10 px either side. */
export function badgeWidth(badge: Badge): number {
  return textWidth(badge.label) + textWidth(badge.value) + 40;
}

/** A badge as a shields-style SVG: the label on grey at the left, the value on its tone's colour at the right, 20 px high. */
export function badgeSvg(badge: Badge, theme: CardTheme): string {
  const c = COLOURS[theme];
  const left = textWidth(badge.label) + 20;
  const right = textWidth(badge.value) + 20;
  const width = badgeWidth(badge);
  const label = escape(badge.label);
  const value = escape(badge.value);
  const text = (x: number, w: number, s: string) =>
    `<text x="${x}" y="15" fill="#010101" fill-opacity=".3" textLength="${w}" lengthAdjust="spacingAndGlyphs">${s}</text><text x="${x}" y="14" textLength="${w}" lengthAdjust="spacingAndGlyphs">${s}</text>`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${BADGE_HEIGHT}" role="img" aria-label="${label}: ${value}">`,
    `<title>${label}: ${value}</title>`,
    `<linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>`,
    `<clipPath id="r"><rect width="${width}" height="${BADGE_HEIGHT}" rx="3" fill="#fff"/></clipPath>`,
    `<g clip-path="url(#r)"><rect width="${left}" height="${BADGE_HEIGHT}" fill="${c.label}"/><rect x="${left}" width="${right}" height="${BADGE_HEIGHT}" fill="${c[badge.tone]}"/><rect width="${width}" height="${BADGE_HEIGHT}" fill="url(#s)"/></g>`,
    `<g fill="#fff" text-anchor="start" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">`,
    text(10, left - 20, label),
    text(left + 10, right - 20, value),
    `</g></svg>`,
  ].join("");
}
