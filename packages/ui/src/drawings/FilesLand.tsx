import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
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
  onActive?: (column: number | null) => void;
  onSelect?: (column: number) => void;
  still?: boolean;
  children?: ReactNode;
};

const FAR_MS = 480;

const change = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

function useSinking(target: Solid[]): Solid[] {
  const key = target.map((s) => Math.round(s.h * 10)).join();
  const was = useRef(target.map((s) => s.h));
  const [between, setBetween] = useState<number[] | null>(null);
  const latest = useRef(target);
  latest.current = target;
  useLayoutEffect(() => {
    const from = was.current;
    const to = latest.current.map((s) => s.h);
    was.current = to;
    if (from.length !== to.length || from.every((h, i) => h === to[i]) || prefersStill()) {
      setBetween(null);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / FAR_MS);
      const e = change(t);
      setBetween(t < 1 ? to.map((h, i) => from[i]! + (h - from[i]!) * e) : null);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    setBetween(from);
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [key]);
  return between?.length === target.length
    ? target.map((s, i) => ({ ...s, h: between[i]! }))
    : target;
}

const Layers = ({ layers }: { layers: readonly LandLayer[] }) => (
  <>
    {layers.map((l, i) => (
      <path
        key={i}
        d={l.d}
        fill={token(l.fill)}
        stroke={l.stroke ? token(l.stroke) : undefined}
        strokeWidth={l.strokeWidth}
        strokeOpacity={l.strokeOpacity}
      />
    ))}
  </>
);

const NAME_PX = { small: [6, 5.6], body: [7.6, 5.8] } as const;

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
    [props.land, files, aspect, options?.gap, options?.turn],
  );
  const view = fitLand(land, { width, height, top, bottom, rise, maxCell });
  const target = solidsOf(land, view, flat ? (i) => (flat(i, land) ? 0 : 1) : undefined);
  const solids = useSinking(target);
  const toneOf = (i: number): Tone => {
    const t = tone(i, land);
    return typeof t === "string" ? { fill: t } : t;
  };
  const layers = paintLand(land, solids, view, toneOf);
  const index = indexLand(land, solids);

  const [zoom, setZoom] = useState(still);
  const [active, setActive] = useActive(props.active, props.onActive);
  const here = active !== null && active >= 0 && active < land.columns.length ? active : null;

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

  const [per, size] = NAME_PX[nameSize];
  const labelled = land.islands.flatMap((_, island) => {
    const n = names?.(island, land);
    return n
      ? [{ island, n, width: n.name.length * per + (n.detail ? n.detail.length * size + 6 : 0) }]
      : [];
  });
  const places = placeNames(land, target, view, labelled, keep);
  const activeIsland = here === null ? -1 : land.columns[here]!.island;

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
                    ? "type-body-14-medium"
                    : "type-body-14"
              }
              fill={token(ink ? "text-primary" : "text-secondary")}
            >
              {n.name}
            </tspan>
            {n.detail ? (
              <tspan dx={6} className="type-label-12" fill={token(n.detailTone ?? "text-secondary")}>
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
          setActive(found < 0 ? null : found);
        }}
        onLeave={() => setActive(null)}
        onPick={() => here !== null && onSelect?.(here)}
        onKey={(key) => {
          if (!land.columns.length) return false;
          setActive(here === null ? land.columns.length - 1 : stepLand(solids, here, key));
          return true;
        }}
        onDrag={(dx, dy) => setZoom((z) => limit(z.k, z.x + dx, z.y + dy))}
        onZoom={onZoom}
      >
        {picture}
      </Drawing>
    </div>
  );
}
