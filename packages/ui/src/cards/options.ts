import type { CardShape } from "./kinds";
import { CARD_COLOURS, type CardColour, type CardTheme } from "./palette";

export type CardOptions = {
  colour: CardColour;
  photo: boolean;
  shape: CardShape;
  narrow: boolean;
};

export const DEFAULT_OPTIONS: CardOptions = {
  colour: "land",
  photo: true,
  shape: "card",
  narrow: false,
};

const OLD_PRESETS: Record<string, CardColour> = {
  midnight: "sea",
  ocean: "sea",
  grape: "sea",
  arctic: "sea",
  mono: "ink",
  paper: "ink",
};

function colourOfAccent(hex: string): CardColour | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return null;
  const [r, g, b] = [0, 2, 4].map((i) => Number.parseInt(m[1]!.slice(i, i + 2), 16)) as [
    number,
    number,
    number,
  ];
  const most = Math.max(r, g, b);
  const span = most - Math.min(r, g, b);
  if (span < most * 0.3 || most < 48) return "ink";
  const sixth = most === r ? (g - b) / span : most === g ? (b - r) / span + 2 : (r - g) / span + 4;
  const hue = (sixth * 60 + 360) % 360;
  return hue >= 195 && hue <= 300 ? "sea" : "land";
}

/** A Card's choices from an address. The colours, presets and accents of earlier Cards map to the nearest colour; their backgrounds and corners are read no longer. */
export function parseOptions(input: URLSearchParams | Record<string, unknown>): CardOptions {
  const get = (name: string): string | null => {
    if (input instanceof URLSearchParams) return input.get(name);
    const value = input[name];
    return typeof value === "string" || typeof value === "boolean" ? String(value) : null;
  };
  const named = get("colour") ?? get("color");
  const colour =
    CARD_COLOURS.find((c) => c === named) ??
    colourOfAccent(get("accent") ?? "") ??
    OLD_PRESETS[get("preset") ?? ""] ??
    "land";
  const off = (value: string | null) => value === "off" || value === "0" || value === "false";
  const narrow = get("narrow");
  const shape = get("shape");
  return {
    colour,
    photo: !off(get("photo")),
    shape: shape === "strip" || shape === "preview" ? shape : "card",
    narrow: narrow !== null && !off(narrow),
  };
}

/** The query of a Card's address, without what is its default. */
export function optionsQuery(options: CardOptions, theme: CardTheme = "light"): string {
  return [
    theme === "dark" ? "theme=dark" : "",
    options.colour === "land" ? "" : `colour=${options.colour}`,
    options.photo ? "" : "photo=off",
    options.shape === "card" ? "" : `shape=${options.shape}`,
    options.narrow ? "narrow" : "",
  ]
    .filter(Boolean)
    .join("&");
}

/** A part of a storage key for a Card's choices; empty for the defaults. */
export function optionsKey(options: CardOptions): string {
  return [
    options.colour === "land" ? "" : options.colour,
    options.photo ? "" : "nophoto",
    options.shape === "card" ? "" : options.shape,
    options.narrow ? "narrow" : "",
  ]
    .filter(Boolean)
    .join("-");
}
