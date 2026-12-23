import { useCallback, useMemo, useRef } from "react";
import { grouped, many } from "../format";
import { LandScene, type SceneName } from "../lands/LandScene";
import type { ColumnLook } from "../lands/paint";
import { sizeWords, type OrgProject } from "./model";

export const LAND_AT_MOST = 40;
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
  id: string;
  projects: readonly LandProject[];
  label: string;
  height: number;
  bare?: boolean;
  /** A phone: only the first islands to be named keep room for it, so that the others stay large enough to touch. */
  close?: boolean;
  onSelect?: (name: string) => void;
  className?: string;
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
  /** The one state most of the islands share, when there is one. */
  shared: "nobody" | null;
};

/** The projects an island each is drawn for: the busiest of the last twelve months first, at most forty, how many of the others somebody looks after, and whether most of them share one state. */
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
  return {
    shown,
    left: {
      nobody: rest.filter((p) => p.keepers!.length === 0).length,
      some: rest.filter((p) => p.keepers!.length > 0).length,
    },
    shared: shown.length > 4 && nobody / shown.length >= MOSTLY ? "nobody" : null,
  };
}

function landKey(projects: readonly OrgProject[]): string {
  return projects
    .map((p) =>
      [
        p.name,
        p.archived,
        p.sizeKb,
        p.lines,
        p.commits,
        p.keepers?.map((k) => k.name).join("|"),
        p.bot,
      ].join(":"),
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

const COLUMNS = 620;
const WIDER_AT_MOST = 5;
const LOWEST_HILL = 0.05;
const LEAST_RISE = 2.6;
const FEW = 14;
const ROOM_LETTERS = 12;
const NAMED_CLOSE = 10;

/** The projects in the order their islands get a name: those nobody looks after, then the largest. */
export const firstNamed = (projects: readonly LandProject[]): LandProject[] =>
  [...projects].sort(
    (a, b) =>
      Number(a.keepers.length > 0) - Number(b.keepers.length > 0) ||
      b.columns - a.columns ||
      b.changes - a.changes,
  );

const keepersOf = ({ keepers }: LandProject): string =>
  keepers.length === 0
    ? "Nobody looks after it"
    : keepers.length === 1
      ? `Only ${keepers[0]!} looks after it`
      : `${keepers[0]!} and ${many(keepers.length - 1, "other", "others")} look after it`;

/** Every project of an account as an island, from plain data: as large as its size relative to the others drawn with it, with a floor and a ceiling, and as high as the changes of the last twelve months, on a scale that does not let one busy project flatten the others, highest in the middle. Nobody looking after it lies flat. */
export function OrgLand({
  id,
  projects,
  label,
  height,
  bare,
  close,
  onSelect,
  className,
}: OrgLandProps) {
  const { land, of } = useMemo(() => {
    const busiest = Math.max(1, ...projects.map((p) => p.changes));
    const asked = projects.reduce((n, p) => n + p.columns, 0);
    const wider = Math.max(1, Math.min(WIDER_AT_MOST, COLUMNS / Math.max(1, asked)));
    const roomy = new Set(close ? firstNamed(projects).slice(0, NAMED_CLOSE) : projects);
    const columns = projects.flatMap((p, island) => {
      const high = LOWEST_HILL + (1 - LOWEST_HILL) * Math.sqrt(p.changes / busiest);
      const n = Math.round(p.columns * wider);
      return Array.from({ length: n }, (_, i) => ({
        island,
        lines: 1000 * high * (1 - Math.sqrt(i / n)) ** 2,
      }));
    });
    return {
      of: columns.map((c) => c.island),
      land: {
        islands: projects.map((p) => ({
          id: p.name,
          letters: roomy.has(p)
            ? projects.length > FEW
              ? Math.min(p.name.length, ROOM_LETTERS)
              : p.name.length + 9
            : 0,
        })),
        columns,
        rise: Math.max(LEAST_RISE, Math.sqrt(columns.length / projects.length)),
      },
    };
  }, [projects, close]);
  const look = useCallback(
    (i: number): ColumnLook => {
      const n = projects[of[i]!]!.keepers.length;
      return n === 0
        ? { tone: "status-act", flat: true }
        : { tone: n === 1 ? "data-quiet" : "data-amount-5" };
    },
    [projects, of],
  );
  const name = useCallback(
    (i: number): SceneName | null => {
      const { name: title, keepers } = projects[i]!;
      const n = keepers.length;
      return {
        name: title,
        detail: bare || n > 1 ? undefined : n ? `only ${keepers[0]!.split(" ")[0]}` : "nobody",
        tone: n ? undefined : "text-act",
        quiet: n > 1,
      };
    },
    [projects, bare],
  );
  return (
    <LandScene
      id={id}
      label={label}
      height={height}
      land={land}
      look={look}
      name={name}
      whole
      say={(_, i) => {
        const p = projects[i]!;
        return {
          title: p.name,
          lines: [
            `${many(p.changes, "change", "changes")} in 12 months`,
            ...(p.sizeKb === null ? [] : [`${sizeWords(p.sizeKb)} on GitHub`]),
            keepersOf(p),
          ],
          does: onSelect ? "Click to open it" : undefined,
        };
      }}
      onPick={onSelect && ((_, i) => onSelect(projects[i]!.name))}
      className={className}
      text={
        <ul>
          {projects.map((p) => (
            <li key={p.name}>{`${p.name}: ${keepersOf(p)}`}</li>
          ))}
        </ul>
      }
    />
  );
}
