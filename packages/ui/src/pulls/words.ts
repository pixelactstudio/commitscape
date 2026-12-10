import { spanParts } from "./model";

/** A length of time in the fewest letters: "45min", "19h", "1.4d", "2.3mo". */
export function short(seconds: number): string {
  const [n, unit] = spanParts(seconds);
  return `${n}${unit}`;
}
