import { memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { grouped } from "../format";
import { Drawing, prefersStill, token, useActive, useMeasured } from "./drawing";
import { layoutLand, type Land, type LandFile, type LandOptions } from "./land";
import {
  fitLand,
  hitLand,
  indexLand,
  paintLand,
  placeNames,
  solidsOf,
  stepLand,
  topOf,
  type Box,
  type LandLayer,
  type Solid,
  type Tone,
} from "./land-view";

export type LandName = {
  name: string;
  detail?: string;
  quiet?: boolean;
  detailTone?: string;
  first?: boolean;
  must?: boolean;
};

export type FilesLandProps = {
  files: readonly LandFile[];
  layout?: LandOptions;
  land?: Land;
  label: string;
  width?: number;
  height: number;
  tone: (column: number, land: Land) => Tone | string;
  flat?: (column: number, land: Land) => boolean;
  describe: (column: number, land: Land) => { title: string; detail?: string };
  names?: (island: number, land: Land) => LandName | null;
  nameSize?: "small" | "body";
  keep?: readonly Box[];
  top?: number;
  bottom?: number;
  rise?: number;
  maxCell?: number;
  text?: ReactNode;
  active?: number | null;
  activeFolder?: string | null;
  onActive?: (files: readonly number[] | null) => void;
  onSelect?: (files: readonly number[]) => void;
  pins?: readonly { file: number; label: string }[];
  still?: boolean;
  /** The wheel and two fingers scroll the page: the land does not come closer. */
  fixed?: boolean;
  children?: ReactNode;
};

const FAR_MS = 480;

const change = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

const byName = (names: readonly string[], values: readonly number[]) =>
  new Map(names.map((name, i) => [name, values[i]!]));

function useSinking(stands: readonly number[], names: readonly string[]): readonly number[] {
  const key = stands.join();
  const was = useRef(byName(names, stands));
  const [between, setBetween] = useState<Map<string, number> | null>(null);
  const latest = useRef({ stands, names });
  latest.current = { stands, names };
  useLayoutEffect(() => {
    const { stands: to, names: now } = latest.current;
    const from = now.map((name, i) => was.current.get(name) ?? to[i]!);
    was.current = byName(now, to);
    if (from.every((k, i) => k === to[i]) || prefersStill()) {
      setBetween(null);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const step = (at: number) => {
      const t = Math.min(1, (at - start) / FAR_MS);
      const e = change(t);
      setBetween(
        t < 1
          ? byName(
              now,
              to.map((k, i) => from[i]! + (k - from[i]!) * e),
            )
          : null,
      );
      if (t < 1) frame = requestAnimationFrame(step);
    };
    setBetween(byName(now, from));
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [key]);
  return between ? names.map((name, i) => between.get(name) ?? stands[i]!) : stands;
}

const Layers = memo(function Layers({ layers }: { layers: readonly LandLayer[] }) {
  return (
    <>
      {layers.map((l, i) => (
        <path
          key={i}
          d={l.d}
          fill={l.fill ? token(l.fill) : "none"}
          stroke={l.stroke ? token(l.stroke) : undefined}
          strokeWidth={l.strokeWidth}
          strokeOpacity={l.strokeOpacity}
          opacity={l.opacity}
        />
      ))}
    </>
  );
});

const NAME_PX = { small: [6.4, 6.8], body: [7.8, 6.8] } as const;
const EVERY_NAME = 12;
const PIN = { height: 22, above: 44, char: 6.2, pad: 14 };

function pinPlaces(
  pins: readonly { file: number; label: string }[],
  columnOf: ReadonlyMap<number, number>,
  solids: readonly Solid[],
  width: number,
) {
  const boxes: Box[] = [];
  return pins.flatMap(({ file, label }) => {
    const column = columnOf.get(file);
    if (column === undefined) return [];
    const s = solids[column]!;
    const at = { x: s.x, y: s.y - s.h };
    const w = label.length * PIN.char + PIN.pad;
    const x = Math.max(4, Math.min(width - w - 4, at.x - w / 2));
    let y = Math.max(2, at.y - PIN.above);
    while (
      y > 2 &&
      boxes.some((b) => b[0] < x + w + 4 && b[2] > x - 4 && b[1] < y + 26 && b[3] > y - 4)
    )
      y -= 26;
    const box: Box = [x, y, x + w, y + PIN.height];
    boxes.push(box);
    return [{ label, at, box }];
  });
}

const still = { k: 1, x: 0, y: 0 };

/**
 * The repository as land: a column is a file, its height its lines, its tone what the caller says.
 * Folders are islands, and their names stand in the water. Point, hold or use the arrow keys for a
 * file; drag, wheel or two fingers come closer.
 */
export function FilesLand(props: FilesLandProps) {
  const {
    files,
    height,
    label,
    tone,
    flat,
    describe,
    names,
    nameSize = "body",
    keep,
    top = 8,
    bottom = 8,
    rise,
    maxCell,
    onSelect,
  } = props;
  const [ref, width] = useMeasured(props.width ?? 1200);
  const options = props.layout;
  const aspect = options?.aspect ?? width / Math.max(1, height - top - bottom);
  const land = useMemo(
    () => props.land ?? layoutLand(files, { ...options, aspect }),
    [props.land, files, aspect, options?.gap, options?.turn, options?.tallest],
  );
  const view = useMemo(
    () => fitLand(land, { width, height, top, bottom, rise, maxCell }),
    [land, width, height, top, bottom, rise, maxCell],
  );
  const ids = useMemo(
    () => land.columns.map((c) => files[c.files[0]!]?.id ?? String(c.files[0])),
    [land, files],
  );
  const stands = useMemo(() => land.columns.map((_, i) => (flat?.(i, land) ? 0 : 1)), [land, flat]);
  const shown = useSinking(stands, ids);
  const target = useMemo(() => solidsOf(land, view, (i) => stands[i]!), [land, view, stands]);
  const solids = useMemo(
    () => (shown === stands ? target : solidsOf(land, view, (i) => shown[i]!)),
    [land, view, shown, stands, target],
  );
  const layers = useMemo(
    () =>
      paintLand(land, solids, view, (i) => {
        const t = tone(i, land);
        return typeof t === "string" ? { fill: t } : t;
      }),
    [land, solids, view, tone],
  );
  const index = useMemo(() => indexLand(land, solids), [land, solids]);

  const columnOf = useMemo(() => {
    const out = new Map<number, number>();
    land.columns.forEach((c, i) => c.files.forEach((f) => out.set(f, i)));
    return out;
  }, [land]);
  const [zoom, setZoom] = useState(still);
  const { onActive } = props;
  const [active, setActive] = useActive(
    props.active,
    onActive && ((f) => onActive(f === null ? null : land.columns[columnOf.get(f)!]!.files)),
  );
  const here = active === null ? null : (columnOf.get(active) ?? null);
  const point = (column: number) => setActive(column < 0 ? null : land.columns[column]!.files[0]!);

  const limit = (k: number, x: number, y: number) => ({
    k,
    x: Math.min(0, Math.max(width * (1 - k), x)),
    y: Math.min(0, Math.max(height * (1 - k), y)),
  });
  const onZoom = (factor: number, px: number, py: number) =>
    setZoom((z) => {
      const k = Math.min(6, Math.max(1, z.k * factor));
      return limit(k, px - ((px - z.x) * k) / z.k, py - ((py - z.y) * k) / z.k);
    });

  const { labelled, places, pinned } = useMemo(() => {
    const [per, size] = NAME_PX[nameSize];
    const asked = land.islands.flatMap((_, island) => {
      const n = names?.(island, land);
      return n ? [{ island, n }] : [];
    });
    const every = asked.length <= EVERY_NAME;
    const named = asked.map(({ island, n }) => {
      const bare = n.name.length * per;
      return {
        island,
        n,
        width: bare + (n.detail ? n.detail.length * size + 6 : 0),
        brief: n.detail && (!n.detailTone || n.first) ? bare : undefined,
        first: n.first,
        must: n.must ?? every,
      };
    });
    const chips = pinPlaces(props.pins ?? [], columnOf, target, width);
    return {
      labelled: named,
      pinned: chips,
      places: placeNames(land, target, view, named, [...(keep ?? []), ...chips.map((p) => p.box)]),
    };
  }, [land, names, nameSize, props.pins, columnOf, target, width, view, keep]);
  const activeIsland =
    here === null
      ? land.islands.findIndex((i) => i.name === props.activeFolder)
      : land.columns[here]!.island;

  const tip =
    here === null || props.still
      ? null
      : {
          x: zoom.x + zoom.k * solids[here]!.x,
          y: zoom.y + zoom.k * (solids[here]!.y - solids[here]!.h),
          ...describe(here, land),
        };

  const picture = (
    <>
      <g transform={`translate(${zoom.x} ${zoom.y}) scale(${zoom.k})`}>
        <Layers layers={layers} />
        {here !== null && !props.still ? (
          <path
            d={topOf(solids[here]!, view.cell, 1.25)}
            fill="none"
            stroke={token("text-primary")}
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
      </g>
      {pinned.map((p) => {
        const [x, y, right] = p.box;
        const tx = (v: number) => zoom.x + zoom.k * v;
        const ty = (v: number) => zoom.y + zoom.k * v;
        return (
          <g key={p.label}>
            <path
              d={`M${tx(p.at.x)} ${ty(p.at.y)}V${ty(y + PIN.height)}`}
              stroke={token("surface-sheet")}
              strokeWidth={4}
            />
            <path
              d={`M${tx(p.at.x)} ${ty(p.at.y)}V${ty(y + PIN.height)}`}
              stroke={token("text-primary")}
              strokeWidth={1.25}
            />
            <circle
              cx={tx(p.at.x)}
              cy={ty(p.at.y)}
              r={3.5}
              fill={token("text-primary")}
              stroke={token("surface-sheet")}
              strokeWidth={1.5}
            />
            <rect
              x={tx(x)}
              y={ty(y)}
              width={right - x}
              height={PIN.height}
              rx={4}
              fill={token("surface-raised")}
              stroke={token("line-strong")}
            />
            <text
              x={tx(x) + (right - x) / 2}
              y={ty(y) + 15}
              textAnchor="middle"
              className="type-label-12-medium"
              fill={token("text-primary")}
            >
              {p.label}
            </text>
          </g>
        );
      })}
      {labelled.map(({ island, n }, i) => {
        const p = places[i]!;
        if (!p.clear && zoom.k < 1.8 && island !== activeIsland) return null;
        const ink = !n.quiet || island === activeIsland;
        return (
          <text
            key={n.name}
            x={zoom.x + zoom.k * p.x}
            y={zoom.y + zoom.k * p.y + 12}
            textAnchor="middle"
            paintOrder="stroke"
            stroke={token("surface-sheet")}
            strokeWidth={3}
            strokeLinejoin="round"
          >
            <tspan
              className={
                nameSize === "small"
                  ? "type-label-12-medium"
                  : ink
                    ? "type-body-14-medium max-sm:type-small-13-medium"
                    : "type-body-14 max-sm:type-small-13"
              }
              fill={token(ink ? "text-primary" : "text-secondary")}
            >
              {n.name}
            </tspan>
            {n.detail && !p.brief ? (
              <tspan
                dx={6}
                className="type-label-12"
                fill={token(n.detailTone ?? "text-secondary")}
              >
                {n.detail}
              </tspan>
            ) : null}
          </text>
        );
      })}
      {props.children}
    </>
  );

  const words = props.text ?? (
    <ul>
      {land.islands.map((island) => (
        <li key={island.name}>{`${island.name}: ${grouped(island.files)} files`}</li>
      ))}
    </ul>
  );

  if (props.still) {
    return (
      <div ref={ref} className="w-full">
        <svg viewBox={`0 0 ${width} ${height}`} width="100%" role="img" aria-label={label}>
          {picture}
        </svg>
      </div>
    );
  }

  return (
    <div ref={ref} className="w-full">
      <Drawing
        label={label}
        width={width}
        height={height}
        text={words}
        tip={tip}
        zoomed={zoom.k > 1}
        onPoint={(px, py) => {
          const found = hitLand(
            index,
            solids,
            view,
            (px - zoom.x) / zoom.k,
            (py - zoom.y) / zoom.k,
          );
          point(found);
        }}
        onLeave={() => setActive(null)}
        onPick={() => here !== null && onSelect?.(land.columns[here]!.files)}
        onKey={(key) => {
          if (!land.columns.length) return false;
          point(here === null ? land.columns.length - 1 : stepLand(solids, here, key));
          return true;
        }}
        onDrag={(dx, dy) => setZoom((z) => limit(z.k, z.x + dx, z.y + dy))}
        onZoom={props.fixed ? undefined : onZoom}
      >
        {picture}
      </Drawing>
    </div>
  );
}
