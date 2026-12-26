import { EMPTY } from "../terrain/grid";
import { Land, type Drawn, type Shown, type Under } from "../terrain/land";
import { Lettering, type Mark } from "../terrain/lettering";
import type { Look } from "../terrain/look";
import { hang, joinPress, type Press } from "../terrain/press";
import { columnBoxes, placeNames } from "./names";
import type { Plan } from "./plan";
import { stageOf, viewOf } from "./view";

const SHARPEST = 2;
const WIDEST = 4096;
const SIDEWAYS = 0.5;
const LOWEST = 0.42;
const HIGHEST = 1.0;
const STIRS = 1600;
const GROWS = 0.9;
const EDGE = 4;
const NOTHING: Under = { rank: -1, island: -1 };

type Parts = {
  canvas: HTMLCanvasElement;
  over: HTMLElement;
  calm: boolean;
  hooks: SmallLandHooks;
};

export type SmallLandHooks = {
  pick: (island: number) => void;
  drawn: () => void;
  lost: () => void;
};

/** One small land on a page: the land of Terrain drawn by the press all lands of the page share, its picture on a canvas of the page and its names over it. At rest it is only a picture. */
export class SmallLand {
  private readonly hooks: SmallLandHooks;
  private readonly land: Land;
  private readonly names: Lettering;
  private readonly calm: boolean;
  private readonly leave: () => void;
  private width = 1;
  private height = 1;
  private next = 0;
  private gone = false;
  private last: Drawn | null = null;
  private stirred = 0;
  private plan: Plan | null = null;
  private heights: Shown["height"] | null = null;
  private home = 0;

  /** Opens the press and puts a land on it. */
  static async on(o: Parts): Promise<SmallLand> {
    let made: SmallLand | null = null;
    const { press, leave } = await joinPress(() => (made ? made.lost() : o.hooks.lost()));
    made = new SmallLand(o, press, leave);
    return made;
  }

  private constructor(o: Parts, press: Press, leave: () => void) {
    this.hooks = o.hooks;
    this.calm = o.calm;
    this.leave = leave;
    this.names = new Lettering(o.over, o.hooks.pick, (asks, taken, d) =>
      placeNames(
        asks,
        this.plan && this.heights ? columnBoxes(this.plan.place, this.heights, d.at, d.cam) : [],
        taken,
        [EDGE, 0, d.width - EDGE, d.height - 1],
      ),
    );
    this.land = new Land({
      press,
      calm: o.calm,
      quality: press.soft ? 0 : 2,
      hooks: {
        wake: () => this.wake(),
        drawn: (d, drawing) => {
          this.last = d;
          hang(o.canvas, drawing);
          this.names.draw(d, this.land.travelling, 0, 0);
          this.hooks.drawn();
        },
        pixels: (width, height, most) => {
          const wanted = Math.min(window.devicePixelRatio || 1, most, SHARPEST);
          const ratio = Math.min(wanted, WIDEST / Math.max(width, height));
          return [Math.round(width * ratio), Math.round(height * ratio)];
        },
      },
    });
  }

  /** Lets the land and its water move for a moment; after that it is a still picture until it is stirred again. */
  private stir(): void {
    this.stirred = performance.now();
    this.land.travel.calm = this.calm;
  }

  private wake(): void {
    if (!this.gone && !this.next)
      this.next = requestAnimationFrame((time) => {
        this.next = 0;
        if (this.frame(time)) this.wake();
      });
  }

  private frame(time: number, seconds?: number): boolean {
    if (this.gone) return false;
    if (performance.now() - this.stirred > STIRS) this.land.travel.calm = true;
    return this.land.frame(time, seconds);
  }

  size(width: number, height: number): void {
    if (width < 1 || height < 1) return;
    this.width = width;
    this.height = height;
    this.land.setSize(width, height, stageOf(width, height).insets, 0);
    if (!this.plan) return;
    this.aim();
    this.frame(performance.now(), 0);
  }

  private aim(): void {
    if (!this.plan) return;
    const cam = viewOf(this.plan, stageOf(this.width, this.height));
    this.home = cam.dist;
    this.land.travel.put(cam);
    this.land.wake();
  }

  look(look: Look): void {
    this.land.setLook(look);
  }

  /** Puts a land on the water. The first time its columns grow out of the bare islands; after that it stands at once. */
  lay(plan: Plan, shown: Shown, grows: boolean): void {
    this.plan = plan;
    this.heights = shown.height;
    this.land.travel.calm = true;
    const bare = { ...shown, height: new Float32Array(shown.height.length).fill(EMPTY) };
    this.land.lay(plan.place, grows && !this.calm ? bare : shown);
    this.aim();
    if (grows) this.show(shown, GROWS);
  }

  show(shown: Shown, seconds: number): void {
    this.stir();
    this.heights = shown.height;
    this.land.show(shown, seconds);
  }

  mark(marks: readonly Mark[]): void {
    this.names.set(marks);
    this.land.wake();
  }

  under(x: number, y: number): Under {
    if (this.land.travelling) return NOTHING;
    const u = this.land.under(x, y);
    return u.island >= 0 ? u : { rank: -1, island: this.names.close(x, y) };
  }

  /** Marks a column, or an island when no column is given. */
  point(u: Under): void {
    this.names.hot = u;
    this.land.point(u.rank, u.island);
  }

  /** Where the top of a column or the middle of an island is on the stage, in pixels. */
  where(x: number, z: number, rank: number): [number, number] | null {
    const p = this.last?.at(x, rank < 0 ? 0 : Math.max(0, this.last.heightOf(rank)), z);
    return p ? [p[0], p[1]] : null;
  }

  /** Turns the land by a hand that moved some pixels, never far from how it lay, with all of it staying in the picture. */
  turn(dx: number, dy: number): void {
    if (!this.plan) return;
    this.stir();
    const { az, el } = this.land.travel.cam;
    const to = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
    const cam = viewOf(
      this.plan,
      stageOf(this.width, this.height),
      to(az - dx * 0.003, -SIDEWAYS, SIDEWAYS),
      to(el + dy * 0.003, LOWEST, HIGHEST),
    );
    this.land.travel.put({ ...cam, dist: Math.max(cam.dist, this.home) });
    this.land.touch();
  }

  lost(): void {
    if (this.gone) return;
    this.gone = true;
    this.hooks.lost();
  }

  dispose(): void {
    this.land.dispose();
    cancelAnimationFrame(this.next);
    this.gone = true;
    this.leave();
  }
}
