import { useEffect, useLayoutEffect, useRef, type PointerEvent, type RefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import type { PerspectiveCamera } from "three";
import type { Insets, StillView } from "./camera";
import { Land, type Drawn, type Place, type Quality, type Shown } from "./land";
import type { Look } from "./look";
import { placed, type Box, type Wanted } from "./names";

export type { Insets, Place, Shown, StillView };

/** A name that lies on the water beside a stretch of land: its outline on the ground, and how much it matters when there is not room for all. A part of a folder (`region` 0 or more) is named on the water off its coast, away from the middle of the folder (`around`), with a short line to it. */
export type Mark = {
  id: number;
  name: string;
  detail: string | null;
  outline: readonly (readonly [number, number])[];
  weight: number;
  region: number;
  around: readonly [number, number];
};

export type Thread = { rank: number; name: string; detail: string };

export type StageApi = {
  home: () => void;
  zoom: (factor: number) => void;
  turn: (by: number) => void;
  tilt: (by: number) => void;
  pan: (dx: number, dy: number) => void;
  visit: (points: ArrayLike<number>, least?: number) => void;
  stand: (rank: number) => void;
  show: (next: Shown, seconds: number, frame?: boolean) => void;
  choose: (rank: number) => void;
  point: (rank: number) => void;
  stats: Land["stats"];
  land: Land;
};

export type StageProps = {
  place: Place;
  look: Look;
  marks: readonly Mark[];
  chosen: Thread | null;
  threads: readonly Thread[];
  insets: Insets;
  still: StillView | null;
  calm: boolean;
  nameOf: (rank: number) => string | null;
  onPoint: (rank: number, x: number, y: number) => void;
  onPick: (rank: number) => void;
  onMark: (id: number) => void;
  onReady: (api: StageApi) => void;
  onFirst?: () => void;
  onLost: () => void;
};

type Overlay = {
  names: HTMLDivElement;
  chips: HTMLDivElement;
  lines: SVGSVGElement;
};

const FILE_NAMES_FROM = 26;
const FILE_NAMES = 26;
const FILE_NAMES_BESIDE_FROM = 48;
const FILE_NAMES_BESIDE = 8;

const NAME =
  "absolute top-0 left-0 flex cursor-pointer items-baseline gap-1.5 whitespace-nowrap border-0 bg-transparent p-0 type-body-14-medium text-primary will-change-transform [text-shadow:0_0_3px_var(--surface-sheet),0_0_8px_var(--surface-sheet)]";
const COUNT = "type-label-12 text-secondary";
const SIGN =
  "absolute top-0 left-0 flex cursor-pointer items-baseline gap-1.5 border-0 bg-transparent p-0 whitespace-nowrap type-label-12-medium text-secondary will-change-transform data-hot:text-primary [text-shadow:0_0_3px_var(--surface-sheet),0_0_8px_var(--surface-sheet)]";
const LEADER = "fill-secondary stroke-secondary [stroke-width:1] opacity-70";
const SIGNS = 6;
const PHONE_SIGNS = 4;
const LEADER_MOST = 150;
const FILE_NAME =
  "absolute top-0 left-0 whitespace-nowrap type-label-12-medium will-change-transform";
const CHIP =
  "absolute top-0 left-0 flex h-[22px] items-center gap-1.5 rounded-sm px-[7px] type-label-12-medium whitespace-nowrap will-change-transform";

const SVG = "http://www.w3.org/2000/svg";
const RING_NEAR = 6.5;

class Lettering {
  private readonly over: Overlay;
  private readonly marks = new Map<number, HTMLButtonElement>();
  private readonly files = new Map<number, HTMLSpanElement>();
  private readonly chips = new Map<number, HTMLSpanElement>();
  private readonly paths = new Map<number, SVGPathElement[]>();
  private readonly rings = new Map<number, SVGPathElement>();
  private readonly leaders = new Map<number, SVGPathElement>();
  private readonly sizes = new WeakMap<Element, [number, number]>();
  private readonly props: RefObject<StageProps>;

  constructor(over: Overlay, props: RefObject<StageProps>) {
    this.over = over;
    this.props = props;
  }

  private sizeOf(el: HTMLElement): [number, number] {
    let s = this.sizes.get(el);
    if (!s || s[0] === 0) {
      s = [el.offsetWidth, el.offsetHeight];
      this.sizes.set(el, s);
    }
    return s;
  }

  private static put(el: HTMLElement, at: readonly [number, number] | undefined): void {
    if (at) el.style.transform = `translate(${at[0]}px, ${at[1]}px)`;
    const seen = at ? "visible" : "hidden";
    if (el.style.visibility !== seen) el.style.visibility = seen;
  }

  private static prune<K, E extends Element>(map: Map<K, E>, keep: (k: K) => boolean): void {
    for (const [k, el] of map)
      if (!keep(k)) {
        el.remove();
        map.delete(k);
      }
  }

  relabel(): void {
    Lettering.prune(this.marks, () => false);
    Lettering.prune(this.files, () => false);
    Lettering.prune(this.chips, () => false);
    Lettering.prune(this.rings, () => false);
    Lettering.prune(this.leaders, () => false);
    for (const list of this.paths.values()) for (const p of list) p.remove();
    this.paths.clear();
  }

  private markEl(m: Mark): HTMLButtonElement {
    let el = this.marks.get(m.id);
    if (!el) {
      el = document.createElement("button");
      el.type = "button";
      el.tabIndex = -1;
      el.className = m.region >= 0 ? SIGN : NAME;
      el.append(m.name);
      if (m.detail) {
        const d = document.createElement("span");
        d.className = COUNT;
        d.textContent = m.detail;
        el.append(d);
      }
      el.addEventListener("click", () => this.props.current.onMark(m.id));
      this.over.names.append(el);
      this.marks.set(m.id, el);
    }
    return el;
  }

  private chipEl(t: Thread, chosen: boolean): HTMLSpanElement {
    let el = this.chips.get(t.rank);
    if (!el) {
      el = document.createElement("span");
      el.className = `${CHIP} ${chosen ? "bg-action-fill text-inverse" : "border border-line-strong bg-surface-raised text-primary"}`;
      el.append(t.name);
      if (t.detail) {
        const d = document.createElement("span");
        d.className = chosen ? "type-label-12" : COUNT;
        d.textContent = t.detail;
        el.append(d);
      }
      this.over.chips.append(el);
      this.chips.set(t.rank, el);
    }
    return el;
  }

  private ring(rank: number, chosen: boolean, d: Drawn, place: Place, h: number): void {
    let el = this.rings.get(rank);
    if (!el) {
      el = document.createElementNS(SVG, "path");
      this.over.lines.append(el);
      this.rings.set(rank, el);
    }
    const x = place.x[rank] as number;
    const z = place.z[rank] as number;
    const flat = d.at(x, h, z);
    const wide = d.at(x + 1, h, z);
    const px = Math.hypot(wide[0] - flat[0], wide[1] - flat[1]);
    const near = px > RING_NEAR;
    el.setAttribute(
      "class",
      near
        ? `fill-none stroke-primary ${chosen ? "[stroke-width:2.5]" : "[stroke-width:1.5]"}`
        : chosen
          ? "fill-primary stroke-surface-sheet [stroke-width:1.5]"
          : "fill-surface-sheet stroke-primary [stroke-width:1.5]",
    );
    const grow = near ? 1.02 : Math.max(1, RING_NEAR / Math.max(0.5, px)) * (chosen ? 1.08 : 0.98);
    let path = "";
    for (let k = 0; k < 6; k++) {
      const a = Math.PI / 6 + (k * Math.PI) / 3;
      const p = d.at(x + Math.cos(a) * grow, h + 0.02, z + Math.sin(a) * grow);
      path += `${k ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
    }
    el.setAttribute("d", `${path}Z`);
  }

  private thread(rank: number, d: Drawn, a: readonly number[], b: readonly number[]): Box[] {
    let pair = this.paths.get(rank);
    if (!pair) {
      pair = [
        "stroke-surface-sheet [stroke-width:4] opacity-70",
        "stroke-primary [stroke-width:1.5]",
      ].map((look) => {
        const el = document.createElementNS(SVG, "path");
        el.setAttribute("class", `terrain-thread fill-none ${look}`);
        el.setAttribute("pathLength", "1");
        this.over.lines.prepend(el);
        return el;
      });
      this.over.lines.prepend(pair[0] as SVGPathElement);
      this.paths.set(rank, pair);
    }
    const [ax = 0, ay = 0, az = 0] = a;
    const [bx = 0, by = 0, bz = 0] = b;
    const lift = Math.max(ay, by) + Math.hypot(bx - ax, bz - az) * 0.42 + 1.5;
    let path = "";
    const boxes: Box[] = [];
    for (let i = 0; i <= 28; i++) {
      const t = i / 28;
      const u = 1 - t;
      const p = d.at(u * ax + t * bx, u * u * ay + 2 * u * t * lift + t * t * by, u * az + t * bz);
      path += `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
      boxes.push([p[0] - 3, p[1] - 3, p[0] + 3, p[1] + 3]);
    }
    for (const el of pair) el.setAttribute("d", path);
    return boxes;
  }

  draw(d: Drawn): void {
    const { marks, chosen, threads, place, insets, nameOf } = this.props.current;
    this.over.names.dataset.cam = `${d.cam.x.toFixed(1)} ${d.cam.z.toFixed(1)} ${d.cam.dist.toFixed(1)}`;
    const stage = { width: d.width, height: d.height - Math.max(0, insets.bottom - 40) };
    const taken: Box[] = [
      [0, 0, d.width, Math.max(0, insets.top - 8)],
      [d.width - 56, d.height - 156, d.width, d.height],
    ];
    const tops = (rank: number) => Math.max(0.05, d.heightOf(rank));
    const spot = (rank: number): [number, number, number] => [
      place.x[rank] as number,
      tops(rank),
      place.z[rank] as number,
    ];

    const about = chosen ? [chosen, ...threads] : [];
    const wantedRanks = new Set(about.map((t) => t.rank));
    Lettering.prune(this.chips, (r) => wantedRanks.has(r));
    Lettering.prune(this.rings, (r) => wantedRanks.has(r));
    for (const [r, list] of this.paths)
      if (!wantedRanks.has(r) || r === chosen?.rank) {
        for (const p of list) p.remove();
        this.paths.delete(r);
      }
    const chips: Wanted[] = [];
    about.forEach((t, i) => {
      const first = i === 0;
      const [x, h, z] = spot(t.rank);
      if (!first && chosen) this.thread(t.rank, d, spot(chosen.rank), [x, h, z]);
      this.ring(t.rank, first, d, place, h);
      const [w, tall] = this.sizeOf(this.chipEl(t, first));
      const p = d.at(x, h, z);
      if (p[2] <= 0) return;
      const beside = d.at(x + 1, h, z);
      const off = Math.max(12, Math.hypot(beside[0] - p[0], beside[1] - p[1]) + 5);
      const right = p[0] + off + w / 2;
      const left = p[0] - off - w / 2;
      chips.push({
        key: t.rank,
        width: w,
        height: tall,
        weight: first ? 1e9 : 1e8 - i,
        spots: [
          [right, p[1] - 11],
          [left, p[1] - 11],
          [right, p[1] - 32],
          [left, p[1] - 32],
          [right, p[1] + 11],
          [left, p[1] + 11],
          [p[0], p[1] - 40],
          [p[0], p[1] + 16],
        ],
      });
    });
    const chipAt = placed(chips, { width: d.width, height: d.height }, taken, 3);
    for (const [rank, el] of this.chips) {
      const at = chipAt.get(rank);
      Lettering.put(el, at);
      if (at) {
        const [w, h] = this.sizeOf(el);
        taken.push([at[0], at[1], at[0] + w, at[1] + h]);
      }
    }

    const names: Wanted[] = [];
    const ids = new Set(marks.map((m) => m.id));
    Lettering.prune(this.marks, (id) => ids.has(id));
    const hotRegion = d.pointed >= 0 ? (place.region[d.pointed] ?? -1) : -1;
    const middle: [number, number] = [stage.width / 2, (insets.top + stage.height) / 2];
    const diagonal = Math.hypot(stage.width, stage.height);
    const signs: {
      m: Mark;
      w: number;
      tall: number;
      from: [number, number];
      wide: number;
      score: number;
      hot: boolean;
    }[] = [];
    for (const m of marks) {
      const el = this.markEl(m);
      const [w, tall] = this.sizeOf(el);
      let x0 = Infinity;
      let x1 = -Infinity;
      let low = -Infinity;
      let high = Infinity;
      let sx = 0;
      let sy = 0;
      let behind = false;
      const pts = m.outline.map(([x, z]) => {
        const p = d.at(x, 0, z);
        behind ||= p[2] <= 0;
        x0 = Math.min(x0, p[0]);
        x1 = Math.max(x1, p[0]);
        sx += p[0] / m.outline.length;
        sy += p[1] / m.outline.length;
        return p;
      });
      if (behind || pts.length === 0) continue;
      const wide = x1 - x0;
      if (m.region >= 0) {
        const hot = m.region === hotRegion;
        el.toggleAttribute("data-hot", hot);
        if (!hot && wide < 24) continue;
        const away = Math.hypot(sx - middle[0], sy - middle[1]) / diagonal;
        signs.push({
          m,
          w,
          tall,
          from: [sx, sy],
          wide,
          hot,
          score: hot ? Infinity : wide * (1 - Math.min(0.9, away * 1.6)),
        });
        continue;
      }
      const cx = (x0 + x1) / 2 + ((sx - (x0 + x1) / 2) * 1) / 2;
      const unit =
        wide /
        Math.max(
          1,
          Math.max(...m.outline.map((p) => p[0])) - Math.min(...m.outline.map((p) => p[0])) || 1,
        );
      for (const p of pts) {
        if (Math.abs(p[0] - cx) <= Math.max(w / 2 + 8, wide * 0.3)) low = Math.max(low, p[1]);
        high = Math.min(high, p[1]);
      }
      if (!Number.isFinite(low)) low = Math.max(...pts.map((p) => p[1]));
      if (wide < Math.min(26, w * 0.45)) continue;
      const under = low + Math.min(14, unit * 1.1) + 2;
      const dry = (at: [number, number]) =>
        [-0.5, -0.17, 0.17, 0.5].filter((k) => d.hit(at[0] + k * w, at[1] + tall / 2) >= 0).length;
      names.push({
        key: m.id,
        width: w,
        height: tall,
        weight: m.weight,
        spots: (
          [
            [cx, under],
            [cx - wide * 0.2, under],
            [cx + wide * 0.2, under],
            [cx - wide * 0.34, under - 6],
            [cx + wide * 0.34, under - 6],
            [cx, under + 12],
            [cx, high - tall - 26],
          ] as [number, number][]
        )
          .map((at) => ({ at, on: dry(at) }))
          .sort((p, q) => p.on - q.on)
          .map((s) => s.at),
      });
    }

    const most = d.width < 640 ? PHONE_SIGNS : SIGNS;
    const leaderOf = new Map<number, [number, number]>();
    const wet = (x: number, y: number) => {
      const rank = d.hit(x, y);
      return rank < 0 || d.heightOf(rank) <= 0;
    };
    let tried = 0;
    for (const g of signs.sort((a, b) => b.score - a.score)) {
      if (!g.hot && tried >= most) continue;
      tried++;
      const [fx, fy] = g.from;
      const o = d.at(g.m.around[0], 0, g.m.around[1]);
      const len = Math.hypot(fx - o[0], fy - o[1]);
      const out = len < 1 ? Math.PI / 2 : Math.atan2(fy - o[1], fx - o[0]);
      const reach = g.hot ? diagonal : Math.max(LEADER_MOST, g.wide);
      for (const turn of [0, 0.7, -0.7]) {
        const vx = Math.cos(out + turn);
        const vy = Math.sin(out + turn);
        const spots: [number, number][] = [];
        let coast: [number, number] | null = null;
        let own = -1;
        for (let k = 6; k <= reach && spots.length < 3; k += 6) {
          const ax = fx + vx * k;
          const ay = fy + vy * k;
          if (ax < 0 || ay < 0 || ax > stage.width || ay > stage.height) break;
          const rank = d.hit(ax, ay);
          if (rank >= 0 && d.heightOf(rank) > 0) {
            if (coast) break;
            own = place.region[rank] ?? -1;
            continue;
          }
          if (!coast) {
            if (!g.hot && own !== g.m.region) break;
            coast = [ax - vx * 3, ay - vy * 3];
          }
          const x = ax + (vx > 0.35 ? g.w / 2 : vx < -0.35 ? -g.w / 2 : 0);
          const y = ay + (vy > 0.35 ? 0 : vy < -0.35 ? -g.tall : -g.tall / 2);
          const l = x - g.w / 2;
          const r = x + g.w / 2;
          const dry = [
            [l, y],
            [r, y],
            [l, y + g.tall],
            [r, y + g.tall],
            [x, y + g.tall / 2],
          ].some(([px = 0, py = 0]) => !wet(px, py));
          const last = spots[spots.length - 1];
          if (!dry && (!last || Math.hypot(x - last[0], y - last[1]) >= 14)) spots.push([x, y]);
        }
        if (!coast || spots.length === 0) continue;
        leaderOf.set(g.m.id, g.hot && own !== g.m.region ? g.from : coast);
        names.push({
          key: g.m.id,
          width: g.w,
          height: g.tall,
          weight: g.hot ? 3e6 : 1e6 + g.score,
          spots,
        });
        break;
      }
    }

    const nameAt = placed(names, stage, taken, 6);
    for (const [id, el] of this.marks) Lettering.put(el, nameAt.get(id));
    for (const [id, at] of nameAt) {
      const [w, h] = this.sizeOf(this.marks.get(id) as HTMLButtonElement);
      taken.push([at[0], at[1], at[0] + w, at[1] + h]);
    }
    Lettering.prune(this.leaders, (id) => nameAt.has(id) && leaderOf.has(id));
    for (const [id, from] of leaderOf) {
      const at = nameAt.get(id);
      if (!at) continue;
      const [w, h] = this.sizeOf(this.marks.get(id) as HTMLButtonElement);
      let el = this.leaders.get(id);
      if (!el) {
        el = document.createElementNS(SVG, "path");
        el.setAttribute("class", LEADER);
        this.over.lines.append(el);
        this.leaders.set(id, el);
      }
      const ex = Math.max(at[0] - 3, Math.min(at[0] + w + 3, from[0]));
      const ey = Math.max(at[1], Math.min(at[1] + h, from[1]));
      el.setAttribute(
        "d",
        `M${from[0].toFixed(1)} ${from[1].toFixed(1)}L${ex.toFixed(1)} ${ey.toFixed(1)}M${(from[0] - 1.5).toFixed(1)} ${from[1].toFixed(1)}a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0`,
      );
    }
    this.letterFiles(d, place, taken, wantedRanks, nameOf);
  }

  private letterFiles(
    d: Drawn,
    place: Place,
    taken: readonly Box[],
    chosen: ReadonlySet<number>,
    nameOf: (rank: number) => string | null,
  ): void {
    const a = d.at(d.cam.x, 0, d.cam.z);
    const b = d.at(d.cam.x + Math.cos(d.cam.az), 0, d.cam.z - Math.sin(d.cam.az));
    const pixels = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const near: { rank: number; at: [number, number, number]; far: number }[] = [];
    const beside = chosen.size > 0;
    const most = beside ? FILE_NAMES_BESIDE : FILE_NAMES;
    if (pixels >= (beside ? FILE_NAMES_BESIDE_FROM : FILE_NAMES_FROM)) {
      const reach = (d.width / pixels) * 0.8;
      for (let i = 0; i < place.count; i++) {
        const dx = (place.x[i] as number) - d.cam.x;
        const dz = (place.z[i] as number) - d.cam.z;
        if (dx * dx + dz * dz > reach * reach || chosen.has(i) || d.heightOf(i) <= 0) continue;
        const at = d.at(place.x[i] as number, d.heightOf(i), place.z[i] as number);
        if (at[2] <= 0 || at[0] < 0 || at[1] < 0 || at[0] > d.width || at[1] > d.height) continue;
        near.push({ rank: i, at, far: at[2] });
      }
      near.sort((p, q) => p.far - q.far);
      near.length = Math.min(near.length, most * 2);
    }
    const wanted: Wanted[] = [];
    const keep = new Set<number>();
    for (const n of near) {
      if (keep.size >= most || !d.sees(n.rank)) continue;
      const name = nameOf(n.rank);
      if (!name) continue;
      keep.add(n.rank);
      let el = this.files.get(n.rank);
      if (!el) {
        el = document.createElement("span");
        el.className = FILE_NAME;
        el.textContent = name;
        this.over.names.append(el);
        this.files.set(n.rank, el);
      }
      const bright = d.shadeOf(n.rank) > 0.5;
      el.style.color = bright ? "var(--on-medal)" : "var(--on-stage)";
      const [w, h] = this.sizeOf(el);
      wanted.push({
        key: n.rank,
        width: w,
        height: h,
        weight: -n.far,
        spots: [[n.at[0], n.at[1] - h / 2]],
      });
    }
    Lettering.prune(this.files, (r) => keep.has(r));
    const at = placed(wanted, d, taken, 4);
    for (const [r, el] of this.files) Lettering.put(el, at.get(r));
  }
}

type Hold = {
  id: number;
  x: number;
  y: number;
  t: number;
  vx: number;
  vy: number;
  button: number;
};

function useHands(land: RefObject<Land | null>, props: RefObject<StageProps>) {
  const holds = useRef(new Map<number, Hold>());
  const press = useRef({ x: 0, y: 0, moved: false, turning: false });
  const pinch = useRef<{ far: number; angle: number; y: number } | null>(null);

  const two = () => {
    const [a, b] = [...holds.current.values()];
    if (!a || !b) return null;
    return {
      far: Math.hypot(a.x - b.x, a.y - b.y),
      angle: Math.atan2(b.y - a.y, b.x - a.x),
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
    };
  };
  const spot = (e: PointerEvent<HTMLElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if ((e.target as HTMLElement).closest("button")) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      const [x, y] = spot(e);
      holds.current.set(e.pointerId, {
        id: e.pointerId,
        x,
        y,
        t: e.timeStamp,
        vx: 0,
        vy: 0,
        button: e.button,
      });
      press.current = {
        x,
        y,
        moved: holds.current.size > 1,
        turning: e.button === 2 || e.ctrlKey || e.shiftKey,
      };
      pinch.current = null;
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const l = land.current;
      if (!l) return;
      const [x, y] = spot(e);
      const h = holds.current.get(e.pointerId);
      if (!h) {
        if (e.pointerType !== "touch") {
          const rank = l.rankAt(x, y);
          l.point(rank);
          props.current.onPoint(rank, x, y);
        }
        return;
      }
      const p = press.current;
      if (!p.moved && Math.hypot(x - p.x, y - p.y) < 4) return;
      if (!p.moved) {
        p.moved = true;
        l.point(-1);
        props.current.onPoint(-1, x, y);
      }
      const dt = Math.max(1, e.timeStamp - h.t) / 1000;
      const was: [number, number] = [h.x, h.y];
      h.vx = h.vx * 0.6 + ((x - h.x) / dt) * 0.4;
      h.vy = h.vy * 0.6 + ((y - h.y) / dt) * 0.4;
      h.x = x;
      h.y = y;
      h.t = e.timeStamp;
      if (holds.current.size >= 2) {
        const now = two();
        const before = pinch.current;
        if (now && before) {
          l.zoom(before.far / Math.max(1, now.far), now.x, now.y, "once");
          l.turn(
            Math.atan2(Math.sin(now.angle - before.angle), Math.cos(now.angle - before.angle)),
            (now.y - before.y) * 0.004,
          );
        }
        if (now) pinch.current = { far: now.far, angle: now.angle, y: now.y };
      } else if (p.turning) l.turn((was[0] - x) * 0.006, (y - was[1]) * 0.005);
      else l.drag(was[0], was[1], x, y);
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      const l = land.current;
      const h = holds.current.get(e.pointerId);
      holds.current.delete(e.pointerId);
      pinch.current = null;
      if (!l || !h) return;
      const p = press.current;
      if (!p.moved) {
        if (h.button === 0) props.current.onPick(l.rankAt(h.x, h.y));
        return;
      }
      if (holds.current.size === 0 && !p.turning && e.timeStamp - h.t < 60) l.release(h.vx, h.vy);
    },
    onPointerCancel: (e: PointerEvent<HTMLElement>) => {
      holds.current.delete(e.pointerId);
      pinch.current = null;
    },
    onPointerLeave: (e: PointerEvent<HTMLElement>) => {
      if (holds.current.has(e.pointerId)) return;
      land.current?.point(-1);
      props.current.onPoint(-1, 0, 0);
    },
    onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault(),
  };
}

function World({
  props,
  land,
  over,
}: {
  props: RefObject<StageProps>;
  land: RefObject<Land | null>;
  over: RefObject<Lettering | null>;
}) {
  const { gl, camera, size, invalidate, setDpr } = useThree();
  const { place } = props.current;
  const first = useRef(size);
  useEffect(() => {
    const p = props.current;
    let shown = false;
    let arrived = false;
    const l = new Land({
      gl,
      camera: camera as PerspectiveCamera,
      place,
      calm: p.calm,
      hooks: {
        wake: () => invalidate(),
        drawn: (d) => {
          over.current?.draw(d);
          if (shown || !arrived) return;
          shown = true;
          props.current.onFirst?.();
        },
        ratio: (r) => setDpr(Math.min(window.devicePixelRatio || 1, r)),
      },
    });
    l.setLook(p.look);
    l.setSize(first.current.width, first.current.height, p.insets, p.still);
    land.current = l;
    p.onReady({
      home: () => l.home(),
      zoom: (f) => l.zoom(f),
      turn: (by) => l.turn(by, 0, "eased"),
      tilt: (by) => l.turn(0, by, "eased"),
      pan: (x, y) => l.pan(x, y),
      visit: (points, least) => l.visit(points, 0.6, least),
      stand: (rank) => l.stand(rank),
      show: (next, seconds, frame) => {
        l.show(next, arrived ? seconds : 0, frame);
        if (arrived) return;
        arrived = true;
        l.arrive(1.1);
      },
      choose: (rank) => l.choose(rank),
      point: (rank) => l.point(rank),
      stats: l.stats,
      land: l,
    });
    return () => {
      l.dispose();
      land.current = null;
    };
  }, [gl, camera, place, invalidate, setDpr, land, over, props]);
  useEffect(() => {
    first.current = size;
    land.current?.setSize(size.width, size.height, props.current.insets, props.current.still);
  }, [size, land, props]);
  useFrame((_, dt) => {
    if (land.current?.frame(dt)) invalidate();
  }, 1);
  return null;
}

/** The land in three dimensions with its names, threads and chips over it. Drag moves, a right drag turns, the wheel and a pinch come closer, a press chooses. */
export default function Stage(props: StageProps) {
  const latest = useRef(props);
  const land = useRef<Land | null>(null);
  const lettering = useRef<Lettering | null>(null);
  const names = useRef<HTMLDivElement>(null);
  const chips = useRef<HTMLDivElement>(null);
  const lines = useRef<SVGSVGElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const hands = useHands(land, latest);
  useLayoutEffect(() => {
    latest.current = props;
  });
  useLayoutEffect(() => {
    if (names.current && chips.current && lines.current)
      lettering.current ??= new Lettering(
        { names: names.current, chips: chips.current, lines: lines.current },
        latest,
      );
  }, []);
  const { look, marks, chosen, threads, insets, still, calm } = props;
  useEffect(() => land.current?.setLook(look), [look]);
  useEffect(() => {
    lettering.current?.relabel();
    land.current?.wake();
  }, [marks, chosen, threads]);
  useEffect(() => {
    const l = land.current;
    const el = box.current;
    if (l && el) l.setSize(el.clientWidth, el.clientHeight, insets, still);
  }, [insets, still]);
  useEffect(() => land.current?.choose(chosen?.rank ?? -1), [chosen]);
  useEffect(() => {
    if (land.current) land.current.travel.calm = calm;
  }, [calm]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const lines_ = e.deltaMode === 1 ? 16 : 1;
      const amount = Math.max(-140, Math.min(140, e.deltaY * lines_));
      land.current?.zoom(
        Math.exp(amount * (e.ctrlKey ? 0.008 : 0.0022)),
        e.clientX - r.left,
        e.clientY - r.top,
      );
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  return (
    <div
      ref={box}
      className="absolute inset-0 cursor-grab touch-none overflow-hidden select-none active:cursor-grabbing"
      {...hands}
    >
      <Canvas
        flat
        linear
        dpr={[1, 2] satisfies [number, number]}
        frameloop="demand"
        camera={{ manual: true }}
        gl={{ antialias: true, alpha: false, stencil: false, powerPreference: "high-performance" }}
        style={{ position: "absolute", inset: 0 }}
        aria-hidden
        onCreated={({ gl }) => gl.domElement.addEventListener("webglcontextlost", props.onLost)}
      >
        <World props={latest} land={land} over={lettering} />
      </Canvas>
      <svg
        ref={lines}
        aria-hidden
        className="pointer-events-none absolute inset-0 size-full overflow-visible"
      />
      <div
        ref={names}
        aria-hidden
        className="pointer-events-none absolute inset-0 [&>button]:pointer-events-auto"
      />
      <div ref={chips} aria-hidden className="pointer-events-none absolute inset-0" />
    </div>
  );
}

export type { Quality };
