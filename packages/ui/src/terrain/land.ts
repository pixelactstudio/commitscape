import {
  Color,
  DataTexture,
  FloatType,
  Frustum,
  GLSL3,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearSRGBColorSpace,
  LinearFilter,
  Matrix4,
  Mesh,
  NearestFilter,
  PlaneGeometry,
  RawShaderMaterial,
  RedFormat,
  RGBAFormat,
  Scene,
  Sphere,
  UnsignedByteType,
  Vector2,
  Vector3,
  Vector4,
  type BufferGeometry,
  type IUniform,
  type PerspectiveCamera,
  type WebGLRenderer,
} from "three";
import {
  fitted,
  FOV,
  frameOf,
  groundAt,
  kept,
  lens,
  panned,
  projector,
  rayAt,
  REST,
  STILL_FOV,
  stillCam,
  Traveller,
  zoomed,
  type Bounds,
  type Cam,
  type Insets,
  type Project,
  type StillView,
} from "./camera";
import { coastOf } from "./coast";
import {
  bordersOf,
  clearBetween,
  EMPTY,
  gridOf,
  hitOf,
  rankAtCentre,
  type Grid,
  type Vec3,
} from "./grid";
import type { Look } from "./look";
import { BEVEL, prism } from "./prism";
import {
  FLOOR_FRAGMENT,
  LAND_FRAGMENT,
  LAND_VERTEX,
  WATER_FRAGMENT,
  WATER_VERTEX,
} from "./shaders";

export type Place = {
  count: number;
  x: Float32Array;
  z: Float32Array;
  region: Int32Array;
};

/** What every file shows: its height over the water (under 0 it lies in it, `EMPTY` it is not there) and its colour, the fourth part how it is drawn: 0 filled, 1 hollow, 2 open at the top. */
export type Shown = { height: Float32Array; colour: Uint8Array };

export type Quality = 0 | 1 | 2;

/** One drawn frame as those who write over it need it: where points are, what lies under a pixel, whether the top of a file can be seen and how bright it is. */
export type Drawn = {
  at: Project;
  pointed: number;
  cam: Cam;
  width: number;
  height: number;
  heightOf: (rank: number) => number;
  hit: (px: number, py: number) => number;
  sees: (rank: number) => boolean;
  shadeOf: (rank: number) => number;
};

export type LandHooks = {
  wake: () => void;
  drawn: (d: Drawn) => void;
  ratio: (r: number) => void;
};

const CHUNK = 3000;
const SUN: Vec3 = [-0.7, 0.66, 0.24];
const DETAIL_PIXELS = 7;
const TIERS: Record<Quality, { sun: number; mirror: number; ratio: number }> = {
  2: { sun: 11, mirror: 9, ratio: 2 },
  1: { sun: 8, mirror: 6, ratio: 1.5 },
  0: { sun: 4, mirror: 0, ratio: 1 },
};
const RESTLESS_SECONDS = 24;
const COAST_REACH = 14;
const SAMPLES = 1500;
const VISIT_ROOM = 1.12;
const CALM_FRAME = 1 / 24;

type Uniforms = Record<string, IUniform>;

type Chunk = { near: Mesh; wide: Mesh; sphere: Sphere };

/** The land in three dimensions: two small tables on the graphics card, one of heights and one of colours, are all that changes, and light, shadow and mirror images are read from them. Draws only when something moved. */
export class Land {
  readonly grid: Grid;
  readonly travel: Traveller;
  readonly bounds: Bounds;
  readonly stats = { frames: 0, calls: 0, triangles: 0, milliseconds: 0 };
  private readonly gl: WebGLRenderer;
  private readonly camera: PerspectiveCamera;
  private readonly hooks: LandHooks;
  private readonly place: Place;
  private readonly scene = new Scene();
  private readonly chunks: Chunk[] = [];
  private readonly materials: RawShaderMaterial[];
  private readonly uniforms: Uniforms;
  private readonly height: DataTexture;
  private readonly colour: DataTexture;
  private readonly coast: DataTexture;
  private readonly geometries: BufferGeometry[] = [];
  private readonly now: Float32Array;
  private from: Shown | null = null;
  private to: Shown | null = null;
  private mix = 1;
  private seconds = 0;
  private tallest = 1;
  private width = 1;
  private tall = 1;
  private inset: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private rest: Cam;
  private still: Cam | null = null;
  private lastTouched = -1e9;
  private lastDrawn = 0;
  private dirty = true;
  private quality: Quality = 2;
  private slow = 0;
  private readonly clear = new Color();
  private readonly frustum = new Frustum();
  private readonly seen = new Matrix4();
  private sample: Float32Array;
  private shored = "";
  private framed = "";
  private visited: { points: ArrayLike<number>; least: number; aim: Cam } | null = null;

  constructor(o: {
    gl: WebGLRenderer;
    camera: PerspectiveCamera;
    place: Place;
    hooks: LandHooks;
    calm: boolean;
    quality?: Quality;
  }) {
    this.gl = o.gl;
    this.gl.outputColorSpace = LinearSRGBColorSpace;
    this.camera = o.camera;
    this.hooks = o.hooks;
    this.place = o.place;
    const { x, z, count, region } = o.place;
    const g = (this.grid = gridOf(x, z));
    this.now = new Float32Array(count).fill(EMPTY);
    this.bounds = {
      minX: x.reduce((a, b) => Math.min(a, b), Infinity),
      maxX: x.reduce((a, b) => Math.max(a, b), -Infinity),
      minZ: z.reduce((a, b) => Math.min(a, b), Infinity),
      maxZ: z.reduce((a, b) => Math.max(a, b), -Infinity),
    };
    this.sample = sampleOf(x, z, () => true);

    this.height = new DataTexture(
      new Float32Array(g.cols * g.rows).fill(EMPTY),
      g.cols,
      g.rows,
      RedFormat,
      FloatType,
    );
    this.colour = new DataTexture(
      new Uint8Array(g.cols * g.rows * 4),
      g.cols,
      g.rows,
      RGBAFormat,
      UnsignedByteType,
    );
    const c = coastOf(x, z, COAST_REACH);
    this.coast = new DataTexture(c.far, c.cols, c.rows, RedFormat, UnsignedByteType);
    for (const t of [this.height, this.colour]) {
      t.minFilter = t.magFilter = NearestFilter;
      t.unpackAlignment = 1;
      t.needsUpdate = true;
    }
    this.coast.minFilter = this.coast.magFilter = LinearFilter;
    this.coast.unpackAlignment = 1;
    this.coast.needsUpdate = true;

    this.uniforms = {
      tHeight: { value: this.height },
      tColour: { value: this.colour },
      tCoast: { value: this.coast },
      uGridMin: { value: new Vector2(g.col, g.row) },
      uGridSize: { value: new Vector2(g.cols, g.rows) },
      uCoast: { value: new Vector4(c.x, c.z, c.width, c.depth) },
      uCoastReach: { value: c.reach },
      uTallest: { value: 1 },
      uSun: { value: new Vector3(...SUN).normalize() },
      uNight: { value: 0 },
      uSheet: { value: new Vector3(1, 1, 1) },
      uShallow: { value: new Vector3(1, 1, 1) },
      uDeep: { value: new Vector3(1, 1, 1) },
      uShade: { value: new Vector3(0.8, 0.85, 0.9) },
      uContour: { value: new Vector3(1, 1, 1) },
      uSpark: { value: new Vector3(1, 1, 1) },
      uInk: { value: new Vector3() },
      uHaze: { value: new Vector2(1e5, 1e6) },
      uSea: { value: 1 },
      uEye: { value: new Vector3() },
      uTime: { value: 0 },
      uBevel: { value: BEVEL },
      uRegions: { value: 0 },
      uPointed: { value: -1 },
      uChosen: { value: -1 },
      uReach: { value: new Vector4(0, 0, 1000, 0) },
    };
    const land = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: LAND_VERTEX,
      fragmentShader: LAND_FRAGMENT,
      uniforms: this.uniforms,
    });
    const water = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: WATER_VERTEX,
      fragmentShader: WATER_FRAGMENT,
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      defines: { LEVEL: "0.0" },
    });
    const floor = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: WATER_VERTEX,
      fragmentShader: FLOOR_FRAGMENT,
      uniforms: this.uniforms,
      defines: { LEVEL: "-1.4" },
    });
    this.materials = [land, water, floor];

    const borders = bordersOf(g, x, z, region);
    const crisp = prism(true);
    const plain = prism(false);
    this.geometries.push(crisp, plain);
    for (let start = 0; start < count; start += CHUNK) {
      const size = Math.min(CHUNK, count - start);
      const cell = new Float32Array(size * 4);
      let cx = 0;
      let cz = 0;
      for (let i = 0; i < size; i++) {
        const r = start + i;
        cell.set([x[r] as number, z[r] as number, r, borders[r] as number], i * 4);
        cx += (x[r] as number) / size;
        cz += (z[r] as number) / size;
      }
      let radius = 0;
      for (let i = 0; i < size; i++)
        radius = Math.max(
          radius,
          Math.hypot((cell[i * 4] as number) - cx, (cell[i * 4 + 1] as number) - cz),
        );
      const cells = new InstancedBufferAttribute(cell, 4);
      const meshOf = (base: BufferGeometry) => {
        const geometry = new InstancedBufferGeometry();
        for (const name of Object.keys(base.attributes))
          geometry.setAttribute(name, base.getAttribute(name));
        geometry.setAttribute("iCell", cells);
        geometry.instanceCount = size;
        this.geometries.push(geometry);
        const mesh = new Mesh(geometry, land);
        mesh.frustumCulled = false;
        this.scene.add(mesh);
        return mesh;
      };
      this.chunks.push({
        near: meshOf(crisp),
        wide: meshOf(plain),
        sphere: new Sphere(new Vector3(cx, 2, cz), radius + 9),
      });
    }
    const plane = new PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.geometries.push(plane);
    for (const material of [floor, water]) {
      const mesh = new Mesh(plane, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = material === water ? 1 : 0;
      this.scene.add(mesh);
    }
    this.scene.matrixWorldAutoUpdate = false;

    this.rest = { x: 0, y: 0, z: 0, dist: 100, az: 0, el: REST, fov: FOV };
    this.travel = new Traveller(this.rest, (cam) =>
      this.above(kept(cam, this.bounds, this.farthest(cam.fov))),
    );
    this.travel.calm = o.calm;
    this.setQuality(o.quality ?? 2);
  }

  private farthest(fov: number): number {
    return lens({ ...this.rest, dist: this.rest.dist * 1.35 }, fov).dist;
  }

  private above(c: Cam): Cam {
    if (!this.to) return c;
    let el = c.el;
    for (let i = 0; i < 24; i++) {
      const { at } = frameOf({ ...c, el });
      const beside = this.heightAt(at[0], at[2]);
      if (at[1] > beside + 0.7 || el > 1.3) break;
      el += 0.05;
    }
    return el === c.el ? c : { ...c, el };
  }

  private heightAt(x: number, z: number): number {
    const rank = rankAtCentre(this.grid, x, z);
    return rank < 0 ? EMPTY : (this.now[rank] as number);
  }

  setQuality(q: Quality): void {
    this.quality = q;
    const t = TIERS[q];
    for (const m of this.materials) {
      m.defines = { ...m.defines, SUN_STEPS: t.sun, MIRROR_STEPS: t.mirror };
      m.needsUpdate = true;
    }
    this.hooks.ratio(t.ratio);
    this.wake();
  }

  setLook(look: Look): void {
    const u = this.uniforms;
    const put = (name: string, c: readonly number[]) =>
      (u[name] as IUniform<Vector3>).value.set(c[0] ?? 0, c[1] ?? 0, c[2] ?? 0);
    put("uSheet", look.sheet);
    put("uShallow", look.shallow);
    put("uDeep", look.deep);
    put("uShade", look.shade);
    put("uContour", look.contour);
    put("uSpark", look.spark);
    put("uInk", look.ink);
    (u.uNight as IUniform<number>).value = look.night ? 1 : 0;
    this.clear.setRGB(...look.sheet);
    this.wake();
  }

  /** Lets the land grow, sink and turn to other colours within some seconds; at once with 0. The coast follows the files that stand, and with `frame` so does the view of the whole land. */
  show(next: Shown, seconds: number, frame = true): void {
    const now = this.current();
    this.to = next;
    this.tallest = Math.max(
      1,
      next.height.reduce((a, b) => Math.max(a, b), 0),
    );
    if (!now || seconds <= 0 || this.travel.calm) {
      this.from = null;
      this.mix = 1;
      this.write(1);
    } else {
      this.from = now;
      this.mix = 0;
      this.seconds = seconds;
      this.tallest = Math.max(
        this.tallest,
        now.height.reduce((a, b) => Math.max(a, b), 0),
      );
    }
    this.shore(next.height, frame);
    this.wake();
  }

  private shore(height: Float32Array, frame: boolean): void {
    const stands = (i: number) => (height[i] as number) > 0;
    let n = 0;
    let sum = 0;
    for (let i = 0; i < height.length; i++)
      if (stands(i)) {
        n++;
        sum = (sum * 31 + i) | 0;
      }
    const key = `${n}:${sum}`;
    const { x, z } = this.place;
    if (key !== this.shored) {
      this.shored = key;
      (this.coast.image.data as Uint8Array).set(coastOf(x, z, COAST_REACH, stands).far);
      this.coast.needsUpdate = true;
    }
    if (!frame || n === 0 || key === this.framed) return;
    this.framed = key;
    const home = this.atHome();
    this.sample = sampleOf(x, z, stands);
    this.rest = fitted(this.sample, 4, this.width, this.tall, this.inset, 0, REST);
    if (home) this.travel.fly(this.rest, 0.6);
  }

  private current(): Shown | null {
    if (!this.to) return null;
    if (this.mix >= 1) return this.to;
    const colour = new Uint8Array(this.place.count * 4);
    const cells = this.colour.image.data as Uint8Array;
    this.grid.cellOf.forEach((cell, i) =>
      colour.set(cells.subarray(cell * 4, cell * 4 + 4), i * 4),
    );
    return { height: this.now.slice(), colour };
  }

  private write(k: number): void {
    const { to, from } = this;
    if (!to) return;
    const heights = this.height.image.data as Float32Array;
    const colours = this.colour.image.data as Uint8Array;
    const cells = this.grid.cellOf;
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i] as number;
      let h = to.height[i] as number;
      if (from && k < 1) {
        const was = from.height[i] as number;
        const a = was <= EMPTY ? -1.2 : was;
        const b = h <= EMPTY ? -1.2 : h;
        h = k <= 0 ? was : a + (b - a) * k;
      }
      this.now[i] = h;
      heights[cell] = h;
      for (let p = 0; p < 4; p++) {
        const b = to.colour[i * 4 + p] as number;
        const a = from && k < 1 && p < 3 ? (from.colour[i * 4 + p] as number) : b;
        colours[cell * 4 + p] = a + (b - a) * k;
      }
    }
    this.height.needsUpdate = true;
    this.colour.needsUpdate = true;
    (this.uniforms.uTallest as IUniform<number>).value = this.tallest;
  }

  /** Sizes the stage. With `still`, the view the still drawing has of the land on a stage this size, the land arrives from exactly where the drawing has it. */
  setSize(width: number, height: number, inset: Insets, still: StillView | null = null): void {
    const first = this.width === 1;
    const home = this.atHome();
    const visited = this.visited && near(this.travel.aim, this.visited.aim) ? this.visited : null;
    this.width = Math.max(1, width);
    this.tall = Math.max(1, height);
    this.inset = inset;
    this.still = still ? stillCam(still, this.width, this.tall) : null;
    this.rest = fitted(this.sample, 4, this.width, this.tall, inset, 0, REST);
    if (first || home) this.travel.put(this.rest);
    else if (visited) this.visit(visited.points, 0.3, visited.least);
    this.wake();
  }

  /** Starts as the still drawing shows the land, flat and from afar, and opens the depth from there. */
  arrive(seconds: number): void {
    this.travel.put(this.rest);
    if (this.travel.calm) return;
    this.travel.cam = this.still ?? lens(this.rest, STILL_FOV);
    this.travel.fly(this.rest, seconds);
    this.touch();
  }

  atHome(): boolean {
    return near(this.travel.aim, this.rest);
  }

  home(seconds = 0.6): void {
    this.travel.fly(this.rest, seconds);
    this.touch();
  }

  /** Travels to a stretch of land, so that what stands of it fills the free part of the stage, from no nearer than `least`; again when the stage changes size, unless the view was moved since. */
  visit(points: ArrayLike<number>, seconds = 0.6, least = 64): void {
    const az = this.travel.aim.az;
    const heights = this.to?.height ?? this.now;
    const standing: number[] = [];
    for (let i = 0; i + 1 < points.length; i += 2) {
      const rank = rankAtCentre(this.grid, points[i] as number, points[i + 1] as number);
      if (rank >= 0 && (heights[rank] as number) > 0)
        standing.push(points[i] as number, points[i + 1] as number);
    }
    const c = fitted(
      standing.length ? standing : points,
      2.5,
      this.width,
      this.tall,
      this.inset,
      az,
      Math.min(REST, 0.6),
    );
    this.travel.fly({ ...c, dist: Math.max(c.dist * VISIT_ROOM, least) }, seconds);
    this.visited = { points, least, aim: { ...this.travel.aim } };
    this.touch();
  }

  /** Stands in front of a file, on the side from which nothing taller hides it. */
  stand(rank: number, seconds = 0.7): void {
    const x = this.place.x[rank] as number;
    const z = this.place.z[rank] as number;
    const heights = this.to?.height ?? this.now;
    const h = Math.max(0, heights[rank] as number);
    const here = this.travel.aim;
    const el = 0.42;
    const dist = Math.min(here.dist, 72 + h * 3);
    const i = this.inset;
    let az = here.az;
    for (let k = 0; k < 16; k++) {
      const turn = Math.ceil(k / 2) * (k % 2 ? 1 : -1) * (Math.PI / 8);
      const cam: Cam = { x, y: h * 0.6, z, dist, az: here.az + turn, el, fov: FOV };
      const eye = frameOf(cam).at;
      if (clearBetween(this.grid, heights, this.tallest, [x, h + 0.05, z], eye)) {
        az = cam.az;
        break;
      }
    }
    this.travel.fly(
      panned(
        { x, y: h * 0.6, z, dist, az, el, fov: FOV },
        (i.left - i.right) / 2,
        (i.top - i.bottom) / 2,
        this.tall,
      ),
      seconds,
    );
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
    const far = this.farthest(c.fov);
    const f = Math.max(5 / c.dist, Math.min(far / c.dist, factor));
    const about =
      px === undefined || py === undefined
        ? null
        : groundAt(this.travel.cam, px, py, this.width, this.tall);
    const next = zoomed(c, f, about);
    if (at === "once") this.travel.put(next);
    else this.travel.ease(next);
    this.touch();
  }

  pan(dx: number, dy: number): void {
    this.travel.ease(panned(this.travel.aim, dx, dy, this.tall));
    this.touch();
  }

  rankAt(px: number, py: number): number {
    const { from, dir } = rayAt(this.travel.cam, px, py, this.width, this.tall);
    return hitOf(this.grid, this.now, this.tallest, from, dir);
  }

  point(rank: number): void {
    const u = this.uniforms.uPointed as IUniform<number>;
    if (u.value === rank) return;
    u.value = rank;
    this.wake();
  }

  choose(rank: number): void {
    const u = this.uniforms.uChosen as IUniform<number>;
    if (u.value === rank) return;
    u.value = rank;
    this.wake();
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
    if (dt > 0.25) return;
    if (dt > 1 / 42) this.slow++;
    else this.slow = Math.max(0, this.slow - 2);
    if (this.slow > 24 && this.quality > 0) {
      this.slow = 0;
      this.setQuality((this.quality - 1) as Quality);
    }
  }

  /** Draws one frame if anything moved since the last, and says whether another should follow. */
  frame(dt: number): boolean {
    const time = performance.now() / 1000;
    const step = Math.min(dt, 0.25);
    const moved = this.travel.step(step);
    let grew = false;
    if (this.mix < 1) {
      this.mix = Math.min(1, this.mix + step / this.seconds);
      const k = this.mix * this.mix * (3 - 2 * this.mix);
      this.write(k);
      if (this.mix >= 1) this.from = null;
      grew = true;
    }
    const busy = moved || grew;
    const alive =
      !this.travel.calm && time - this.lastTouched < RESTLESS_SECONDS && this.place.count < 60_000;
    if (!busy && !this.dirty && !(alive && time - this.lastDrawn >= CALM_FRAME)) return alive;
    if (busy) this.pace(dt);
    this.dirty = false;
    this.lastDrawn = time;
    if (!this.travel.calm) (this.uniforms.uTime as IUniform<number>).value = time % 3600;
    this.draw();
    return busy || alive;
  }

  private draw(): void {
    const started = performance.now();
    const cam = this.travel.cam;
    const { at, up } = frameOf(cam);
    const c = this.camera;
    c.fov = cam.fov;
    c.aspect = this.width / this.tall;
    c.near = Math.max(0.3, cam.dist * 0.04);
    c.far = cam.dist * 14 + 400;
    c.position.set(...at);
    c.up.set(...up);
    c.lookAt(cam.x, cam.y, cam.z);
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    const u = this.uniforms;
    (u.uEye as IUniform<Vector3>).value.set(...at);
    (u.uHaze as IUniform<Vector2>).value.set(cam.dist * 1.02, cam.dist * 1.62);
    const opened = Math.max(0, Math.min(1, (cam.fov - STILL_FOV) / (FOV - STILL_FOV)));
    (u.uSea as IUniform<number>).value = opened * opened * (3 - 2 * opened);
    (u.uReach as IUniform<Vector4>).value.set(cam.x, cam.z, cam.dist * 9 + 200, 0);
    const pixels = this.tall / (2 * cam.dist * Math.tan((cam.fov * Math.PI) / 360));
    (u.uRegions as IUniform<number>).value = Math.max(0, Math.min(1, (pixels - 9) / 9));
    this.seen.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.seen);
    const crisp = pixels >= DETAIL_PIXELS;
    for (const k of this.chunks) {
      const visible = this.frustum.intersectsSphere(k.sphere);
      k.near.visible = visible && crisp;
      k.wide.visible = visible && !crisp;
    }
    this.gl.setClearColor(this.clear, 1);
    this.gl.render(this.scene, c);
    this.stats.frames++;
    this.stats.calls = this.gl.info.render.calls;
    this.stats.triangles = this.gl.info.render.triangles;
    this.stats.milliseconds = performance.now() - started;
    this.hooks.drawn({
      at: projector(cam, this.width, this.tall),
      pointed: (u.uPointed as IUniform<number>).value,
      cam,
      width: this.width,
      height: this.tall,
      heightOf: (rank) => this.now[rank] ?? EMPTY,
      hit: (px, py) => this.rankAt(px, py),
      sees: (rank) =>
        clearBetween(
          this.grid,
          this.now,
          this.tallest,
          [
            this.place.x[rank] as number,
            (this.now[rank] as number) + 0.02,
            this.place.z[rank] as number,
          ],
          at,
        ),
      shadeOf: (rank) => {
        const c = this.colour.image.data as Uint8Array;
        const i = (this.grid.cellOf[rank] as number) * 4;
        return (
          ((c[i] as number) * 0.3 + (c[i + 1] as number) * 0.59 + (c[i + 2] as number) * 0.11) / 255
        );
      },
    });
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.height.dispose();
    this.colour.dispose();
    this.coast.dispose();
  }
}

function near(a: Cam, b: Cam): boolean {
  return (
    Math.hypot(a.x - b.x, a.z - b.z) < b.dist * 0.01 &&
    Math.abs(a.dist / b.dist - 1) < 0.02 &&
    Math.abs(Math.sin(a.az - b.az)) + Math.abs(a.el - b.el) < 0.02
  );
}

function sampleOf(x: Float32Array, z: Float32Array, keep: (i: number) => boolean): Float32Array {
  const kept: number[] = [];
  for (let i = 0; i < x.length; i++) if (keep(i)) kept.push(i);
  const step = Math.max(1, Math.ceil(kept.length / SAMPLES));
  const out = new Float32Array(Math.ceil(kept.length / step) * 2);
  for (let j = 0, k = 0; j < kept.length; j += step, k += 2) {
    out[k] = x[kept[j] as number] as number;
    out[k + 1] = z[kept[j] as number] as number;
  }
  return out;
}
