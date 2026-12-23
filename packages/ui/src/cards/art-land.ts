import { estateFiles } from "../drawings/estate-geometry";
import { layoutLand, type Land, type LandFile } from "../drawings/land";
import { fitLand, paintLand, solidsOf, type FitOptions } from "../drawings/land-view";
import { dayStep, yearFiles, yearIslands, type YearRepo } from "../drawings/year-islands";
import type { Palette, Token } from "./palette";
import { fill, group, path, stroke } from "./svg";

function painted(
  p: Palette,
  land: Land,
  fit: FitOptions,
  tone: (column: number) => Token,
  stand?: (column: number) => number,
): string {
  const view = fitLand(land, fit);
  const solids = solidsOf(land, view, stand);
  return paintLand(land, solids, view, (i) => ({ fill: tone(i) }))
    .map((layer) =>
      path(
        layer.d,
        [
          layer.fill ? fill(p, layer.fill as Token, layer.opacity) : "",
          layer.stroke
            ? stroke(p, layer.stroke as Token, layer.strokeWidth, layer.strokeOpacity)
            : "",
        ]
          .filter(Boolean)
          .join(" "),
      ),
    )
    .join("");
}

type Box = { x: number; y: number; width: number; height: number };

/** An island for each repository, a column for each day worked there. */
export function islandsArt(
  p: Palette,
  repos: readonly YearRepo[],
  o: Box & { cell?: number; rise?: number },
): string {
  const { files, tallest } = yearFiles(yearIslands(repos));
  if (!files.length) return "";
  const land = layoutLand(files, { aspect: o.width / o.height, turn: 2.2, tallest });
  return group(
    o.x,
    o.y,
    painted(
      p,
      land,
      { width: o.width, height: o.height, top: 8, bottom: 8, rise: o.rise, maxCell: o.cell ?? 13 },
      (i) => `data-amount-${dayStep(files[land.columns[i]!.files[0]!]!.lines, tallest)}` as Token,
    ),
  );
}

const MOST_PER_FOLDER = 150;

const MOST_LINES = 1_500_000;

const toneOf = (share: number): Token =>
  share >= 0.6
    ? "data-amount-7"
    : share >= 0.34
      ? "data-amount-6"
      : share >= 0.16
        ? "data-amount-4"
        : share > 0
          ? "data-amount-2"
          : "data-ground";

/** Every file as a column as tall as its lines, on the small lands' scale, and stronger the more often it was changed; the files past the longest stand by their folder's average. */
export function codeArt(
  p: Palette,
  o: Box & {
    files: readonly { path: string; lines: number; commits: number }[];
    rest: readonly { folder: string; files: number; lines: number; commits: number }[];
  },
): string {
  const top = (path: string) => (path.includes("/") ? path.slice(0, path.indexOf("/")) : "/");
  const commits: number[] = [];
  const files: LandFile[] = [
    ...o.files.map((file) => {
      commits.push(file.commits);
      return { id: file.path, folder: top(file.path), lines: file.lines };
    }),
    ...o.rest.flatMap((r) =>
      Array.from({ length: Math.min(MOST_PER_FOLDER, r.files) }, (_, i) => {
        commits.push(r.files ? r.commits / r.files : 0);
        return {
          id: `${r.folder}/~${String(i).padStart(4, "0")}`,
          folder: r.folder.replace(/\/$/, "") || "/",
          lines: r.files ? r.lines / r.files : 0,
          born: 1,
        };
      }),
    ),
  ];
  if (!files.length) return "";
  const sorted = [...commits].sort((a, b) => a - b);
  const high = Math.max(1, sorted[Math.floor(sorted.length * 0.98)] ?? 1);
  const land = layoutLand(files, { aspect: o.width / o.height });
  const changed = (column: number) => {
    const of = land.columns[column]!.files;
    return of.reduce((a, f) => a + commits[f]!, 0) / Math.max(1, of.length);
  };
  return group(
    o.x,
    o.y,
    painted(p, land, { width: o.width, height: o.height, top: 10, bottom: 10, maxCell: 6 }, (i) =>
      toneOf(changed(i) / high),
    ),
  );
}

/** An island for each project, as large as its code; flat where nobody looks after it. */
export function projectsArt(
  p: Palette,
  o: Box & {
    projects: readonly { name: string; lines: number; changes: number; keepers: number }[];
  },
): string {
  const scale = Math.min(
    1,
    MOST_LINES /
      Math.max(
        1,
        o.projects.reduce((n, q) => n + q.lines, 0),
      ),
  );
  const projects = o.projects.map((project) => ({
    name: project.name,
    lines: Math.max(1, project.lines * scale),
    changes: project.changes,
    owners: Array<string>(project.keepers).fill(""),
  }));
  const { files, tallest } = estateFiles(projects);
  if (!files.length) return "";
  const rank = new Map<string, number>();
  const place = new Map(o.projects.map((project, i) => [project.name, i * 1_000_000]));
  const centred = [...files]
    .sort((a, b) => b.lines - a.lines)
    .map((file) => {
      const born = rank.get(file.folder) ?? 0;
      rank.set(file.folder, born + 1);
      return { ...file, born: place.get(file.folder)! + born };
    });
  const land = layoutLand(centred, { aspect: o.width / o.height, tallest });
  const heights = land.columns.map((c) => c.lines).sort((a, b) => a - b);
  const above = (q: number) => heights[Math.floor(q * (heights.length - 1))] ?? 0;
  const [most, much, some] = [above(0.92), above(0.8), above(0.6)];
  const keepers = new Map(o.projects.map((project) => [project.name, project.keepers]));
  const of = (column: number) => keepers.get(land.islands[land.columns[column]!.island]!.name) ?? 0;
  return group(
    o.x,
    o.y,
    painted(
      p,
      land,
      { width: o.width, height: o.height, top: 10, bottom: 10, rise: 18, maxCell: 7 },
      (i) => {
        const value = land.columns[i]!.lines;
        if (of(i) === 0) return "data-ground";
        if (value >= most) return "data-amount-7";
        if (value >= much) return "data-amount-6";
        return value >= some ? "data-amount-4" : "data-amount-2";
      },
      (i) => (of(i) === 0 ? 0 : 1),
    ),
  );
}
