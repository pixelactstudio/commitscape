import type { Token } from "./palette";

const sans = "Plex";
const condensed = "Plex Condensed";

const style = (
  family: string,
  weight: 400 | 500 | 600,
  size: number,
  line: number,
  spacing = 0,
) => ({ family, weight, size, line, spacing: (spacing * size) / 100 });

/** The text styles a Card is set in, the design's own. */
export const TEXT = {
  title36: style(sans, 500, 36, 42, -1.8),
  heading20: style(sans, 600, 20, 26, -0.8),
  heading16: style(sans, 600, 16, 22, -0.3),
  body14: style(sans, 400, 14, 20),
  body14m: style(sans, 500, 14, 20),
  small13: style(sans, 400, 13, 18),
  figure28: style(condensed, 500, 28, 32, -1),
  figure20: style(condensed, 500, 20, 24, -0.5),
  label12: style(condensed, 400, 12, 16),
  label12m: style(condensed, 500, 12, 16),
};

export type TextStyle = keyof typeof TEXT;

export type Item =
  | {
      type: "text";
      text: string;
      style: TextStyle;
      token: Token;
      x: number;
      y: number;
      align?: "right" | "center";
      width?: number;
      lines?: number;
      over?: boolean;
    }
  | {
      type: "photo";
      x: number;
      y: number;
      size: number;
      src: string | null;
      initials: string;
      ring?: boolean;
    };

export const text = (
  value: string,
  style: TextStyle,
  token: Token,
  x: number,
  y: number,
  more: { align?: "right" | "center"; width?: number; lines?: number; over?: boolean } = {},
): Item => ({ type: "text", text: value, style, token, x, y, ...more });

export const initialsOf = (name: string): string =>
  name
    .split(/[\s/_.-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => Array.from(part)[0]!.toUpperCase())
    .join("");
