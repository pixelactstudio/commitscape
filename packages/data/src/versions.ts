import type { Step } from "./types";

const numbers = (version: string) =>
  version
    .replace(/^[^\d]*/, "")
    .split(/[.+-]/)
    .map((part) => Number(part) || 0);

const newer = (a: string, b: string) => {
  const x = numbers(a);
  const y = numbers(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  }
  return false;
};

/** The lowest version that fixes every known vulnerability that has a fix. */
export function fixedIn(d: { vulns: readonly { fixed: string | null }[] }): string | null {
  return d.vulns.reduce<string | null>(
    (best, v) => (v.fixed && (best === null || newer(v.fixed, best)) ? v.fixed : best),
    null,
  );
}

const EXACT = /^\s*[v=]?\d+(?:\.\d+)*(?:[-+][\w.+-]*)?\s*$/i;

/** How large an upgrade from one exact version to a later one is, a leading 0 counting the next number as the major; null when the first is a range or not the older one. */
export function upgradeStep(from: string, to: string): Step | null {
  if (!EXACT.test(from) || !EXACT.test(to) || !newer(to, from)) return null;
  const [a, b] = [numbers(from), numbers(to)];
  const skip = !a[0] && !b[0] ? 1 : 0;
  if ((a[skip] ?? 0) !== (b[skip] ?? 0)) return "major";
  return (a[skip + 1] ?? 0) !== (b[skip + 1] ?? 0) ? "minor" : "patch";
}
