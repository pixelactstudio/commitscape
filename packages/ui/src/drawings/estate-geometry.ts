import type { LandFile } from "./land";

export type Project = {
  name: string;
  lines: number;
  changes: number;
  owners: readonly string[];
  /** Said of its size in place of its lines. */
  size?: string;
  /** The bot that changes it, when nobody looks after it. */
  bot?: string;
};

const LINES_A_COLUMN = 1_000;

const share = (seed: string, i: number): number => {
  let h = 0x811c9dc5 ^ i;
  for (let k = 0; k < seed.length; k++) h = Math.imul(h ^ seed.charCodeAt(k), 0x01000193);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3ccd);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};

/** A column for every thousand lines of a project, taller the more often it changed, never all alike. */
export function estateFiles(projects: readonly Project[]): { files: LandFile[]; tallest: number } {
  let tallest = 1;
  const files = projects.flatMap((project, p) => {
    const count = Math.max(1, Math.round(project.lines / LINES_A_COLUMN));
    const weights = Array.from({ length: count }, (_, i) => {
      const r = share(project.name, i);
      return 0.35 + r * r * 2.6;
    });
    const total = weights.reduce((a, v) => a + v, 0);
    return weights.map((w, i) => {
      const height = (project.changes * 2 * w) / total;
      tallest = Math.max(tallest, height);
      return {
        id: `${project.name}/${String(i).padStart(5, "0")}`,
        folder: project.name,
        lines: height,
        born: p * 1_000_000 + i,
      };
    });
  });
  return { files, tallest };
}
