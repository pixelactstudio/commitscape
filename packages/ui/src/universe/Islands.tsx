import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Maximize, Minus, MousePointerClick, Plus } from "lucide-react";
import { cellKey, hexAt } from "@commitscape/data/universe";
import { Button } from "../sheet/controls";
import type { Summary } from "./protocol";

export type Focus = { folder: number; path: string; name: string; from: number; to: number };

export type Paint = { rows: string[]; ink: string; ink2: string; ink4: string; surface: string };

export type IslandsProps = {
  summary: Summary;
  week: number;
  row: (rank: number) => number;
  paint: Paint;
  month: [number, number] | null;
  focus: Focus | null;
  only: number | null;
  hovered: number | null;
  playing: boolean;
  onHover: (rank: number | null, x: number, y: number) => void;
  onOpen: (rank: number) => void;
  onFolder: (folder: number | null) => void;
};

type View = { x: number; z: number; scale: number };
type Box = { minX: number; maxX: number; minZ: number; maxZ: number };
type Label = { folder: number; name: string; x: number; z: number; born: number };

const PAD = { top: 52, right: 32, bottom: 76, left: 32 };
const MAX_SCALE = 28;

function boxOf(s: Summary, from: number, to: number): Box {
  const b = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (let i = from; i < to; i++) {
    const x = s.x[i] as number;
    const z = s.z[i] as number;
    if (x < b.minX) b.minX = x;
    if (x > b.maxX) b.maxX = x;
    if (z < b.minZ) b.minZ = z;
    if (z > b.maxZ) b.maxZ = z;
  }
  return b.minX <= b.maxX ? b : { minX: -1, maxX: 1, minZ: -1, maxZ: 1 };
}

function fit(b: Box, w: number, h: number): View {
  const sw = Math.max(60, w - PAD.left - PAD.right);
  const sh = Math.max(60, h - PAD.top - PAD.bottom);
  const scale = Math.min(MAX_SCALE, sw / (b.maxX - b.minX + 2), sh / (b.maxZ - b.minZ + 2));
  return {
    x: (b.minX + b.maxX) / 2 - (PAD.left - PAD.right) / 2 / scale,
    z: (b.minZ + b.maxZ) / 2 - (PAD.top - PAD.bottom) / 2 / scale,
    scale,
  };
}

function hexPath(p: Path2D, x: number, y: number, r: number): void {
  const w = (Math.sqrt(3) * r) / 2;
  p.moveTo(x, y - r);
  p.lineTo(x + w, y - r / 2);
  p.lineTo(x + w, y + r / 2);
  p.lineTo(x, y + r);
  p.lineTo(x - w, y + r / 2);
  p.lineTo(x - w, y - r / 2);
  p.closePath();
}

function labelsOf(s: Summary, keep: (r: Summary["regions"][number]) => boolean): Label[] {
  return s.regions.filter(keep).map((r) => {
    const b = boxOf(s, r.from, r.to);
    let born = Infinity;
    for (let i = r.from; i < r.to; i++) born = Math.min(born, s.born[i] as number);
    return { folder: r.folder, name: r.name, x: (b.minX + b.maxX) / 2, z: b.minZ, born };
  });
}

/** The island map: one hex a file at the place it keeps for the whole history, each top-level folder an island with its oldest files in the middle, coloured by the lens's key; deleted files stay as dotted foundations. Drag to move, scroll or the corner buttons to zoom, click a hex to open its file, a folder's name to zoom to it. */
export function Islands(p: IslandsProps) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View | null>(null);
  const latest = useRef(p);
  const viewRef = useRef(view);
  const index = useMemo(() => {
    const m = new Map<number, number>();
    for (let i = 0; i < p.summary.count; i++) {
      const [q, r] = hexAt(p.summary.x[i] as number, p.summary.z[i] as number);
      m.set(cellKey(q, r), i);
    }
    return m;
  }, [p.summary]);
  const islands = useMemo(() => labelsOf(p.summary, (r) => r.island), [p.summary]);
  const focusRegion = p.focus;
  const inside = useMemo(() => {
    if (!focusRegion) return [];
    const depth = p.summary.regions.find((r) => r.folder === focusRegion.folder)?.depth ?? 0;
    return labelsOf(
      p.summary,
      (r) =>
        r.depth === depth + 1 &&
        r.from >= focusRegion.from &&
        r.to <= focusRegion.to &&
        r.to - r.from >= Math.max(3, (focusRegion.to - focusRegion.from) * 0.04),
    ).map((l) => {
      const region = p.summary.regions.find((r) => r.folder === l.folder);
      if (!region) return l;
      let x = 0;
      let z = 0;
      for (let i = region.from; i < region.to; i++) {
        x += p.summary.x[i] as number;
        z += p.summary.z[i] as number;
      }
      const n = Math.max(1, region.to - region.from);
      return { ...l, x: x / n, z: z / n };
    });
  }, [p.summary, focusRegion]);

  useLayoutEffect(() => {
    latest.current = p;
    viewRef.current = view;
  });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const home = useMemo(() => {
    if (!size.w) return null;
    const s = p.summary;
    const b = focusRegion ? boxOf(s, focusRegion.from, focusRegion.to) : s.bounds;
    return fit(b, size.w, size.h);
  }, [size, p.summary, focusRegion]);

  useEffect(() => {
    if (!home) return;
    const from = viewRef.current;
    if (!from || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setView(home);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / 320);
      const e = 1 - (1 - k) ** 3;
      setView({
        x: from.x + (home.x - from.x) * e,
        z: from.z + (home.z - from.z) * e,
        scale: from.scale * (home.scale / from.scale) ** e,
      });
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [home]);

  useLayoutEffect(() => {
    const c = canvas.current;
    if (!c || !view || !size.w) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(size.w * dpr);
    c.height = Math.round(size.h * dpr);
    const g = c.getContext("2d");
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size.w, size.h);
    const s = p.summary;
    const r = view.scale;
    const rows = p.paint.rows.length;
    const lit = Array.from({ length: rows }, () => new Path2D());
    const dim = Array.from({ length: rows }, () => new Path2D());
    const ruins = new Path2D();
    const sinking = new Path2D();
    const fresh = new Path2D();
    const [m0, m1] = p.month ?? [Infinity, Infinity];
    for (let i = 0; i < s.count; i++) {
      const born = s.born[i] as number;
      if (born > p.week) continue;
      const sx = ((s.x[i] as number) - view.x) * r + size.w / 2;
      const sy = ((s.z[i] as number) - view.z) * r + size.h / 2;
      if (sx < -r || sy < -r || sx > size.w + r || sy > size.h + r) continue;
      const died = s.died[i] as number;
      if (died <= p.week) {
        if (died >= m0 && died < m1) hexPath(sinking, sx, sy, r * 0.78);
        else hexPath(ruins, sx, sy, r * 0.78);
        continue;
      }
      const k = p.row(i);
      const off =
        (p.focus !== null && (i < p.focus.from || i >= p.focus.to)) ||
        (p.only !== null && k !== p.only);
      hexPath((off ? dim : lit)[k] as Path2D, sx, sy, r * 0.86);
      if (born >= m0 && born < m1) hexPath(fresh, sx, sy, r * 0.86);
    }
    lit.forEach((path, k) => {
      g.fillStyle = p.paint.rows[k] ?? p.paint.ink4;
      g.fill(path);
    });
    g.globalAlpha = p.only !== null ? 0.22 : 0.16;
    dim.forEach((path, k) => {
      g.fillStyle = p.paint.rows[k] ?? p.paint.ink4;
      g.fill(path);
    });
    g.globalAlpha = p.focus || p.only !== null ? 0.55 : 0.85;
    g.strokeStyle = p.paint.ink4;
    g.lineWidth = 1.1;
    g.lineCap = "round";
    g.setLineDash([0.1, Math.max(1.6, r * 0.42)]);
    g.stroke(ruins);
    g.globalAlpha = 1;
    g.lineCap = "butt";
    g.setLineDash([2.2, 1.8]);
    g.strokeStyle = p.paint.ink2;
    g.lineWidth = 1.3;
    g.stroke(sinking);
    g.setLineDash([]);
    g.strokeStyle = p.paint.ink;
    g.stroke(fresh);
    if (p.hovered !== null) {
      const ring = new Path2D();
      hexPath(
        ring,
        ((s.x[p.hovered] as number) - view.x) * r + size.w / 2,
        ((s.z[p.hovered] as number) - view.z) * r + size.h / 2,
        Math.max(7, r * 1.6),
      );
      g.lineWidth = 4;
      g.strokeStyle = p.paint.surface;
      g.stroke(ring);
      g.lineWidth = 2;
      g.strokeStyle = p.paint.ink;
      g.stroke(ring);
    }
  });

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    let drag: { x: number; y: number; moved: number } | null = null;
    const at = (e: PointerEvent): [number, number] => {
      const rect = c.getBoundingClientRect();
      return [e.clientX - rect.left, e.clientY - rect.top];
    };
    const rankAt = (x: number, y: number): number | null => {
      const v = viewRef.current;
      const q = latest.current;
      if (!v) return null;
      const [hq, hr] = hexAt(
        (x - c.clientWidth / 2) / v.scale + v.x,
        (y - c.clientHeight / 2) / v.scale + v.z,
      );
      const i = index.get(cellKey(hq, hr));
      if (i === undefined) return null;
      const stands =
        (q.summary.born[i] as number) <= q.week && (q.summary.died[i] as number) > q.week;
      return stands ? i : null;
    };
    const down = (e: PointerEvent) => {
      c.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, moved: 0 };
    };
    const move = (e: PointerEvent) => {
      const [x, y] = at(e);
      if (drag) {
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        drag = { x: e.clientX, y: e.clientY, moved: drag.moved + Math.abs(dx) + Math.abs(dy) };
        if (drag.moved > 4)
          setView((v) => v && { ...v, x: v.x - dx / v.scale, z: v.z - dy / v.scale });
      }
      latest.current.onHover(drag && drag.moved > 4 ? null : rankAt(x, y), x, y);
    };
    const up = (e: PointerEvent) => {
      if (drag && drag.moved <= 4) {
        const rank = rankAt(...at(e));
        if (rank !== null) latest.current.onOpen(rank);
      }
      drag = null;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const [x, y] = [e.offsetX, e.offsetY];
      setView((v) => {
        if (!v) return v;
        const scale = Math.max(0.3, Math.min(60, v.scale * Math.exp(-e.deltaY * 0.0015)));
        const wx = (x - c.clientWidth / 2) / v.scale + v.x;
        const wz = (y - c.clientHeight / 2) / v.scale + v.z;
        return {
          scale,
          x: wx - (x - c.clientWidth / 2) / scale,
          z: wz - (y - c.clientHeight / 2) / scale,
        };
      });
    };
    const leave = () => latest.current.onHover(null, 0, 0);
    c.addEventListener("pointerdown", down);
    c.addEventListener("pointermove", move);
    c.addEventListener("pointerup", up);
    c.addEventListener("pointerleave", leave);
    c.addEventListener("wheel", wheel, { passive: false });
    return () => {
      c.removeEventListener("pointerdown", down);
      c.removeEventListener("pointermove", move);
      c.removeEventListener("pointerup", up);
      c.removeEventListener("pointerleave", leave);
      c.removeEventListener("wheel", wheel);
    };
  }, [index]);

  const zoom = (by: number) =>
    setView((v) => v && { ...v, scale: Math.max(0.3, Math.min(60, v.scale * by)) });
  const pan = (dx: number, dy: number) =>
    setView((v) => v && { ...v, x: v.x + dx / v.scale, z: v.z + dy / v.scale });
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-60, 0],
      ArrowRight: [60, 0],
      ArrowUp: [0, -60],
      ArrowDown: [0, 60],
    };
    const m = moves[e.key];
    if (m) pan(...m);
    else if (e.key === "+" || e.key === "=") zoom(1.3);
    else if (e.key === "-") zoom(1 / 1.3);
    else if (e.key === "0" && home) setView(home);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const place = (l: Label, big: boolean): [number, number] | null => {
    if (!view || !size.w) return null;
    const x = (l.x - view.x) * view.scale + size.w / 2;
    const y = (l.z - view.z) * view.scale + size.h / 2 - view.scale - (big ? 16 : 12);
    return x < 8 || x > size.w - 8 || y < 10 || y > size.h - PAD.bottom ? null : [x, y];
  };
  const taken: [number, number, number, number][] = [];
  const fits = (x: number, y: number, w: number, h: number) => {
    const b: [number, number, number, number] = [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
    if (b[0] < 4 || b[2] > size.w - 4) return false;
    if (taken.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) return false;
    taken.push(b);
    return true;
  };
  const focusLabel = useMemo<Label | null>(() => {
    if (!focusRegion) return null;
    const b = boxOf(p.summary, focusRegion.from, focusRegion.to);
    return {
      folder: focusRegion.folder,
      name: focusRegion.name,
      x: (b.minX + b.maxX) / 2,
      z: b.minZ,
      born: 0,
    };
  }, [p.summary, focusRegion]);
  const shown = [
    ...(focusLabel ? [{ ...focusLabel, big: true }] : []),
    ...islands
      .filter((l) => l.folder !== p.focus?.folder && l.born <= p.week)
      .map((l) => ({ ...l, big: false })),
  ];

  return (
    <div
      ref={box}
      tabIndex={0}
      onKeyDown={onKey}
      aria-label="The island map. Arrow keys move it, plus and minus zoom, 0 fits it again."
      className="relative size-full overflow-hidden bg-(--color-bg-panel) outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--color-border-focus) focus-visible:outline-solid"
    >
      <canvas ref={canvas} className="absolute inset-0 size-full touch-none" aria-hidden />
      {shown.map((l) => {
        const at = place(l, l.big);
        const w = l.name.length * (l.big ? 8.6 : 7.1) + (l.big ? 22 : 16);
        const h = l.big ? 24 : 19;
        if (!at || !fits(at[0], at[1], w, h)) return null;
        return (
          <button
            key={`i${l.folder}`}
            type="button"
            onClick={() => p.onFolder(l.big ? null : l.folder)}
            aria-label={l.big ? `${l.name}: show every folder` : `Zoom to ${l.name}`}
            className={`plain-button focus-ring absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-canvas px-2 font-mono font-semibold whitespace-nowrap ${l.big ? "h-6 border border-rule-strong text-[14px] text-ink" : `h-[19px] text-[11.5px] leading-[19px] hover:text-ink ${p.focus ? "text-ink-4 opacity-70" : p.only !== null ? "text-ink-2" : "text-ink"}`}`}
            style={{ left: at[0], top: at[1] }}
          >
            {l.name}
          </button>
        );
      })}
      {view &&
        inside.map((l) => {
          const x = (l.x - view.x) * view.scale + size.w / 2;
          const y = (l.z - view.z) * view.scale + size.h / 2;
          const w = l.name.length * 6.8 + 16;
          if (!fits(x, y, w, 20)) return null;
          return (
            <button
              key={`s${l.folder}`}
              type="button"
              onClick={() => p.onFolder(l.folder)}
              aria-label={`Zoom to ${l.name}`}
              className="plain-button focus-ring absolute h-5 -translate-x-1/2 -translate-y-1/2 rounded-[5px] bg-inverse/80 px-2 font-mono text-[11px] font-medium text-(--color-text-inverse)"
              style={{ left: x, top: y }}
            >
              {l.name}
            </button>
          );
        })}
      <MapKey playing={p.playing} />
      {!p.playing && (
        <div className="absolute right-4 bottom-4 flex h-9 items-center rounded-lg border border-rule-strong bg-canvas px-0.5 shadow-xs">
          <Button variant="ghost" icon={Minus} label="Zoom out" onClick={() => zoom(1 / 1.3)} />
          <span aria-hidden className="h-4 w-px bg-rule" />
          <Button variant="ghost" icon={Plus} label="Zoom in" onClick={() => zoom(1.3)} />
          <span aria-hidden className="h-4 w-px bg-rule" />
          <Button
            variant="ghost"
            icon={Maximize}
            label="Fit the map"
            onClick={() => home && setView(home)}
          />
        </div>
      )}
    </div>
  );
}

function Glyph({ kind }: { kind: "file" | "folder" | "deleted" | "born" | "sinking" }) {
  const hex = "M6 0.6 L10.9 3.45 V9.15 L6 12 L1.1 9.15 V3.45 Z";
  if (kind === "folder")
    return (
      <svg width="14" height="13" viewBox="0 0 14 13" aria-hidden className="text-ink-4">
        {[
          [7, 3],
          [2.7, 5.5],
          [11.3, 5.5],
          [7, 8],
          [2.7, 10.5],
          [11.3, 10.5],
        ].map(([x = 0, y = 0]) => (
          <path
            key={`${x}-${y}`}
            d={`M${x} ${y - 2.6}l2.25 1.3v2.6l-2.25 1.3l-2.25-1.3v-2.6z`}
            fill="currentColor"
          />
        ))}
      </svg>
    );
  return (
    <svg width="12" height="13" viewBox="0 0 12 13" aria-hidden>
      {kind === "file" ? (
        <path d={hex} fill="var(--cat-mist)" />
      ) : kind === "deleted" ? (
        <path
          d={hex}
          fill="none"
          stroke="var(--color-text-tertiary)"
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeDasharray="0.1 2.2"
        />
      ) : kind === "sinking" ? (
        <path
          d={hex}
          fill="none"
          stroke="var(--color-text-secondary)"
          strokeWidth="1.2"
          strokeDasharray="2 1.6"
        />
      ) : (
        <path d={hex} fill="var(--cat-mist)" stroke="var(--ink)" strokeWidth="1.3" />
      )}
    </svg>
  );
}

function MapKey({ playing }: { playing: boolean }) {
  const item = (kind: Parameters<typeof Glyph>[0]["kind"], label: string) => (
    <span className="flex h-6 items-center gap-2 px-1">
      <Glyph kind={kind} />
      <span className="t-small whitespace-nowrap text-ink-2">{label}</span>
    </span>
  );
  return (
    <div
      aria-label="On the map"
      className="absolute bottom-4 left-4 flex h-9 max-w-[calc(100%-10rem)] items-center gap-1.5 overflow-hidden rounded-lg border border-rule bg-canvas ps-1.5 pe-3 shadow-xs max-md:hidden"
    >
      {item("file", "A file")}
      {item("folder", "A folder, oldest files in the middle")}
      {item("deleted", "A deleted file")}
      <span aria-hidden className="mx-1.5 h-[18px] w-px bg-rule" />
      {playing ? (
        <>
          {item("born", "Arrived this month")}
          {item("sinking", "Deleted this month")}
        </>
      ) : (
        <span className="flex items-center gap-1.5 text-ink-3">
          <MousePointerClick size={14} aria-hidden />
          <span className="t-small whitespace-nowrap">Hover a file, click a folder to zoom in</span>
        </span>
      )}
    </div>
  );
}

/** The map while the Atlas loads: grey islands where folders will be, all alike. */
export function IslandsSkeleton() {
  const spots = [0, 1, 2].flatMap((row) =>
    [0, 1, 2, 3].map((col) => [110 + col * 212, 160 + row * 190] as const),
  );
  const hexes: string[] = [];
  for (const [cx, cy] of spots)
    for (let r = -9; r <= 9; r++)
      for (let q = -12; q <= 12; q++) {
        const x = cx + 8.66 * (q + r / 2);
        const y = cy + 7.5 * r;
        if (Math.hypot(x - cx, y - cy) < 58)
          hexes.push(
            `M${x.toFixed(1)} ${(y - 4.3).toFixed(1)}l3.72 2.15v4.3l-3.72 2.15l-3.72-2.15v-4.3z`,
          );
      }
  return (
    <svg
      viewBox="0 0 854 646"
      preserveAspectRatio="xMidYMid meet"
      className="absolute inset-0 size-full"
      aria-hidden
    >
      <path d={hexes.join("")} fill="var(--color-bg-hover)" />
      {spots.map(([cx, cy]) => (
        <rect
          key={`${cx}-${cy}`}
          x={cx - 34}
          y={cy - 76}
          width={68}
          height={18}
          rx={9}
          fill="var(--color-bg-tile)"
        />
      ))}
    </svg>
  );
}
