import {
  fitted,
  FOV,
  frameOf,
  groundAt,
  kept,
  panned,
  projectionOf,
  projector,
  rayAt,
  REST,
  Traveller,
  viewOf,
  zoomed,
  type Bounds,
  type Cam,
  type Insets,
  type Project,
} from "./camera";
import { coastOf } from "./coast";
import { EMPTY, gridOf, hitOf, type Grid, type Vec3 } from "./grid";
import type { Look, Rgb } from "./look";
import type { Picture } from "./painter";
import { numbered, type Drawing, type Press } from "./press";
import { BEVEL } from "./prism";

/** Where the columns of a land stand and which island each belongs to, one island after another, and the cells of the beach around and between them. */
export type Place = {
  count: number;
  x: Float32Array;
  z: Float32Array;
  island: Int32Array;
  ground: { x: Float32Array; z: Float32Array; island: Int32Array };
  islands: readonly { hull: readonly (readonly [number, number])[] }[];
  bounds: Bounds;
};

/** What every column shows: its height over the water (`EMPTY`: it is not there) and its colour, the fourth part how it is drawn: 0 filled, 1 hollow, 2 open at the top; and which islands are there. */
export type Shown = { height: Float32Array; colour: Uint8Array; there: Uint8Array };

/** How a land comes from the one before it: for each column the old one it was part of, or -1 when it rises from the water, and how far the ground was numbered anew. */
export type Moves = { from: Int32Array; offset: readonly [number, number] };

export type Quality = 0 | 1 | 2;

/** One drawn frame as those who write over it need it: where points are, and what is under the pointer. */
export type Drawn = {
  at: Project;
  cam: Cam;
  width: number;
  height: number;
  resting: boolean;
  landed: boolean;
  heightOf: (rank: number) => number;
  standing: (island: number) => boolean;
};

/** What lies under a pixel: a column (or -1), and the island it or the beach belongs to (or -1 for the water). */
export type Under = { rank: number; island: number };

export type LandHooks = {
  wake: () => void;
  /** A picture is done; the canvas and what is written over it change together. */
  drawn: (d: Drawn, drawing: Drawing) => void;
  /** The pixels of a picture for a stage of this size, where `ratio` is the most of them that one of the page's may be cut into. */
  pixels: (width: number, height: number, ratio: number) => readonly [number, number];
};

const SUN: Vec3 = [-0.7, 0.66, 0.24];
const TIERS: Record<Quality, { sun: number; mirror: number; ratio: number }> = {
  2: { sun: 11, mirror: 8, ratio: 2 },
  1: { sun: 8, mirror: 5, ratio: 1.5 },
  0: { sun: 5, mirror: 0, ratio: 1 },
};
export const BEACH = 0.32;
const SAND = 3;
const SUNK = -1.3;
const COAST_REACH = 14;
const RESTS_AFTER = 7;
const CALMS_IN = 1.6;
const CALM_FRAME = 1 / 30;
const DIM = 0.13;
const OPEN = 0.95;
const STEP_AT_MOST = 0.5;
const TALL = 2;
const COLUMN_AT_MOST = 27;
const SOUTH = 2.6;
const TRIANGLES = 30;
const WHITE: Rgb = [1, 1, 1];

const packed = (c: Uint8Array, i: number): number =>
  (c[i * 4] as number) * 65536 + (c[i * 4 + 1] as number) * 256 + (c[i * 4 + 2] as number);

type Box4 = readonly [x: number, z: number, width: number, depth: number];

type Coastline = { id: number; box: Box4 };

/** One land as the press keeps it: two small tables, one of heights and one of colours, that light, shadow and mirror images are read from, and one column drawn many times. */
class Field {
  readonly id = numbered();
  readonly place: Place;
  readonly grid: Grid;
  readonly now: Float32Array;
  readonly sample: Float32Array;
  readonly from: Float32Array;
  readonly x: Float32Array;
  readonly z: Float32Array;
  readonly island: Int32Array;
  tallest = 1;
  move = 1;
  away = 0;
  shift: readonly [number, number] = [0, 0];
  was: Shown | null = null;
  to: Shown | null = null;
  private readonly press: Press;
  private readonly heights: Float32Array;
  private readonly colours: Uint8Array;
  private stale = true;
  private coast: Coastline | null = null;
  private shored = "";

  constructor(place: Place, press: Press) {
    this.place = place;
    this.press = press;
    const { count, ground } = place;
    const n = count + ground.x.length;
    this.x = new Float32Array(n);
    this.z = new Float32Array(n);
    this.island = new Int32Array(n);
    this.x.set(place.x);
    this.x.set(ground.x, count);
    this.z.set(place.z);
    this.z.set(ground.z, count);
    this.island.set(place.island);
    this.island.set(ground.island, count);
    const g = (this.grid = gridOf(this.x, this.z));
    this.now = new Float32Array(n).fill(EMPTY);
    this.heights = new Float32Array(g.cols * g.rows * 2).fill(EMPTY);
    this.colours = new Uint8Array(g.cols * g.rows * 4);
    this.from = new Float32Array(n * 4);
    const outer = place.islands.flatMap((i) => i.hull.flatMap((p) => [p[0], p[1]]));
    this.sample = Float32Array.from(outer.length ? outer : [0, 0]);
  }

  /** Gives the press the columns: where each stands and where it comes from. */
  stand(): void {
    const n = this.x.length;
    const cells = new Float32Array(n * 4);
    for (let i = 0; i < n; i++)
      cells.set([this.x[i] as number, this.z[i] as number, i, this.island[i] as number], i * 4);
    this.press.take({ kind: "columns", id: this.id, cells, from: this.from });
  }

  /** Works out what is shown, `k` of the way from what was. */
  write(k: number, sand: readonly number[]): void {
    const { to, was, grid, place, heights, colours } = this;
    if (!to) return;
    const between = was !== null && k < 1;
    for (let i = 0; i < this.now.length; i++) {
      const cell = grid.cellOf[i] as number;
      const beach = i >= place.count;
      const at = this.island[i] as number;
      const stands = !beach && (to.height[i] as number) > EMPTY;
      const bare = to.there[at] ? BEACH : EMPTY;
      let h = stands ? (to.height[i] as number) : bare;
      if (between) {
        const old = was.height[i] as number;
        if (old !== h) {
          const a = old <= EMPTY ? SUNK : old;
          h = a + ((h <= EMPTY ? SUNK : h) - a) * k;
        }
      }
      this.now[i] = h;
      heights[cell * 2] = h;
      heights[cell * 2 + 1] = at;
      for (let p = 0; p < 4; p++) {
        const bareColour = p < 3 ? (sand[p] as number) * 255 : SAND;
        const b = stands ? (to.colour[i * 4 + p] as number) : bareColour;
        const a = between && !beach && p < 3 ? (was.colour[i * 4 + p] as number) : b;
        colours[cell * 4 + p] = a + (b - a) * k;
      }
    }
    this.stale = true;
  }

  /** Gives the press the tables, if they changed since. */
  send(): void {
    if (!this.stale) return;
    this.stale = false;
    const { id, grid, heights, colours } = this;
    this.press.take({ kind: "tables", id, cols: grid.cols, rows: grid.rows, heights, colours });
  }

  current(): Shown | null {
    if (!this.to) return null;
    const n = this.place.count;
    const colour = new Uint8Array(n * 4);
    const cells = this.colours;
    for (let i = 0; i < n; i++) {
      const cell = (this.grid.cellOf[i] as number) * 4;
      for (let p = 0; p < 4; p++) colour[i * 4 + p] = cells[cell + p] as number;
    }
    return { height: this.now.slice(), colour, there: this.to.there };
  }

  /** The coast of the islands that are there; the same one while they are the same. */
  coastline(there: Uint8Array): Coastline {
    const key = there.join("");
    if (this.coast && key === this.shored) return this.coast;
    this.shored = key;
    const c = coastOf(this.x, this.z, COAST_REACH, (i) => there[this.island[i] as number] === 1);
    this.coast = { id: numbered(), box: [c.x, c.z, c.width, c.depth] };
    this.press.take({ kind: "coast", id: this.coast.id, cols: c.cols, rows: c.rows, far: c.far });
    return this.coast;
  }

  get values() {
    const { grid } = this;
    return {
      uGridMin: [grid.col, grid.row],
      uGridSize: [grid.cols, grid.rows],
      uTallest: this.tallest,
      uMove: this.move,
      uAway: this.away,
      uShift: this.shift,
    };
  }

  dispose(): void {
    this.press.take({ kind: "drop", ids: [this.id] });
  }
}

const unit = (v: Vec3): Vec3 => {
  const long = Math.hypot(...v);
  return [v[0] / long, v[1] / long, v[2] / long];
};

const NOWHERE: Coastline = { id: 0, box: [0, 0, 1, 1] };

type Waiting = { place: Place; shown: Shown; moves: Moves };

/** A land in three dimensions on the water. It draws only while something moves, keeps its canvas through every change, and turns one land into another by letting its columns travel. */
export class Land {
  readonly travel: Traveller;
  readonly stats = { frames: 0, calls: 0, triangles: 0, milliseconds: 0 };
  private readonly press: Press;
  private readonly hooks: LandHooks;
  private readonly shared = {
    uSun: unit(SUN),
    uNight: 0,
    uSheet: WHITE,
    uShallow: WHITE,
    uDeep: WHITE,
    uShade: [0.8, 0.85, 0.9] as Vec3,
    uContour: WHITE,
    uSpark: WHITE,
    uInk: [0, 0, 0] as Vec3,
    uSea: 1,
    uTime: 0,
    uBevel: BEVEL,
    uPointed: -1,
    uChosen: -1,
    uHot: -1,
    uLit: 1,
    uCoastReach: COAST_REACH,
    uCoastMix: 1,
  };
  private coast = NOWHERE;
  private coastWas = NOWHERE;
  private sand: readonly number[] = WHITE;
  private field: Field | null = null;
  private leaving: Field | null = null;
  private waiting: Waiting | null = null;
  private lit = 1;
  private mix = 1;
  private seconds = 0;
  private even = false;
  private move = 1;
  private coastMix = 1;
  private coastSeconds = 0.4;
  private width = 1;
  private tall = 1;
  private inset: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private rest: Cam = { x: 0, y: 0, z: 0, dist: 100, az: 0, el: REST, fov: FOV };
  private lastTouched = -1e9;
  private lastDrawn = 0;
  private flow = 0;
  private clock = 0;
  private dirty = true;
  private quality: Quality = 2;
  private slow = 0;
  private painting = false;
  private late = false;
  private gone = false;
  private before: number | null = null;

  constructor(o: { press: Press; hooks: LandHooks; calm: boolean; quality?: Quality }) {
    this.press = o.press;
    this.hooks = o.hooks;
    this.travel = new Traveller(this.rest, (cam) =>
      this.above(kept(cam, this.bounds, this.rest.dist * 1.35)),
    );
    this.travel.calm = o.calm;
    this.setQuality(o.quality ?? 2);
  }

  private get bounds(): Bounds {
    return this.field?.place.bounds ?? { minX: -50, maxX: 50, minZ: -50, maxZ: 50 };
  }

  private above(c: Cam): Cam {
    const f = this.field;
    if (!f?.to) return c;
    let el = c.el;
    for (let i = 0; i < 24; i++) {
      const { at } = frameOf({ ...c, el });
      if (at[1] > f.tallest + 0.7 || el > 1.3) break;
      el += 0.05;
    }
    return el === c.el ? c : { ...c, el };
  }

  setQuality(q: Quality): void {
    this.quality = q;
    this.wake();
  }

  setLook(look: Look): void {
    const u = this.shared;
    u.uSheet = look.sheet;
    u.uShallow = look.shallow;
    u.uDeep = look.deep;
    u.uShade = look.shade;
    u.uContour = look.contour;
    u.uSpark = look.spark;
    u.uInk = look.ink;
    u.uNight = look.night ? 1 : 0;
    this.sand = look.beach;
    if (this.field && this.mix >= 1) this.field.write(1, this.sand);
    this.wake();
  }

  /** Puts another land on the water. Its columns come out of the ones they were part of, the rest rise, and what is left of the land before sinks; without `moves` all of it rises where it stands. */
  lay(place: Place, shown: Shown, moves: Moves | null = null): void {
    if (this.waiting) this.settle();
    const first = this.field === null;
    if (first || !moves || this.travel.calm) {
      this.swap(
        {
          place,
          shown,
          moves: moves ?? { from: new Int32Array(place.count).fill(-1), offset: [0, 0] },
        },
        first,
      );
      if (this.travel.calm) this.settle();
    } else this.waiting = { place, shown, moves };
    this.touch();
  }

  private settle(): void {
    if (this.waiting) {
      const w = this.waiting;
      this.waiting = null;
      this.swap(w, false);
    }
    this.move = this.mix = this.coastMix = this.lit = 1;
    this.away();
    if (this.field) {
      this.field.move = 1;
      this.field.was = null;
      this.field.write(1, this.sand);
    }
  }

  private away(): void {
    if (!this.leaving) return;
    this.leaving.dispose();
    this.leaving = null;
  }

  private swap({ place, shown, moves }: Waiting, first: boolean): void {
    const old = this.field;
    this.away();
    const next = new Field(place, this.press);
    const [ox, oz] = moves.offset;
    const { from } = next;
    const gone = new Set<number>();
    const oldColours = old?.current()?.colour;
    for (let i = 0; i < next.x.length; i++) {
      const was = i < place.count ? (moves.from[i] as number) : -1;
      if (was >= 0 && old && oldColours && (old.now[was] as number) > 0) {
        const again = gone.has(was);
        gone.add(was);
        from.set(
          [
            (old.x[was] as number) + ox,
            (old.z[was] as number) + oz,
            (old.now[was] as number) - (again ? 0.02 + (i % 7) * 0.02 : 0),
            packed(oldColours, was),
          ],
          i * 4,
        );
      } else from.set([next.x[i] as number, next.z[i] as number, SUNK, -1], i * 4);
    }
    next.stand();
    next.to = shown;
    next.tallest = Math.max(
      1,
      shown.height.reduce((a, b) => Math.max(a, b), 0),
    );
    next.write(1, this.sand);
    next.move = 0;
    if (old) {
      for (let i = 0; i < old.x.length; i++) old.from[i * 4 + 3] = gone.has(i) ? -2 : -1;
      this.press.take({ kind: "from", id: old.id, from: old.from });
      old.move = 1;
      old.away = 1e-3;
      old.shift = [ox, oz];
      this.leaving = old;
    }
    this.field = next;
    const { id, box } = this.coast;
    this.shore(next.coastline(shown.there), OPEN * 0.9, {
      id,
      box: [box[0] + ox, box[1] + oz, box[2], box[3]],
    });
    this.shared.uPointed = this.shared.uChosen = this.shared.uHot = -1;
    this.mix = 1;
    this.move = 0;
    this.lit = 0;
    this.refit();
    if (first)
      this.travel.put({ ...this.rest, dist: this.rest.dist * 1.1, el: this.rest.el + 0.1 });
    else this.travel.shift(ox, oz);
    this.travel.fly(this.rest, OPEN);
  }

  private shore(next: Coastline, seconds: number, was: Coastline): void {
    const before = this.coastWas.id;
    if (before !== was.id && before !== NOWHERE.id)
      this.press.take({ kind: "drop", ids: [before] });
    this.coastWas = was;
    this.coast = next;
    this.coastMix = 0;
    this.coastSeconds = seconds;
  }

  /** Lets the columns grow, sink and turn to other colours within some seconds; at once with 0. `even` keeps one pace from one picture to the next, for a replay. */
  show(shown: Shown, seconds: number, even = false): void {
    const f = this.field;
    if (this.waiting) {
      this.waiting = { ...this.waiting, shown };
      return;
    }
    if (!f) return;
    const now = f.current();
    const tallest = Math.max(
      1,
      shown.height.reduce((a, b) => Math.max(a, b), 0),
    );
    const same = f.to?.there.join("") === shown.there.join("");
    f.to = shown;
    if (!now || seconds <= 0 || this.travel.calm) {
      f.was = null;
      f.tallest = tallest;
      this.mix = 1;
      f.write(1, this.sand);
    } else {
      f.was = now;
      f.tallest = Math.max(tallest, f.tallest * 0.999);
      this.mix = 0;
      this.seconds = seconds;
      this.even = even;
    }
    if (!same) this.shore(f.coastline(shown.there), Math.max(seconds, 0.01), this.coast);
    this.wake();
  }

  private refit(): void {
    const f = this.field;
    if (!f) return;
    const points = Array.from(f.sample);
    const b = f.place.bounds;
    points.push((b.minX + b.maxX) / 2, b.maxZ + SOUTH);
    const tall = points.map(() => 1).slice(points.length / 2);
    for (let i = 0; i < f.place.count; i++) {
      const h = f.to?.height[i] ?? 0;
      if (h < TALL) continue;
      points.push(f.x[i] as number, f.z[i] as number);
      tall.push(h);
    }
    const c = fitted(points, tall, this.width, this.tall, this.inset, 0, REST);
    const nearest = this.tall / (2 * Math.tan((FOV * Math.PI) / 360) * COLUMN_AT_MOST);
    this.rest = c.dist < nearest ? fittedAt(c, nearest, this.inset, this.tall) : c;
  }

  setSize(width: number, height: number, inset: Insets, seconds = 0.5): void {
    const home = this.atHome();
    const first = this.width === 1;
    this.width = Math.max(1, width);
    this.tall = Math.max(1, height);
    this.inset = inset;
    this.refit();
    if (first) this.travel.put(this.rest);
    else if (home) this.travel.fly(this.rest, seconds);
    this.wake();
  }

  atHome(): boolean {
    return near(this.travel.aim, this.rest);
  }

  home(seconds = 0.6): void {
    this.travel.fly(this.rest, seconds);
    this.touch();
  }

  drag(x0: number, y0: number, x1: number, y1: number): void {
    const cam = this.travel.cam;
    const a = groundAt(cam, x0, y0, this.width, this.tall);
    const b = groundAt(cam, x1, y1, this.width, this.tall);
    const most = cam.dist * 0.4;
    if (a && b && Math.hypot(a[0] - b[0], a[1] - b[1]) < most)
      this.travel.put({ ...cam, x: cam.x + a[0] - b[0], z: cam.z + a[1] - b[1] });
    else this.travel.put(panned(cam, x1 - x0, y1 - y0, this.tall));
    this.touch();
  }

  /** Lets go of the ground with the speed the hand had, in pixels a second. */
  release(vx: number, vy: number): void {
    const cam = this.travel.cam;
    const to = panned(cam, vx, vy, this.tall);
    this.travel.let(to.x - cam.x, to.z - cam.z);
    this.touch();
  }

  turn(az: number, el: number, at: "once" | "eased" = "once"): void {
    const c = at === "once" ? this.travel.cam : this.travel.aim;
    const next = { ...c, az: c.az + az, el: c.el + el };
    if (at === "once") this.travel.put(next);
    else this.travel.ease(next);
    this.touch();
  }

  zoom(factor: number, px?: number, py?: number, at: "once" | "eased" = "eased"): void {
    const c = at === "once" ? this.travel.cam : this.travel.aim;
    const f = Math.max(5 / c.dist, Math.min((this.rest.dist * 1.35) / c.dist, factor));
    const about =
      px === undefined || py === undefined
        ? null
        : groundAt(this.travel.cam, px, py, this.width, this.tall);
    const next = zoomed(c, f, about);
    if (at === "once") this.travel.put(next);
    else this.travel.ease(next);
    this.touch();
  }

  /** What lies under a pixel of the stage. */
  under(px: number, py: number): Under {
    const f = this.field;
    if (!f || this.move < 1) return { rank: -1, island: -1 };
    const { from, dir } = rayAt(this.travel.cam, px, py, this.width, this.tall);
    const i = hitOf(f.grid, f.now, f.tallest, from, dir);
    if (i < 0) return { rank: -1, island: -1 };
    const stands = i < f.place.count && (f.to?.height[i] ?? EMPTY) > EMPTY;
    return { rank: stands ? i : -1, island: f.island[i] as number };
  }

  /** Marks the column and the island under the pointer. */
  point(rank: number, island: number): void {
    const u = this.shared;
    if (u.uPointed === rank && u.uHot === island) return;
    u.uPointed = rank;
    u.uHot = island;
    this.touch();
  }

  choose(rank: number): void {
    if (this.shared.uChosen === rank) return;
    this.shared.uChosen = rank;
    this.wake();
  }

  get travelling(): boolean {
    return this.move < 1 || this.waiting !== null;
  }

  touch(): void {
    this.lastTouched = performance.now() / 1000;
    this.wake();
  }

  wake(): void {
    this.dirty = true;
    this.hooks.wake();
  }

  private pace(dt: number): void {
    if (dt > 0.2) this.slow += 5;
    else if (dt > 1 / 42) this.slow++;
    else this.slow = Math.max(0, this.slow - 2);
    if (this.slow > 24 && this.quality > 0) {
      this.slow = 0;
      this.setQuality((this.quality - 1) as Quality);
    }
  }

  private opening(step: number): boolean {
    let busy = false;
    if (this.waiting) {
      this.lit = Math.max(0, this.lit - step / DIM);
      busy = true;
      if (this.lit <= 0) {
        const w = this.waiting;
        this.waiting = null;
        this.swap(w, false);
      }
    } else if (this.move < 1) {
      this.move = Math.min(1, this.move + step / OPEN);
      busy = true;
      if (this.field) this.field.move = this.move;
      if (this.leaving) {
        const away = Math.min(1, this.move * 2.2);
        this.leaving.away = Math.max(1e-3, away);
        if (away >= 1) this.away();
      }
    } else if (this.lit < 1) {
      this.lit = Math.min(1, this.lit + step / 0.3);
      busy = true;
    }
    this.shared.uLit = this.lit;
    if (this.coastMix < 1) {
      this.coastMix = Math.min(1, this.coastMix + step / this.coastSeconds);
      busy = true;
    }
    this.shared.uCoastMix = this.coastMix;
    return busy;
  }

  /** Draws the next picture if anything moved since the last, `now` being the time in milliseconds, and says whether another should follow. While one is still being drawn it waits for that, and what passed meanwhile counts for the next. */
  frame(now: number, seconds?: number): boolean {
    if (this.painting) {
      this.late = true;
      return false;
    }
    const passed = this.before === null ? 1 / 60 : Math.min(1, (now - this.before) / 1000);
    const more = this.step(seconds ?? passed);
    this.before = more ? now : null;
    return more;
  }

  private step(dt: number): boolean {
    const time = performance.now() / 1000;
    const step = Math.min(dt, STEP_AT_MOST);
    const moved = this.travel.step(step);
    const opened = this.opening(step);
    let grew = false;
    const f = this.field;
    if (f && this.mix < 1) {
      this.mix = Math.min(1, this.mix + step / this.seconds);
      const k = this.even ? this.mix : this.mix * this.mix * (3 - 2 * this.mix);
      f.write(k, this.sand);
      if (this.mix >= 1) f.was = null;
      grew = true;
    }
    const busy = moved || grew || opened;
    const awake = !this.travel.calm && time - this.lastTouched < RESTS_AFTER;
    this.flow = this.travel.calm
      ? 0
      : Math.max(0, Math.min(1, this.flow + ((awake ? 1 : -1) * step) / CALMS_IN));
    const alive = this.flow > 0;
    if (!busy && !this.dirty && !(alive && time - this.lastDrawn >= CALM_FRAME)) return alive;
    if (busy) this.pace(dt);
    this.dirty = false;
    this.lastDrawn = time;
    this.clock = (this.clock + step * this.flow) % 3600;
    this.shared.uTime = this.clock;
    this.draw(!busy && !alive);
    return busy || alive;
  }

  private draw(resting: boolean): void {
    const started = performance.now();
    const cam = this.travel.cam;
    const { width, tall, field: f } = this;
    const tier = TIERS[this.quality];
    const [across, down] = this.hooks.pixels(width, tall, tier.ratio);
    const fields = [this.leaving, f].filter((x) => x !== null);
    for (const x of fields) x.send();
    const near = Math.max(0.3, cam.dist * 0.04);
    const picture: Picture = {
      width: Math.max(1, across),
      height: Math.max(1, down),
      sun: tier.sun,
      mirror: tier.mirror,
      clear: this.shared.uSheet,
      shared: {
        ...this.shared,
        projectionMatrix: projectionOf(cam.fov, width / tall, near, cam.dist * 14 + 400),
        viewMatrix: viewOf(cam),
        uEye: frameOf(cam).at,
        uHaze: [cam.dist * 1.05, cam.dist * 1.75],
        uReach: [cam.x, cam.z, cam.dist * 9 + 200, 0],
      },
      fields: fields.map((x) => ({ id: x.id, values: x.values })),
      sea: {
        field: f?.id ?? null,
        coast: this.coast.id || null,
        was: this.coastWas.id || null,
        values: {
          uGridMin: [0, 0],
          uGridSize: [1, 1],
          uTallest: 1,
          ...f?.values,
          uCoast: this.coast.box,
          uCoastWas: this.coastWas.box,
        },
      },
    };
    const drawn: Drawn = {
      at: projector(cam, width, tall),
      cam,
      width,
      height: tall,
      resting,
      landed: f !== null,
      heightOf: (rank) => f?.now[rank] ?? EMPTY,
      standing: (island) => f?.to?.there[island] === 1,
    };
    this.painting = true;
    this.press.draw(picture, (drawing) => {
      this.painting = false;
      if (this.gone) return "close" in drawing ? drawing.close() : undefined;
      this.hooks.drawn(drawn, drawing);
      if (!this.late) return;
      this.late = false;
      this.hooks.wake();
    });
    this.stats.frames++;
    this.stats.calls = 2 + fields.length;
    this.stats.triangles = 4 + fields.reduce((sum, x) => sum + x.x.length * TRIANGLES, 0);
    this.stats.milliseconds = performance.now() - started;
  }

  dispose(): void {
    this.gone = true;
    this.away();
    this.field?.dispose();
    this.field = null;
    const ids = [this.coast.id, this.coastWas.id].filter((id) => id !== NOWHERE.id);
    this.press.take({ kind: "drop", ids });
  }
}

function fittedAt(c: Cam, dist: number, inset: Insets, height: number): Cam {
  const back = panned(c, -(inset.left - inset.right) / 2, -(inset.top - inset.bottom) / 2, height);
  return panned(
    { ...back, dist },
    (inset.left - inset.right) / 2,
    (inset.top - inset.bottom) / 2,
    height,
  );
}

function near(a: Cam, b: Cam): boolean {
  return (
    Math.hypot(a.x - b.x, a.z - b.z) < b.dist * 0.01 &&
    Math.abs(a.dist / b.dist - 1) < 0.02 &&
    Math.abs(Math.sin(a.az - b.az)) + Math.abs(a.el - b.el) < 0.02
  );
}
