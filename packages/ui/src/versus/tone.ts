import type { Mark } from "../sheet/tones";

export type Side = "a" | "b";

const TEAL_STEPS = [0, 24, 46, 72, 100];

/** The colours of one side of a Versus: purple for the first person (you), teal for the other, from the photo's ring to the last meter. */
export const SIDE: Record<
  Side,
  {
    tone: Mark;
    badge: Mark;
    fill: string;
    soft: string;
    ink: string;
    heat: (step: number) => string;
  }
> = {
  a: {
    tone: "brand",
    badge: "violet",
    fill: "var(--data)",
    soft: "var(--brand-200)",
    ink: "var(--brand-700)",
    heat: (s) => `var(--heat-${Math.max(0, Math.min(5, s))})`,
  },
  b: {
    tone: "teal",
    badge: "teal",
    fill: "var(--cat-teal)",
    soft: "color-mix(in oklab, var(--cat-teal) 38%, var(--heat-0))",
    ink: "var(--cat-teal-ink)",
    heat: (s) =>
      s >= 5
        ? "color-mix(in oklab, var(--cat-teal) 62%, var(--color-text-primary))"
        : `color-mix(in oklab, var(--cat-teal) ${TEAL_STEPS[Math.max(0, s)] ?? 0}%, var(--heat-0))`,
  },
};

/** Who leads one view: the higher number, or the lower where lower is better; a tie when equal; nobody when either is unknown or both are nought. */
export function winnerOf(d: {
  a: number | null;
  b: number | null;
  lowerWins?: boolean;
  winner?: Side | "tie" | null;
}): Side | "tie" | null {
  if (d.a === 0 && d.b === 0) return null;
  if (d.winner !== undefined) return d.winner;
  if (d.a === null || d.b === null) return null;
  if (d.a === d.b) return "tie";
  return d.a > d.b !== !!d.lowerWins ? "a" : "b";
}
