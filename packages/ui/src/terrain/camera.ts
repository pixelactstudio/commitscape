import type { Vec3 } from "./grid";

export type Cam = {
  x: number;
  y: number;
  z: number;
  dist: number;
  az: number;
  el: number;
  fov: number;
};

export type Bounds = { minX: number; maxX: number; minZ: number; maxZ: number };

export type Insets = { top: number; right: number; bottom: number; left: number };

const DEGREE = Math.PI / 180;

export const FOV = 20;
export const REST = Math.asin(0.6);
const LOWEST = 9 * DEGREE;
const HIGHEST = 84 * DEGREE;
const NEAREST = 5;

const half = (c: Cam) => Math.tan((c.fov * DEGREE) / 2);

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** Where the camera is and the way it looks: ahead, to its right and up. */
export function frameOf(c: Cam): { at: Vec3; ahead: Vec3; right: Vec3; up: Vec3 } {
  const sa = Math.sin(c.az);
  const ca = Math.cos(c.az);
  const se = Math.sin(c.el);
  const ce = Math.cos(c.el);
  return {
    at: [c.x + sa * ce * c.dist, c.y + se * c.dist, c.z + ca * ce * c.dist],
    ahead: [-sa * ce, -se, -ca * ce],
    right: [ca, 0, -sa],
    up: [-sa * se, ce, -ca * se],
  };
}

/** The matrix that puts what the camera sees, from `near` to `far`, on a stage `aspect` times as wide as it is high, column by column as WebGL reads it. */
export function projectionOf(fov: number, aspect: number, near: number, far: number): number[] {
  const f = 1 / Math.tan((fov * DEGREE) / 2);
  const deep = far - near;
  return [
    ...[f / aspect, 0, 0, 0],
    ...[0, f, 0, 0],
    ...[0, 0, -(far + near) / deep, -1],
    ...[0, 0, (-2 * far * near) / deep, 0],
  ];
}

/** The matrix that turns the land to how the camera sees it, column by column as WebGL reads it. */
export function viewOf(c: Cam): number[] {
  const { at, ahead, right, up } = frameOf(c);
  return [
    ...[right[0], up[0], -ahead[0], 0],
    ...[right[1], up[1], -ahead[1], 0],
    ...[right[2], up[2], -ahead[2], 0],
    ...[-dot(right, at), -dot(up, at), dot(ahead, at), 1],
  ];
}

export type Project = (x: number, y: number, z: number) => [number, number, number];

/** Where points of the land are on a stage of `width` by `height` pixels, with how far from the camera they lie. */
export function projector(c: Cam, width: number, height: number): Project {
  const { at, ahead, right, up } = frameOf(c);
  const unit = height / 2 / half(c);
  return (x, y, z) => {
    const v: Vec3 = [x - at[0], y - at[1], z - at[2]];
    const far = Math.max(1e-3, dot(v, ahead));
    return [
      width / 2 + (dot(v, right) / far) * unit,
      height / 2 - (dot(v, up) / far) * unit,
      dot(v, ahead),
    ];
  };
}

/** The ray from the camera through a pixel of the stage. */
export function rayAt(
  c: Cam,
  px: number,
  py: number,
  width: number,
  height: number,
): { from: Vec3; dir: Vec3 } {
  const { at, ahead, right, up } = frameOf(c);
  const unit = (2 * half(c)) / Math.max(1, height);
  const a = (px - width / 2) * unit;
  const b = (height / 2 - py) * unit;
  return {
    from: at,
    dir: [
      ahead[0] + right[0] * a + up[0] * b,
      ahead[1] + right[1] * a + up[1] * b,
      ahead[2] + right[2] * a + up[2] * b,
    ],
  };
}

/** The point of the water under a pixel, or null when the pixel shows the sky or water too far to hold on to. */
export function groundAt(
  c: Cam,
  px: number,
  py: number,
  width: number,
  height: number,
  y = 0,
): [number, number] | null {
  const { from, dir } = rayAt(c, px, py, width, height);
  if (dir[1] > -0.06) return null;
  const t = (y - from[1]) / dir[1];
  return t > 0 ? [from[0] + dir[0] * t, from[2] + dir[2] * t] : null;
}

/** The camera moved closer or away by a factor, with one point of the ground staying under the same pixel. */
export function zoomed(c: Cam, factor: number, about: [number, number] | null): Cam {
  const [x, z] = about ?? [c.x, c.z];
  return {
    ...c,
    dist: c.dist * factor,
    x: x + (c.x - x) * factor,
    z: z + (c.z - z) * factor,
    y: c.y * factor,
  };
}

/** The camera shifted over the ground by pixels of the stage. */
export function panned(c: Cam, dx: number, dy: number, height: number): Cam {
  const unit = (2 * c.dist * half(c)) / Math.max(1, height);
  const deep = unit / Math.max(0.3, Math.sin(c.el));
  const ca = Math.cos(c.az);
  const sa = Math.sin(c.az);
  return {
    ...c,
    x: c.x - ca * dx * unit - sa * dy * deep,
    z: c.z + sa * dx * unit - ca * dy * deep,
  };
}

/** The camera from which points of the land fill the part of the stage that nothing covers, seen from `az` and `el`; `tall` is how high the land stands at each of them. */
export function fitted(
  points: ArrayLike<number>,
  tall: number | ArrayLike<number>,
  width: number,
  height: number,
  inset: Insets,
  az: number,
  el: number,
  fov = FOV,
): Cam {
  let x = 0;
  let z = 0;
  let top = 0;
  const n = points.length / 2;
  const over = (i: number) => (typeof tall === "number" ? tall : (tall[i] ?? 0));
  for (let i = 0; i < n; i++) top = Math.max(top, over(i));
  for (let i = 0; i < n; i++) {
    x += (points[i * 2] as number) / n;
    z += (points[i * 2 + 1] as number) / n;
  }
  let reach = 0;
  for (let i = 0; i < n; i++)
    reach = Math.max(
      reach,
      Math.hypot((points[i * 2] as number) - x, (points[i * 2 + 1] as number) - z),
    );
  const w = Math.max(60, width - inset.left - inset.right);
  const h = Math.max(60, height - inset.top - inset.bottom);
  const start = (reach + top) / Math.tan((fov * DEGREE) / 2);
  let c: Cam = { x, y: 0, z, dist: Math.max(NEAREST, start), az, el, fov };
  if (n === 0) return { ...c, dist: 20 };
  for (let pass = 0; pass < 12; pass++) {
    const at = projector(c, width, height);
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < n; i++)
      for (const y of [0, over(i)]) {
        const p = at(points[i * 2] as number, y, points[i * 2 + 1] as number);
        x0 = Math.min(x0, p[0]);
        x1 = Math.max(x1, p[0]);
        y0 = Math.min(y0, p[1]);
        y1 = Math.max(y1, p[1]);
      }
    c = panned(c, inset.left + w / 2 - (x0 + x1) / 2, inset.top + h / 2 - (y0 + y1) / 2, height);
    const k = Math.max((x1 - x0) / w, (y1 - y0) / h);
    c.dist = Math.max(NEAREST, c.dist * Math.max(0.3, Math.min(3, k)));
  }
  return c;
}

/** Keeps the camera over the land, above the water and no farther than `far`. */
export function kept(c: Cam, b: Bounds, far: number): Cam {
  const pad = Math.max(6, 0.12 * Math.max(b.maxX - b.minX, b.maxZ - b.minZ));
  const dist = Math.max(NEAREST, Math.min(far, c.dist));
  const near = 1 - Math.min(1, Math.max(0, (dist - 30) / Math.max(30, far * 0.7 - 30)));
  const low = mix(24 * DEGREE, LOWEST, near);
  return {
    ...c,
    x: Math.max(b.minX - pad, Math.min(b.maxX + pad, c.x)),
    z: Math.max(b.minZ - pad, Math.min(b.maxZ + pad, c.z)),
    y: Math.max(0, c.y),
    dist,
    el: Math.max(low, Math.min(HIGHEST, c.el)),
  };
}

const change = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

const turn = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

type Flight = { from: Cam; to: Cam; t: number; seconds: number };

/** The camera's movement: held by a hand it follows at once, asked for a place it flies there, let go it glides to a stop. */
export class Traveller {
  cam: Cam;
  private goal: Cam;
  private flight: Flight | null = null;
  private glide: [number, number] = [0, 0];
  calm = false;
  private readonly keep: (c: Cam) => Cam;

  constructor(cam: Cam, keep: (c: Cam) => Cam) {
    this.cam = cam;
    this.goal = cam;
    this.keep = keep;
  }

  get moving(): boolean {
    return (
      this.flight !== null ||
      Math.hypot(...this.glide) > 1e-3 ||
      Math.abs(this.goal.dist / this.cam.dist - 1) > 5e-4 ||
      Math.hypot(this.goal.x - this.cam.x, this.goal.z - this.cam.z, this.goal.y - this.cam.y) >
        this.cam.dist * 2e-4 ||
      Math.abs(turn(this.cam.az, this.goal.az)) + Math.abs(this.goal.el - this.cam.el) > 4e-4
    );
  }

  get aim(): Cam {
    return this.flight?.to ?? this.goal;
  }

  put(c: Cam): void {
    this.flight = null;
    this.glide = [0, 0];
    this.cam = this.goal = this.keep(c);
  }

  /** Moves everything it knows over the ground, so that the same view stands when the ground is numbered from another place. */
  shift(dx: number, dz: number): void {
    const moved = (c: Cam): Cam => ({ ...c, x: c.x + dx, z: c.z + dz });
    this.cam = moved(this.cam);
    this.goal = moved(this.goal);
    if (this.flight)
      this.flight = { ...this.flight, from: moved(this.flight.from), to: moved(this.flight.to) };
  }

  ease(c: Cam): void {
    if (this.calm) return this.put(c);
    this.flight = null;
    this.glide = [0, 0];
    this.goal = this.keep({ ...c, fov: this.cam.fov });
  }

  fly(c: Cam, seconds: number): void {
    const to = this.keep(c);
    if (this.calm || seconds <= 0) return this.put(to);
    this.glide = [0, 0];
    this.goal = to;
    this.flight = { from: this.cam, to, t: 0, seconds };
  }

  let(vx: number, vz: number): void {
    if (!this.calm) this.glide = [vx, vz];
  }

  step(dt: number): boolean {
    if (!this.moving) return false;
    const f = this.flight;
    if (f) {
      f.t = Math.min(1, f.t + dt / f.seconds);
      const k = change(f.t);
      const way = Math.hypot(f.to.x - f.from.x, f.to.z - f.from.z);
      const lift =
        1 + Math.sin(Math.PI * k) * Math.min(0.5, (0.22 * way) / Math.max(f.from.dist, f.to.dist));
      const fov = mix(f.from.fov, f.to.fov, k);
      const scale = Math.exp(
        mix(Math.log(f.from.dist * half(f.from)), Math.log(f.to.dist * half(f.to)), k),
      );
      this.cam = {
        x: mix(f.from.x, f.to.x, k),
        y: mix(f.from.y, f.to.y, k),
        z: mix(f.from.z, f.to.z, k),
        dist: (scale * lift) / Math.tan((fov * DEGREE) / 2),
        az: f.from.az + turn(f.from.az, f.to.az) * k,
        el: mix(f.from.el, f.to.el, k),
        fov,
      };
      if (f.t >= 1) {
        this.flight = null;
        this.cam = this.goal = f.to;
      }
      return true;
    }
    if (Math.hypot(...this.glide) > 1e-3) {
      const [vx, vz] = this.glide;
      this.cam = this.goal = this.keep({
        ...this.cam,
        x: this.cam.x + vx * dt,
        z: this.cam.z + vz * dt,
      });
      const slow = Math.exp(-dt / 0.16);
      this.glide = [vx * slow, vz * slow];
      if (Math.hypot(...this.glide) < this.cam.dist * 0.01) this.glide = [0, 0];
      return true;
    }
    const k = 1 - Math.exp(-dt / 0.075);
    const c = this.cam;
    const g = this.goal;
    this.cam = {
      x: mix(c.x, g.x, k),
      y: mix(c.y, g.y, k),
      z: mix(c.z, g.z, k),
      dist: mix(c.dist, g.dist, k),
      az: c.az + turn(c.az, g.az) * k,
      el: mix(c.el, g.el, k),
      fov: g.fov,
    };
    if (!this.moving) this.cam = g;
    return true;
  }
}
