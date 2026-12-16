import type { Org, OrgRow, VitalsStatus } from "@commitscape/data";

export type OrgStatus = VitalsStatus | "unread";

export type OrgShow = "all" | "active" | "quiet" | "other";

export type OrgSort =
  | "name"
  | "status"
  | "maintainers"
  | "bus"
  | "elephant"
  | "concentration"
  | "gone"
  | "commits"
  | "last";

export type OrgOrder = { show: OrgShow; sort: OrgSort; down: boolean };

export const ORG_SHOWS: readonly OrgShow[] = ["all", "active", "quiet", "other"];

export const ORG_SORTS: readonly OrgSort[] = [
  "name",
  "status",
  "maintainers",
  "bus",
  "elephant",
  "concentration",
  "gone",
  "commits",
  "last",
];

export const ORG_STATUS_WORDS: Record<OrgStatus, string> = {
  active: "Active",
  quiet: "Quiet",
  abandoned: "Abandoned",
  archived: "Archived",
  unread: "Not built",
};

export const ORG_SHOW_WORDS: Record<OrgShow, string> = {
  all: "All",
  active: "Active",
  quiet: "Quiet",
  other: "Other",
};

export const DEFAULT_ORDER: OrgOrder = { show: "all", sort: "commits", down: true };

const RANK: Record<OrgStatus, number> = {
  active: 4,
  quiet: 3,
  abandoned: 2,
  archived: 1,
  unread: 0,
};

/** A repository's Status in an Org: Archived when GitHub says so, else its Vitals' status, else Not read. */
export function orgStatusOf(row: OrgRow): OrgStatus {
  if (row.archived) return "archived";
  return row.vitals?.status ?? "unread";
}

/** Which filter a Status falls under: Active, Quiet, or the rest. */
export function showOf(status: OrgStatus): Exclude<OrgShow, "all"> {
  return status === "active" || status === "quiet" ? status : "other";
}

/** Commits in the last 90 days, when the repository has been read. */
export const commitsOf = (row: OrgRow): number | null => row.vitals?.trend.commits ?? null;

/** The last commit when the repository has been read, else GitHub's last push. */
export const lastOf = (row: OrgRow): number | null => row.vitals?.last_commit ?? row.pushed_at;

/** The share of the last year's changes to code files that the busiest 20% of them took, when the repository's Report has it. */
export const concentrationOf = (row: OrgRow): number | null =>
  (row.vitals as Partial<NonNullable<OrgRow["vitals"]>> | null)?.concentration?.share ?? null;

/** The share of code lines whose main owner is Gone, when the repository's Report has it and holds code. */
export function goneOf(row: OrgRow): number | null {
  const k = (row.vitals as Partial<NonNullable<OrgRow["vitals"]>> | null)?.knowledge;
  return k && k.lines > 0 ? k.gone_share : null;
}

function keyOf(row: OrgRow, sort: OrgSort): number | string | null {
  switch (sort) {
    case "name":
      return row.name.toLowerCase();
    case "status":
      return RANK[orgStatusOf(row)];
    case "maintainers":
      return row.vitals ? row.vitals.maintainers.length : null;
    case "bus":
      return row.vitals?.bus_factor ?? null;
    case "elephant":
      return row.elephant ?? null;
    case "concentration":
      return concentrationOf(row);
    case "gone":
      return goneOf(row);
    case "commits":
      return commitsOf(row);
    case "last":
      return lastOf(row);
  }
}

/** An Org's rows for one filter, sorted by a column; rows without a value for it go last either way, and ties go by name. */
export function orgRows(org: Org, order: OrgOrder): OrgRow[] {
  const shown =
    order.show === "all" ? org.rows : org.rows.filter((r) => showOf(orgStatusOf(r)) === order.show);
  const byName = (a: OrgRow, b: OrgRow) => a.name.localeCompare(b.name);
  return [...shown].sort((a, b) => {
    const x = keyOf(a, order.sort);
    const y = keyOf(b, order.sort);
    if (x === null || y === null) return x === y ? byName(a, b) : x === null ? 1 : -1;
    const by =
      typeof x === "string" && typeof y === "string"
        ? x.localeCompare(y)
        : (x as number) - (y as number);
    return by === 0 ? byName(a, b) : order.down ? -by : by;
  });
}

/** How many rows each filter shows. */
export function orgCounts(org: Org): Record<OrgShow, number> {
  const counts: Record<OrgShow, number> = { all: org.rows.length, active: 0, quiet: 0, other: 0 };
  for (const r of org.rows) counts[showOf(orgStatusOf(r))]++;
  return counts;
}

/** How many rows have each Status. */
export function statusCounts(org: Org): Record<OrgStatus, number> {
  const counts: Record<OrgStatus, number> = {
    active: 0,
    quiet: 0,
    abandoned: 0,
    archived: 0,
    unread: 0,
  };
  for (const r of org.rows) counts[orgStatusOf(r)]++;
  return counts;
}

/** The order an address's query asks for, with anything it does not name left at the default. */
export function orderOf(search: { show?: unknown; sort?: unknown; dir?: unknown }): OrgOrder {
  const show = ORG_SHOWS.includes(search.show as OrgShow)
    ? (search.show as OrgShow)
    : DEFAULT_ORDER.show;
  const sort = ORG_SORTS.includes(search.sort as OrgSort)
    ? (search.sort as OrgSort)
    : DEFAULT_ORDER.sort;
  const down =
    search.dir === "asc"
      ? false
      : search.dir === "desc"
        ? true
        : sort === "name"
          ? false
          : DEFAULT_ORDER.down;
  return { show, sort, down };
}

/** An order as an address's query, leaving out what is the default. */
export function searchOf(order: OrgOrder): {
  show?: OrgShow;
  sort?: OrgSort;
  dir?: "asc" | "desc";
} {
  const natural = order.sort === "name" ? false : true;
  return {
    show: order.show === DEFAULT_ORDER.show ? undefined : order.show,
    sort: order.sort === DEFAULT_ORDER.sort ? undefined : order.sort,
    dir: order.down === natural ? undefined : order.down ? "desc" : "asc",
  };
}
