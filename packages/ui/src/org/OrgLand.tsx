import { useMemo, useRef } from "react";
import { Estate } from "../drawings";
import { grouped } from "../format";
import { sizeWords, type OrgProject } from "./model";

export const LAND_AT_MOST = 40;
export const LAND_NAMED = 10;
const FEWEST = 2;
const MOST = 24;
const MIDDLE = 8;
const MOSTLY = 0.6;

export type LandProject = {
  name: string;
  sizeKb: number | null;
  columns: number;
  changes: number;
  keepers: readonly string[];
  bot: string | null;
};

export type OrgLandProps = {
  projects: readonly LandProject[];
  label: string;
  height: number;
  width?: number;
  onlyNobody?: boolean;
  named?: ReadonlySet<string>;
  bare?: boolean;
  onSelect?: (name: string) => void;
};

/** How many columns each island has, from the sizes of the projects drawn together: the smallest has two and the largest twenty-four, the rest between them by the size's logarithm, so a few giants do not flatten the rest and a field of equals still differs a little. A size not known counts as the smallest. */
export function columnsFor(sizes: readonly (number | null)[]): number[] {
  const logs = sizes.map((s) => (s === null ? null : Math.log10(1 + s)));
  const known = logs.filter((l): l is number => l !== null);
  const low = Math.min(...known);
  const high = Math.max(...known);
  return logs.map((l) =>
    l === null
      ? FEWEST
      : high === low
        ? MIDDLE
        : Math.round(FEWEST + (MOST - FEWEST) * ((l - low) / (high - low)) ** 0.85),
  );
}

const sizeOf = (p: OrgProject): number | null =>
  p.sizeKb ?? (p.lines === null ? null : p.lines / 20);

export type Land = {
  shown: LandProject[];
  left: { nobody: number; some: number };
  /** The projects that carry a name on the land: the largest, when there are too many to name each. */
  named: string[];
  /** The one state most of the islands share, when there is one. */
  shared: "nobody" | null;
};

/** The projects an island each is drawn for: the busiest of the last twelve months first, at most forty, how many of the others somebody looks after, which islands are named, and whether most of them share one state. */
export function landOf(projects: readonly OrgProject[]): Land {
  const live = projects.filter((p) => !p.archived && p.keepers !== null);
  const ordered = [...live].sort(
    (a, b) =>
      (b.commits ?? 0) - (a.commits ?? 0) ||
      (sizeOf(b) ?? 0) - (sizeOf(a) ?? 0) ||
      a.name.localeCompare(b.name),
  );
  const rest = ordered.slice(LAND_AT_MOST);
  const drawn = ordered.slice(0, LAND_AT_MOST);
  const columns = columnsFor(drawn.map(sizeOf));
  const shown = drawn.map((p, i) => ({
    name: p.name,
    sizeKb: p.sizeKb,
    columns: columns[i]!,
    changes: p.commits ?? 0,
    keepers: (p.keepers ?? []).map((k) => k.name),
    bot: p.bot,
  }));
  const nobody = shown.filter((p) => p.keepers.length === 0).length;
  const named =
    shown.length <= LAND_NAMED + 4
      ? shown.map((p) => p.name)
      : [...shown]
          .sort((a, b) => b.columns - a.columns || b.changes - a.changes)
          .slice(0, LAND_NAMED)
          .map((p) => p.name);
  return {
    shown,
    left: {
      nobody: rest.filter((p) => p.keepers!.length === 0).length,
      some: rest.filter((p) => p.keepers!.length > 0).length,
    },
    named,
    shared: shown.length > 4 && nobody / shown.length >= MOSTLY ? "nobody" : null,
  };
}

function landKey(projects: readonly OrgProject[]): string {
  return projects
    .map((p) =>
      [p.name, p.archived, p.sizeKb, p.lines, p.commits, p.keepers?.map((k) => k.name).join("|"), p.bot].join(
        ":",
      ),
    )
    .join(",");
}

/** The land of a list of projects, kept as it was while nothing the land is drawn from has changed, so a list read again does not draw it again. */
export function useLand(projects: readonly OrgProject[]): Land {
  const key = landKey(projects);
  const kept = useRef<{ key: string; land: Land } | null>(null);
  if (kept.current?.key !== key) kept.current = { key, land: landOf(projects) };
  return kept.current.land;
}

/** What stands for the rest of an account's projects when only forty islands fit, in words. */
export function leftWords(left: { nobody: number; some: number }): string | null {
  const total = left.nobody + left.some;
  if (total === 0) return null;
  return `${grouped(total)} quieter ${total === 1 ? "project is" : "projects are"} not drawn: ${grouped(left.some)} with somebody looking after ${left.some === 1 ? "it" : "them"}, ${grouped(left.nobody)} with nobody.`;
}

/** What is said once under the land when most of its islands share a state. */
export function sharedWords(land: Land): string | null {
  if (!land.shared) return null;
  const n = land.shown.filter((p) => p.keepers.length === 0).length;
  return `${grouped(n)} of the ${grouped(land.shown.length)} islands drawn have nobody looking after them: flat and red.`;
}

/** Every project of an account as an island, from plain data: as large as its size relative to the others drawn with it, with a floor and a ceiling, and as high as the changes of the last twelve months, on a scale that does not let one busy project flatten the others. Nobody looking after it lies flat. */
export function OrgLand({
  projects,
  label,
  height,
  width,
  onlyNobody,
  named,
  bare,
  onSelect,
}: OrgLandProps) {
  const drawn = useMemo(() => {
    const busiest = Math.log1p(Math.max(1, ...projects.map((p) => p.changes)));
    return projects.map((p) => {
      const high = 0.4 + (3.6 * Math.log1p(p.changes)) / busiest;
      return {
        name: p.name,
        lines: p.columns * 1_000,
        changes: (high * p.columns) / 2,
        owners: p.keepers,
        bot: p.bot ?? undefined,
        size: p.sizeKb === null ? undefined : `${sizeWords(p.sizeKb)} on GitHub`,
      };
    });
  }, [projects]);
  return (
    <Estate
      projects={drawn}
      height={height}
      width={width}
      label={label}
      onlyNobody={onlyNobody}
      named={named}
      bare={bare}
      maxCell={projects.length <= 12 ? 18 : projects.length <= 24 ? 14 : 10}
      onSelect={onSelect}
    />
  );
}
