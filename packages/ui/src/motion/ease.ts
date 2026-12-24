type Curve = readonly [number, number, number, number];

const along = (a: number, b: number, t: number) =>
  ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t;

/** How far along a CSS cubic curve is, from 0 to 1, when `x` of its time has passed. */
export function eased([x1, y1, x2, y2]: Curve, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  let low = 0;
  let high = 1;
  for (let i = 0; i < 24; i++) {
    const middle = (low + high) / 2;
    if (along(x1, x2, middle) < x) low = middle;
    else high = middle;
  }
  return along(y1, y2, (low + high) / 2);
}

/** Calls `draw` before each frame with how far along the curve it is, until `duration` milliseconds have passed; the answer stops it. */
export function run(duration: number, curve: Curve, draw: (t: number) => void): () => void {
  let began: number | null = null;
  let frame = 0;
  const step = (now: number) => {
    began ??= now;
    const passed = Math.min(1, (now - began) / duration);
    if (passed < 1) frame = requestAnimationFrame(step);
    draw(eased(curve, passed));
  };
  frame = requestAnimationFrame(step);
  return () => cancelAnimationFrame(frame);
}
