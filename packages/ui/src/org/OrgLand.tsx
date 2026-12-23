import { useMemo, useRef } from "react";
import { Estate } from "../drawings";
import { grouped } from "../format";
import { sizeWords, type OrgProject } from "./model";

export const LAND_AT_MOST = 40;
const FEWEST = 2;
const MOST = 24;

export type LandProject = {
  name: string;
  sizeKb: number | null;
  lines: number | null;
  changes: number;
  keepers: readonly string[];
};

export type OrgLandProps = {
  projects: readonly LandProject[];
  label: string;
  height: number;
  width?: number;
  onlyNobody?: boolean;
  onSelect?: (name: string) => void;
};

/** How many columns an island has: one more for every tenfold of its size, never fewer than two or more than twenty-four, so a giant does not hide the rest. */
export function columnsOf(p: Pick<LandProject, "sizeKb" | "lines">): number {
  const kb = p.sizeKb ?? (p.lines === null ? null : p.lines / 20);
  if (kb === null) return FEWEST;
  return Math.min(MOST, Math.max(FEWEST, Math.round(1.5 + 3 * Math.log10(1 + kb / 50))));
}

/** The projects an island each is drawn for: the busiest of the last twelve months first, at most forty, and how many of the others somebody looks after. */
export function landOf(projects: readonly OrgProject[]): {
  shown: LandProject[];
  left: { nobody: number; some: number };
} {
  const live = projects.filter((p) => !p.archived && p.keepers !== null);
  const ordered = [...live].sort(
    (a, b) =>
      (b.commits ?? 0) - (a.commits ?? 0) ||
      (b.sizeKb ?? 0) - (a.sizeKb ?? 0) ||
      a.name.localeCompare(b.name),
  );
  const rest = ordered.slice(LAND_AT_MOST);
  return {
    shown: ordered.slice(0, LAND_AT_MOST).map((p) => ({
      name: p.name,
      sizeKb: p.sizeKb,
      lines: p.lines,
      changes: p.commits ?? 0,
      keepers: (p.keepers ?? []).map((k) => k.name),
    })),
    left: {
      nobody: rest.filter((p) => p.keepers!.length === 0).length,
      some: rest.filter((p) => p.keepers!.length > 0).length,
    },
  };
}

function landKey(projects: readonly OrgProject[]): string {
  return projects
    .map((p) =>
      [p.name, p.archived, p.sizeKb, p.lines, p.commits, p.keepers?.map((k) => k.name).join("|")].join(
        ":",
      ),
    )
    .join(",");
}

/** The land of a list of projects, kept as it was while nothing the land is drawn from has changed, so a list read again does not draw it again. */
export function useLand(projects: readonly OrgProject[]): ReturnType<typeof landOf> {
  const key = landKey(projects);
  const kept = useRef<{ key: string; land: ReturnType<typeof landOf> } | null>(null);
  if (kept.current?.key !== key) kept.current = { key, land: landOf(projects) };
  return kept.current.land;
}

/** What stands for the rest of an account's projects when only forty islands fit, in words. */
export function leftWords(left: { nobody: number; some: number }): string | null {
  const total = left.nobody + left.some;
  if (total === 0) return null;
  return `${grouped(total)} quieter ${total === 1 ? "project is" : "projects are"} not drawn: ${grouped(left.some)} with somebody looking after ${left.some === 1 ? "it" : "them"}, ${grouped(left.nobody)} with nobody.`;
}

/** Every project of an account as an island, from plain data: as large as its size, with a floor and a ceiling, and as high as the changes of the last twelve months, on a scale that does not let one busy project flatten the others. Nobody looking after it lies flat. */
export function OrgLand({ projects, label, height, width, onlyNobody, onSelect }: OrgLandProps) {
  const drawn = useMemo(() => {
    const busiest = Math.log1p(Math.max(1, ...projects.map((p) => p.changes)));
    return projects.map((p) => {
      const columns = columnsOf(p);
      const high = 0.4 + (3.6 * Math.log1p(p.changes)) / busiest;
      return {
        name: p.name,
        lines: columns * 1_000,
        changes: (high * columns) / 2,
        owners: p.keepers,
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
      maxCell={projects.length <= 12 ? 18 : projects.length <= 24 ? 14 : 10}
      onSelect={onSelect}
    />
  );
}
