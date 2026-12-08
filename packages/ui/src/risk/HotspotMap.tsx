import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import type { MapBlock, MapLevel, Params } from "@commitscape/data";
import { Legend, TableView, type Swatch } from "../charts/common";
import { useLazyData } from "../data";
import { compact, many } from "../format";
import { Panel } from "../kit/layout";
import { cellsOf, NARROW, WIDE } from "../reading/cells";
import { Treemap } from "../reading/treemap";
import { ramp } from "../theme";
import { percent, STATE_COLOUR, STATE_WORDS } from "./charts";

export type Lens = "hotspot" | "complexity" | "owner";

const LENSES: [Lens, string][] = [
  ["hotspot", "Hotspots"],
  ["complexity", "Complexity"],
  ["owner", "Owner state"],
];

export function lensOf(text: string | undefined): Lens {
  return LENSES.find(([l]) => l === text)?.[0] ?? "hotspot";
}

const DENSITY = [0.01, 0.03, 0.08];

const step = (v: number, bounds: number[]) => 1 + bounds.filter((b) => v >= b).length;

const perLine = (b: MapBlock) => (b.lines > 0 ? b.complexity / b.lines : 0);

function quartiles(values: number[]): number[] {
  const sorted = values.filter((v) => v > 0).sort((a, b) => a - b);
  if (sorted.length === 0) return [Infinity, Infinity, Infinity];
  return [0.25, 0.5, 0.75].map((q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? Infinity);
}

/** The whole repository as blocks sized by lines, coloured by the lens the viewer picks: where the Hotspots are, how complex the code is, or whether the person who changes it most is still around. */
export function HotspotMap({ asked, lens, onLens, span, onFolder }: { asked: Params; lens: Lens; onLens: (l: Lens) => void; span: string; onFolder: (path: string) => void }) {
  const map = useLazyData<MapLevel>("/api/map", { window: asked.window, from: asked.from, to: asked.to });
  const level = map.data;
  const leaves = level ? cellsOf(level.children, WIDE.w, WIDE.h).filter((c) => c.role === "leaf") : [];
  const bounds = quartiles(leaves.map((c) => perLine(c.block)));
  const fill = (b: MapBlock) => {
    if (lens === "owner") return b.owner_state ? STATE_COLOUR[b.owner_state] : "var(--empty)";
    if (lens === "complexity") return b.complexity > 0 ? ramp("blue", step(perLine(b), bounds)) : "var(--empty)";
    if (b.hotspots === 0) return "var(--empty)";
    return b.file ? "var(--orange-3)" : ramp("orange", step(b.hotspots / Math.max(1, b.files), DENSITY));
  };
  const legend: Swatch[] =
    lens === "owner"
      ? [...(["active", "quiet", "gone"] as const).map((s) => ({ label: STATE_WORDS[s], colour: STATE_COLOUR[s] })), { label: `No commits ${span}`, colour: "var(--empty)" }]
      : lens === "complexity"
        ? [{ label: "No code", colour: "var(--empty)" }, ...[1, 2, 3, 4].map((k) => ({ label: k === 1 ? `under ${(bounds[0] ?? 0).toFixed(2)} indent levels a line` : `${(bounds[k - 2] ?? 0).toFixed(2)} or more`, colour: ramp("blue", k) }))]
        : [
            { label: "No Hotspot", colour: "var(--empty)" },
            { label: "Under 1% of files are Hotspots", colour: ramp("orange", 1) },
            { label: "1–3%", colour: ramp("orange", 2) },
            { label: "3–8%", colour: ramp("orange", 3) },
            { label: "8% or more, or a Hotspot file", colour: ramp("orange", 4) },
          ];
  const label = "The repository at HEAD, each block sized by its lines";
  const more = (b: MapBlock) => (
    <>
      <div>{b.file ? (b.hotspots > 0 ? "a Hotspot" : "not a Hotspot") : `${many(b.hotspots, "Hotspot", "Hotspots")} (${percent(b.hotspots / Math.max(1, b.files))} of its files)`}</div>
      {b.complexity > 0 && <div>complexity {compact(b.complexity)} ({perLine(b).toFixed(2)} a line)</div>}
      {b.owner_state && <div>its top committer is {STATE_WORDS[b.owner_state]}</div>}
    </>
  );
  return (
    <Panel
      title="Hotspot map"
      description={`Every folder and file at HEAD sized by lines; Hotspots and owners ${span}, complexity at HEAD`}
      actions={
        <SegmentedControl label="Colour the map by" size="sm" value={lens} onChange={(v) => onLens(v as Lens)}>
          {LENSES.map(([value, words]) => (
            <SegmentedControlItem key={value} value={value} label={words} />
          ))}
        </SegmentedControl>
      }
    >
      {map.error ? (
        <p className="m-0 type-caption">{map.error}</p>
      ) : !level ? (
        <Skeleton height={320} />
      ) : (
        <div className="flex min-w-0 flex-col gap-3">
          <Legend items={legend} />
          <Treemap cells={cellsOf(level.children, WIDE.w, WIDE.h)} size={WIDE} className="hidden md:block" fill={fill} chosen={null} coupled={[]} label={label} onPick={(b) => onFolder(b.file ? b.path.slice(0, b.path.lastIndexOf("/") + 1) : b.path)} more={more} />
          <Treemap cells={cellsOf(level.children, NARROW.w, NARROW.h)} size={NARROW} className="md:hidden" fill={fill} chosen={null} coupled={[]} label={label} onPick={(b) => onFolder(b.file ? b.path.slice(0, b.path.lastIndexOf("/") + 1) : b.path)} more={more} />
          <TableView
            title={label}
            head={["Path", "Lines", "Files", "Hotspots", "Complexity", "Top committer", "State"]}
            rows={level.children.map((b) => [b.path, b.lines, b.files, b.hotspots, b.complexity, b.owner?.name ?? "—", b.owner_state ? STATE_WORDS[b.owner_state] : "—"])}
          />
        </div>
      )}
    </Panel>
  );
}
