import { grouped } from "../format";
import type { ColumnFacts, Laid, Scene } from "./engine";
import { agoWords, splitPath } from "./words";

export type Pointed = { rank: number; island: number; x: number; y: number; keys: boolean };

const WIDTH = 264;
const HIGH = 172;

const some = (n: number, one: string) => `${grouped(n)} ${n === 1 ? one : `${one}s`}`;

/** What is under the pointer, in lines: its name, what it has, and what a press does. */
export function pointedLines(
  laid: Laid,
  scene: Scene,
  p: Pick<Pointed, "rank" | "island">,
  column: ColumnFacts | null,
  owner: string | null,
  span: string,
  asOf: number,
  touch = false,
): { title: string; lines: string[]; does: string } | null {
  const q = laid.level.islands[p.island];
  const has = scene.islands[p.island];
  if (!q || !has) return null;
  const press = touch ? "Touch" : "Click";
  const single = q.kind === "files" && q.per === 1;
  const lines: string[] = [];
  if (p.rank >= 0 && scene.there[p.rank]) {
    const n = laid.level.size[p.rank] as number;
    const long = Math.round(scene.lines[p.rank] as number);
    const commits = scene.commits[p.rank] as number;
    if (n === 1 && column && !single) lines.push(column.path.slice(q.path ? q.path.length + 1 : 0));
    if (n > 1)
      lines.push(`Here ${n} files${column?.path ? ` in ${splitPath(column.path)[1]}` : ""}`);
    lines.push(
      n === 1 ? some(long, "line") : `About ${some(long, "line")} each`,
      `${some(commits, "commit")} ${span}`,
      `Last changed ${agoWords(scene.touched[p.rank] as number, asOf)}`,
    );
    if (owner) lines.push(owner);
    if (single)
      return { title: column?.name ?? "A file", lines, does: `${press} to see more of it` };
  } else {
    lines.push(`${some(has.commits, "commit")} ${span}`);
    if (q.aside) lines.push("Came in bulk; nobody here keeps it");
  }
  return {
    title: `${q.name}, ${some(has.files, "file")}`,
    lines,
    does: laid.level.islands.length > 1 || q.kind === "folder" ? `${press} to go into it` : "",
  };
}

/** The words beside the pointer. */
export function Tip({
  at,
  said,
  width,
  height,
}: {
  at: Pointed;
  said: { title: string; lines: string[]; does: string };
  width: number;
  height: number;
}) {
  const left = at.x + 18 + WIDTH > width ? at.x - 18 - WIDTH : at.x + 18;
  const top = Math.max(8, Math.min(height - HIGH - 8, at.y + 14));
  return (
    <div
      aria-hidden
      data-tip
      className="pointer-events-none absolute top-0 left-0 z-20 flex flex-col gap-0.5 rounded-md border border-line-strong bg-surface-raised px-3 py-2 shadow-pop"
      style={{ width: WIDTH, transform: `translate(${Math.max(8, left)}px, ${top}px)` }}
    >
      <span className="truncate type-body-14-medium text-primary">{said.title}</span>
      {said.lines.map((l, i) => (
        <span key={i} className="truncate type-small-13 text-secondary">
          {l}
        </span>
      ))}
      {said.does && <span className="mt-1 type-small-13-medium text-primary">{said.does}</span>}
    </div>
  );
}
