import type { Palette, Token } from "./palette";

export const f = (x: number): number => Math.round(x * 10) / 10;

export const escapeXml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function fill(p: Palette, token: Token, opacity = 1): string {
  const ink = p.of(token);
  const alpha = Math.round(ink.opacity * opacity * 100) / 100;
  return `fill="${ink.color}"${alpha < 1 ? ` fill-opacity="${alpha}"` : ""}`;
}

export function stroke(p: Palette, token: Token, width = 1, opacity = 1): string {
  const ink = p.of(token);
  const alpha = Math.round(ink.opacity * opacity * 100) / 100;
  return `stroke="${ink.color}" stroke-width="${f(width)}"${alpha < 1 ? ` stroke-opacity="${alpha}"` : ""}`;
}

/** A path that is only outlined unless its paint fills it. */
export const path = (d: string, paint: string): string =>
  d ? `<path d="${d}"${paint.includes('fill="') ? "" : ' fill="none"'} ${paint}/>` : "";

export const rect = (x: number, y: number, w: number, h: number, paint: string, r = 0): string =>
  `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"${r ? ` rx="${f(r)}"` : ""} ${paint}/>`;

export const group = (x: number, y: number, inner: string): string =>
  inner ? `<g transform="translate(${f(x)} ${f(y)})">${inner}</g>` : "";

/** The stops of the four hill ramps the design draws with. */
export type Ramp = "amount" | "crest";

const STOPS: Record<Ramp, readonly [number, Token, number][]> = {
  amount: [
    [0, "data-amount-2", 0],
    [0.12, "data-amount-3", 0.45],
    [0.38, "data-amount-4", 0.7],
    [0.68, "data-amount-5", 0.85],
    [1, "data-amount-6", 0.95],
  ],
  crest: [
    [0, "data-amount-4", 1],
    [0.2, "data-amount-5", 1],
    [0.6, "data-amount-6", 1],
    [1, "data-amount-7", 1],
  ],
};

/** Gradients of one Card, each with its own id. */
export function gradients(p: Palette) {
  let defs = "";
  let next = 0;
  return {
    add(ramp: Ramp, from: number, to: number, across = false): string {
      const id = `cs-g${next++}`;
      const axis = across
        ? `x1="${f(from)}" y1="0" x2="${f(to)}" y2="0"`
        : `x1="0" y1="${f(from)}" x2="0" y2="${f(to)}"`;
      const stops = STOPS[ramp]
        .map(([offset, token, opacity]) => {
          const ink = p.of(
            ramp === "amount" && offset === 1 && p.theme === "dark" ? "data-amount-7" : token,
          );
          return `<stop offset="${offset}" stop-color="${ink.color}" stop-opacity="${opacity}"/>`;
        })
        .join("");
      defs += `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" ${axis}>${stops}</linearGradient>`;
      return `url(#${id})`;
    },
    get defs() {
      return defs;
    },
  };
}

export type Gradients = ReturnType<typeof gradients>;
