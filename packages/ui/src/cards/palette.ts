export type CardTheme = "light" | "dark";

export const CARD_COLOURS = ["land", "sea", "ink"] as const;

export type CardColour = (typeof CARD_COLOURS)[number];

export const CARD_TOKENS = {
  "surface-sheet": ["#ffffff", "#121512"],
  "surface-selected": ["#e6ece4", "#222822"],
  "line-subtle": ["#ebefea", "#1d221d"],
  "line-default": ["#dbe1d9", "#2a302a"],
  "line-strong": ["#c3cbc1", "#3d453d"],
  "line-control": ["#878f86", "#656e65"],
  "text-primary": ["#141814", "#eef2ed"],
  "text-secondary": ["#4b524a", "#aab1a9"],
  "text-tertiary": ["#616960", "#8b938a"],
  "text-inverse": ["#ffffff", "#101310"],
  "text-on-mid": ["#141814", "#101310"],
  "data-amount-1": ["#f2efcc", "#112b2e"],
  "data-amount-2": ["#d9daa8", "#184648"],
  "data-amount-3": ["#a8bf8e", "#256763"],
  "data-amount-4": ["#619c82", "#42897a"],
  "data-amount-5": ["#2c756f", "#72aa86"],
  "data-amount-6": ["#125053", "#bbc986"],
  "data-amount-7": ["#042d34", "#f1eab0"],
  "data-old-1": ["#969e66", "#c8cc94"],
  "data-old-2": ["#b3b886", "#9fa36f"],
  "data-old-3": ["#cbcda2", "#777a50"],
  "data-old-4": ["#e4e4c9", "#545636"],
  "data-track": ["#e9eee6", "#212621"],
  "data-rest": ["#aeb6ac", "#646c64"],
  "data-held": ["#b7c2b4", "#56615a"],
  "data-ground": ["#d3dacf", "#333b34"],
  "data-shoal": ["#edf1ea", "#1a201c"],
  "data-quiet": ["#d9b234", "#ecc94f"],
  "data-you": ["#4a52dc", "#93a4ff"],
  "data-you-soft": ["#e5e8fd", "#20264a"],
  "data-you-line": ["#2a2f9e", "#d3daff"],
  "data-shade-near": ["#0000001f", "#00000038"],
  "data-shade-far": ["#00000042", "#0000006b"],
  "data-veil": ["#ffffff24", "#12151247"],
  "status-act": ["#b3200f", "#ff7a5c"],
  "brand-mark": ["#125053", "#2c756f"],
} as const satisfies Record<string, readonly [string, string]>;

export type Token = keyof typeof CARD_TOKENS;

export type Ink = { color: string; opacity: number };

const channels = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));

/** One colour mixed into another, so a see-through fill can be drawn as one opaque shape. */
export const blend = (from: string, to: string, t: number): string => {
  const a = channels(from);
  const b = channels(to);
  return `#${a
    .map((v, i) =>
      Math.round(v + (b[i]! - v) * t)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
};

const inkOf = (hex: string): Ink =>
  hex.length === 9
    ? {
        color: hex.slice(0, 7),
        opacity: Math.round((Number.parseInt(hex.slice(7), 16) / 255) * 100) / 100,
      }
    : { color: hex, opacity: 1 };

export type Palette = {
  theme: CardTheme;
  colour: CardColour;
  of: (token: Token) => Ink;
};

/** The colours a Card is drawn in: the design's tokens for its theme, the amounts replaced for Sea and Ink. */
export function paletteOf(theme: CardTheme, colour: CardColour = "land"): Palette {
  const at = theme === "dark" ? 1 : 0;
  const hex = (token: Token) => CARD_TOKENS[token][at];
  const base =
    colour === "sea" ? hex("data-you") : colour === "ink" ? hex("text-primary") : undefined;
  return {
    theme,
    colour,
    of(token) {
      if (base) {
        const sheet = hex("surface-sheet");
        const amount = /^data-amount-(\d)$/.exec(token);
        if (amount) {
          const t = (Number(amount[1]) - 1) / 6;
          return {
            color: blend(sheet, base, colour === "sea" ? 0.14 + t * 0.86 : 0.1 + t * 0.72),
            opacity: 1,
          };
        }
        const old = /^data-old-(\d)$/.exec(token);
        if (old)
          return { color: blend(sheet, hex("data-rest"), 1.05 - Number(old[1]) * 0.2), opacity: 1 };
      }
      return inkOf(hex(token));
    },
  };
}
