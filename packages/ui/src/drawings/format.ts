export const DAY = 864e5;

export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export const written = (n: number): string => (Number.isInteger(n) ? num(n) : String(n));

export const num = (n: number): string =>
  Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** A number where room is short: in full under 10,000, then in k or M. */
export function short(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, "")}M`;
  if (n >= 1e4) return `${Math.round(n / 1e3)}k`;
  return num(n);
}

export const count = (n: number, one: string, many = `${one}s`): string =>
  `${num(n)} ${n === 1 ? one : many}`;

/** The date `days` after the ISO date `start`, in UTC. */
export const dayOf = (start: string, days: number): Date =>
  new Date(Date.parse(start) + days * DAY);

/** "17 August", with the year when asked. */
export function dayName(date: Date, year = false): string {
  const name = `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
  return year ? `${name} ${date.getUTCFullYear()}` : name;
}

export const monthShort = (month: number): string => MONTHS[month]!.slice(0, 3);

/** "3h 40m", "5d 2h": a wait in hours, rounded the way it is read. */
export function hours(h: number): string {
  const minutes = Math.round(h * 60);
  if (minutes < 60) return `${minutes}m`;
  if (h < 24) {
    const whole = Math.floor(minutes / 60);
    const rest = Math.round((minutes % 60) / 10) * 10;
    return rest === 60 ? `${whole + 1}h` : `${whole}h${rest ? ` ${rest}m` : ""}`;
  }
  const total = Math.round(h);
  const days = Math.floor(total / 24);
  const rest = total % 24;
  return `${days}d${rest ? ` ${rest}h` : ""}`;
}

export type Mark = { at: number; text: string };

/**
 * The months, or the years, that fit under `width` pixels of the days from `from` to `to`.
 * Positions are day numbers counted from `start`.
 */
export function dateMarks(
  start: string,
  from: number,
  to: number,
  width: number,
  gap = 36,
  least = 1,
): Mark[] {
  const span = to - from;
  if (span <= 0 || width <= 0) return [];
  const perMonth = (width / span) * 30.44;
  const years = span > 400;
  const room = years ? Math.max(gap, 34) : gap;
  const every =
    [1, 3, 6, 12, 24, 36, 60, 96, 120].find((k) => k >= least && k * perMonth >= room) ?? 120;
  const first = dayOf(start, from);
  let year = first.getUTCFullYear();
  let month = first.getUTCMonth() + (first.getUTCDate() > 1 ? 1 : 0);
  const origin = Date.parse(start);
  const out: Mark[] = [];
  for (;;) {
    const time = Date.UTC(year, month, 1);
    const at = Math.round((time - origin) / DAY);
    if (at >= to) break;
    const date = new Date(time);
    const m = date.getUTCMonth();
    const y = date.getUTCFullYear();
    if (every < 12) {
      if (m % every === 0) out.push({ at, text: m === 0 && years ? String(y) : monthShort(m) });
    } else if (m === 0 && y % (every / 12) === 0) {
      out.push({ at, text: String(y) });
    }
    month++;
  }
  return out;
}

const CHAR = 6.2;

/** A long name shortened to `width` pixels, keeping the part that tells it apart. */
export function fit(name: string, width: number, perChar = CHAR): string {
  const room = Math.floor(width / perChar);
  if (name.length <= room) return name;
  if (room < 3) return "…";
  const slash = name.lastIndexOf("/");
  if (slash > 0 && name.length - slash <= room - 1) return `…${name.slice(slash)}`;
  const head = Math.ceil((room - 1) / 2);
  return `${name.slice(0, head)}…${name.slice(name.length - (room - 1 - head))}`;
}

/** A path that fits `width` pixels with its first folder and its last ones kept, since those tell paths apart: `apps/…/components`. */
export function fitPath(name: string, width: number, perChar = CHAR): string {
  const room = Math.floor(width / perChar);
  if (name.length <= room) return name;
  const parts = name.split("/");
  if (parts.length < 3) return fit(name, width, perChar);
  const head = parts[0]!;
  let tail = parts.at(-1)!;
  for (let i = parts.length - 2; i >= 1; i--) {
    const next = `${parts[i]}/${tail}`;
    if (head.length + 3 + next.length > room) break;
    tail = next;
  }
  const out = `${head}/…/${tail}`;
  return out.length <= room ? out : fit(name, width, perChar);
}

export const textWidth = (text: string, perChar = CHAR): number => text.length * perChar;

/** Which labels can be written without touching: both ends of the scale first, then from the left. */
export function spaced(boxes: readonly (readonly [number, number])[], gap = 6): boolean[] {
  const kept = boxes.map(() => false);
  const order = [...boxes.keys()];
  if (order.length > 1) order.splice(1, 0, order.pop()!);
  for (const i of order) {
    const [left, right] = boxes[i]!;
    kept[i] = boxes.every(([a, b], j) => !kept[j] || right + gap <= a || left >= b + gap);
  }
  return kept;
}
