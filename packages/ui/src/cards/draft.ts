import type { CardImages, RepoCardData } from "@commitscape/data";
import { logoArt, tileArt, type Tag } from "./art-marks";
import type { Box } from "./bounds";
import type { CardOptions } from "./options";
import { paletteOf, type CardTheme, type Palette } from "./palette";
import { gradients, type Gradients } from "./svg";
import { initialsOf, text, type Item } from "./text";

type Photo = Extract<Item, { type: "photo" }>;

export type DrawContext = {
  theme: CardTheme;
  options: CardOptions;
  images: CardImages;
  site: string;
};

/** A Card before it is set: the drawing as SVG, the words and photos on it, and what it says. */
export type Draft = {
  width: number;
  height: number;
  radius: number;
  art: string;
  defs: string;
  items: Item[];
  /** The drawings of the Card and the box each keeps to: no word touches one unless it is set on it. */
  drawings: Drawing[];
  /** What the Card says, for its text alternative. */
  alt: string;
  /** What the list of Cards calls it and says under that. */
  title: string;
  line: string;
  /** The page it leads to, without the origin. */
  path: string;
  /** Whom or what it is about, and what it says of them: the two lines of its strip and its link preview. */
  name: string;
  says: string;
  /** The photo at its head, when it is about one person and shows it. */
  face: Photo | null;
};

export type Drawing = { box: Box; art: string };

export type Sheet = {
  p: Palette;
  g: Gradients;
  narrow: boolean;
  art: string[];
  items: Item[];
  drawn: Drawing[];
  /** The left edge of the Card's one number, when it stands at the right: what is at its head stops short of it. */
  reach: number;
  head: Extract<Item, { type: "text" }>[];
  face: Photo | null;
  ctx: DrawContext;
};

/** How wide a text is, over-estimated, so that what must give way to it gives way in time. */
const estimate = (value: string, size: number, wide: number) =>
  Math.ceil(value.length * size * wide);

export function sheet(ctx: DrawContext, narrow: boolean): Sheet {
  const p = paletteOf(ctx.theme, ctx.options.colour);
  return {
    p,
    g: gradients(p),
    narrow,
    art: [],
    items: [],
    drawn: [],
    reach: Infinity,
    head: [],
    face: null,
    ctx,
  };
}

/** What a Card's text alternative says after the name it starts with, up to the end of its first sentence. */
function saidOf(alt: string, name: string): string {
  const rest = alt.startsWith(name) ? alt.slice(name.length).replace(/^[,:]?\s*/, "") : alt;
  const first = rest.split(". ")[0] ?? rest;
  return first.charAt(0).toUpperCase() + first.slice(1);
}

export function done(
  s: Sheet,
  size: { width: number; height: number },
  words: { alt: string; title: string; line: string; path: string; name?: string; says?: string },
  radius = 10,
): Draft {
  const name = words.name ?? s.head[0]?.text ?? words.title;
  return {
    ...size,
    radius,
    art: s.art.join(""),
    defs: s.g.defs,
    items: s.items,
    drawings: s.drawn,
    face: s.face,
    ...words,
    name,
    says: words.says ?? saidOf(words.alt, name),
  };
}

/** Puts a drawing on the Card inside the box it keeps to. */
export function draw(s: Sheet, box: Box, art: string) {
  if (!art) return;
  s.art.push(art);
  s.drawn.push({ box, art });
}

const photoOf = (s: Sheet, login: string | null): string | null =>
  login ? (s.ctx.images[login.toLowerCase()] ?? null) : null;

export const photo = (
  s: Sheet,
  person: { login: string | null; name: string },
  x: number,
  y: number,
  size: number,
  ring = false,
): Photo => ({
  type: "photo",
  x,
  y,
  size,
  src: photoOf(s, person.login),
  initials: initialsOf(person.name),
  ring,
});

/** The person or repository a Card is about, at its head; without a photo the name starts at the edge. */
export function who(
  s: Sheet,
  about: { person: { login: string; name: string } } | { repo: RepoCardData },
  name: string,
  sub: string | null,
  room = 230,
) {
  const narrow = s.narrow;
  const edge = narrow ? 18 : 24;
  const top = narrow ? 18 : 24;
  const size = narrow ? 32 : 36;
  const shown = "repo" in about || s.ctx.options.photo;
  if (shown) {
    if ("repo" in about) s.art.push(tileArt(s.p, about.repo.weeks, edge, top, size));
    else {
      s.face = photo(s, about.person, edge, top, size);
      s.items.push(s.face);
    }
  }
  const x = shown ? edge + size + (narrow ? 10 : 12) : edge;
  const nameItem = text(name, "heading16", "text-primary", x, narrow ? top + 5 : 22, {
    width: narrow ? Math.min(room, 190 - x) : room,
  });
  s.items.push(nameItem);
  s.head.push(nameItem as Extract<Item, { type: "text" }>);
  if (sub && !narrow) {
    const subItem = text(sub, "small13", "text-secondary", x, 44, { width: room + 40 });
    s.items.push(subItem);
    s.head.push(subItem as Extract<Item, { type: "text" }>);
  }
  stopShort(s);
}

function stopShort(s: Sheet) {
  for (const item of s.head)
    item.width = Math.max(40, Math.min(item.width ?? Infinity, s.reach - 12 - item.x));
}

/** The one number of a Card with what it counts, at the right of its head or above its mark. */
export function figure(s: Sheet, value: string, unit: string, where: "right" | "left") {
  const narrow = s.narrow;
  if (where === "right") {
    const x = narrow ? 326 : 456;
    const y = narrow ? 14 : 20;
    s.items.push(
      text(value, "figure28", "text-primary", x, y, { align: "right", width: x - 120 }),
      text(unit, "body14", "text-secondary", x, y + 32, { align: "right", width: x - 120 }),
    );
    s.reach = Math.min(s.reach, x - Math.max(estimate(value, 28, 0.5), estimate(unit, 14, 0.55)));
    stopShort(s);
    return;
  }
  const x = narrow ? 18 : 24;
  const y = narrow ? 126 : 140;
  const width = narrow ? 150 : 204;
  s.items.push(
    text(value, "figure28", "text-primary", x, y, { width }),
    text(unit, "body14", "text-secondary", x, y + 32, { width }),
  );
}

export function mark(s: Sheet, path: string, y = 206, room = 409) {
  if (s.narrow) {
    s.art.push(logoArt(s.p, 18, 204, 16));
    s.items.push(text("commitscape", "body14", "text-secondary", 41, 202));
    return;
  }
  s.art.push(logoArt(s.p, 24, y, 16));
  s.items.push(text(`${s.ctx.site}${path}`, "label12", "text-tertiary", 47, y, { width: room }));
}

export const tags = (s: Sheet, list: readonly Tag[]) =>
  s.items.push(
    ...list.map((t) =>
      text(t.text, "label12m", t.on, t.x, Math.round(t.y - 8), { align: "center", over: true }),
    ),
  );

/** Said in the picture when there is nothing to draw. */
export function nothing(s: Sheet, words: string) {
  const narrow = s.narrow;
  s.items.push(
    text(words, "body14", "text-secondary", narrow ? 18 : 24, narrow ? 100 : 110, {
      width: narrow ? 300 : 420,
      lines: 2,
    }),
  );
}
