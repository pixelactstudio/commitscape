import { WebGLRenderer } from "three";
import { EMPTY } from "../terrain/grid";
import { Land, type Drawn, type Shown, type Under } from "../terrain/land";
import { Lettering, type Mark } from "../terrain/lettering";
import type { Look } from "../terrain/look";
import { columnBoxes, placeNames } from "./names";
import type { Plan } from "./plan";
import { stageOf, viewOf } from "./view";

const SHARPEST = 2;
const WIDEST = 4096;
const CLOSES_AFTER = 8000;
const SIDEWAYS = 0.5;
const LOWEST = 0.42;
const HIGHEST = 1.0;
const STIRS = 1600;
const GROWS = 0.9;
const EDGE = 4;
const NOTHING: Under = { rank: -1, island: -1 };

const bySoftware = (gl: WebGLRenderer): boolean => {
  const context = gl.getContext();
  const info = context.getExtension("WEBGL_debug_renderer_info");
  const name = context.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : context.RENDERER);
  return /swiftshader|llvmpipe|software/i.test(String(name));
};

/** The one renderer of a page. Every small land is drawn on it in turn and copied to its own canvas, so a page with many of them has one context, and a land at rest is only a picture. */
class Studio {
  readonly gl: WebGLRenderer;
  readonly soft: boolean;
  readonly views = new Set<SmallLand>();
  private readonly awake = new Set<SmallLand>();
  private width = 1;
  private height = 1;
  private next = 0;
  private before = 0;
  private closing: ReturnType<typeof setTimeout> | null = null;
  private closed = false;

  constructor() {
    this.gl = new WebGLRenderer({ antialias: true, alpha: false, stencil: false });
    this.gl.setPixelRatio(1);
    this.gl.setScissorTest(true);
    this.soft = bySoftware(this.gl);
    this.gl.domElement.addEventListener("webglcontextlost", () => {
      const views = [...this.views];
      this.close();
      for (const v of views) v.lost();
    });
  }

  add(view: SmallLand): void {
    if (this.closing) clearTimeout(this.closing);
    this.closing = null;
    this.views.add(view);
  }

  remove(view: SmallLand): void {
    this.views.delete(view);
    this.awake.delete(view);
    if (this.views.size === 0 && !this.closing)
      this.closing = setTimeout(() => this.close(), CLOSES_AFTER);
  }

  private close(): void {
    if (this.closed) return;
    this.closed = true;
    if (studio === this) studio = null;
    if (this.closing) clearTimeout(this.closing);
    cancelAnimationFrame(this.next);
    this.awake.clear();
    this.views.clear();
    this.gl.dispose();
    this.gl.forceContextLoss();
  }

  wake(view: SmallLand): void {
    this.awake.add(view);
    if (!this.next) this.next = requestAnimationFrame((t) => this.run(t));
  }

  private run(time: number): void {
    this.next = 0;
    const dt = this.before ? Math.min(1, (time - this.before) / 1000) : 1 / 60;
    this.before = time;
    for (const v of [...this.awake]) {
      this.awake.delete(v);
      if (v.frame(dt)) this.awake.add(v);
    }
    if (this.awake.size && !this.next) this.next = requestAnimationFrame((t) => this.run(t));
    else if (!this.awake.size) this.before = 0;
  }

  /** Makes room for a picture of some pixels in the corner of the renderer's canvas, which only ever grows. */
  aim(width: number, height: number): void {
    if (width > this.width || height > this.height) {
      this.width = Math.max(this.width, width);
      this.height = Math.max(this.height, height);
      this.gl.setSize(this.width, this.height, false);
    }
    this.gl.setViewport(0, 0, width, height);
    this.gl.setScissor(0, 0, width, height);
  }

  copy(to: HTMLCanvasElement, width: number, height: number): void {
    if (to.width !== width) to.width = width;
    if (to.height !== height) to.height = height;
    to.getContext("2d")?.drawImage(
      this.gl.domElement,
      0,
      this.height - height,
      width,
      height,
      0,
      0,
      width,
      height,
    );
  }
}

let studio: Studio | null = null;

export type SmallLandHooks = {
  pick: (island: number) => void;
  drawn: () => void;
  lost: () => void;
};

/** One small land on a page: the land of Terrain on the shared renderer, its picture on a canvas of the page and its names over it. */
export class SmallLand {
  private readonly canvas: HTMLCanvasElement;
  private readonly hooks: SmallLandHooks;
  private readonly studio: Studio;
  private readonly land: Land;
  private readonly names: Lettering;
  private readonly calm: boolean;
  private width = 1;
  private height = 1;
  private ratio = 1;
  private gone = false;
  private last: Drawn | null = null;
  private stirred = 0;
  private plan: Plan | null = null;
  private heights: Shown["height"] | null = null;
  private home = 0;

  constructor(o: {
    canvas: HTMLCanvasElement;
    over: HTMLElement;
    calm: boolean;
    hooks: SmallLandHooks;
  }) {
    this.canvas = o.canvas;
    this.hooks = o.hooks;
    this.calm = o.calm;
    this.studio = studio ??= new Studio();
    this.studio.add(this);
    this.names = new Lettering(o.over, o.hooks.pick, (asks, taken, d) =>
      placeNames(
        asks,
        this.plan && this.heights ? columnBoxes(this.plan.place, this.heights, d.at, d.cam) : [],
        taken,
        [EDGE, 0, d.width - EDGE, d.height - 1],
      ),
    );
    this.land = new Land({
      gl: this.studio.gl,
      calm: o.calm,
      quality: this.studio.soft ? 0 : 2,
      hooks: {
        wake: () => this.wake(),
        drawn: (d) => this.drawn(d),
        ratio: (r) => {
          this.ratio = r;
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
    if (!this.gone) this.studio.wake(this);
  }

  private get sharp(): number {
    const wanted = Math.min(window.devicePixelRatio || 1, this.ratio, SHARPEST);
    return Math.min(wanted, WIDEST / Math.max(this.width, this.height));
  }

  frame(dt: number): boolean {
    if (this.gone) return false;
    if (performance.now() - this.stirred > STIRS) this.land.travel.calm = true;
    const k = this.sharp;
    this.studio.aim(Math.round(this.width * k), Math.round(this.height * k));
    return this.land.frame(dt);
  }

  private drawn(d: Drawn): void {
    this.last = d;
    const k = this.sharp;
    this.studio.copy(this.canvas, Math.round(this.width * k), Math.round(this.height * k));
    this.names.draw(d, this.land.travelling, 0, 0);
    this.hooks.drawn();
  }

  size(width: number, height: number): void {
    if (width < 1 || height < 1) return;
    this.width = width;
    this.height = height;
    this.land.setSize(width, height, stageOf(width, height).insets, 0);
    if (!this.plan) return;
    this.aim();
    this.frame(0);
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
    if (this.gone) return;
    this.gone = true;
    this.studio.remove(this);
  }
}
