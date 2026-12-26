import { logoArt } from "./art-marks";
import type { Box } from "./bounds";
import { done, draw, sheet, type DrawContext, type Draft, type Drawing } from "./draft";
import { PREVIEW_SIZE, STRIP_SIZE, type CardShape } from "./kinds";
import { text, type Item } from "./text";

const WIDE = 2;
const FACES = 5;

type Photo = Extract<Item, { type: "photo" }>;

const isWide = (box: Box) => box.width / box.height > WIDE;

/** Every drawing of a Card as one, in the box around them all. */
function together(drawings: readonly Drawing[]): Drawing | null {
  if (drawings.length === 0) return null;
  const x = Math.min(...drawings.map((d) => d.box.x));
  const y = Math.min(...drawings.map((d) => d.box.y));
  const right = Math.max(...drawings.map((d) => d.box.x + d.box.width));
  const bottom = Math.max(...drawings.map((d) => d.box.y + d.box.height));
  return {
    box: { x, y, width: right - x, height: bottom - y },
    art: drawings.map((d) => d.art).join(""),
  };
}

/** A drawing made as large as fits a place, in its middle, with the box it then keeps to. */
function fitted(drawing: Drawing, place: Box): Drawing {
  const { box, art } = drawing;
  const scale = Math.min(place.width / box.width, place.height / box.height);
  const width = box.width * scale;
  const height = box.height * scale;
  const x = place.x + (place.width - width) / 2;
  const y = place.y + (place.height - height) / 2;
  return {
    box: { x: x - 1, y: y - 1, width: width + 2, height: height + 2 },
    art: `<g transform="translate(${x} ${y}) scale(${scale}) translate(${-box.x} ${-box.y})">${art}</g>`,
  };
}

function row(photos: readonly Photo[], x: number, y: number, size: number): Photo[] {
  return photos
    .slice(0, FACES)
    .map((p, i) => ({ ...p, x: x + i * size * 0.75, y, size, ring: true }));
}

/** A Card as a strip for the head of a README or as a link preview: its own drawing, whom or what it is about, and what it says of them. */
export function shaped(card: Draft, shape: Exclude<CardShape, "card">, ctx: DrawContext): Draft {
  const s = sheet(ctx, false);
  const drawing = together(card.drawings);
  const faces = drawing
    ? []
    : card.items.filter((i): i is Photo => i.type === "photo" && i !== card.face);
  const words = {
    alt: card.alt,
    title: card.title,
    line: card.line,
    path: card.path,
    name: card.name,
    says: card.says,
  };
  if (shape === "strip") {
    const place: Box =
      drawing && isWide(drawing.box)
        ? { x: 16, y: 8, width: 136, height: 72 }
        : { x: 16, y: 4, width: 80, height: 80 };
    if (drawing) {
      const { box, art } = fitted(drawing, place);
      draw(s, box, art);
    }
    s.items.push(...row(faces, 24, 28, 32));
    const seen = Math.min(faces.length, FACES);
    const x = drawing ? place.x + place.width + 16 : seen ? 72 + (seen - 1) * 24 : 24;
    s.items.push(
      text(card.name, "body14m", "text-primary", x, 23, { width: 432 - x }),
      text(card.says, "small13", "text-secondary", x, 43, { width: 462 - x }),
    );
    s.art.push(logoArt(s.p, 448, 16, 16));
    return { ...done(s, STRIP_SIZE, words), defs: card.defs };
  }
  const head = card.face;
  if (drawing && isWide(drawing.box)) {
    const { box, art } = fitted(drawing, { x: 0, y: 146, width: 600, height: 155 });
    draw(s, box, art);
    if (head) s.items.push({ ...head, x: 36, y: 34, size: 56 });
    const x = head ? 108 : 36;
    s.items.push(
      text(card.name, "title36", "text-primary", x, 28, { width: 516 - x }),
      text(card.says, "heading20", "text-secondary", x, 74, { width: 564 - x, lines: 2 }),
    );
    s.art.push(logoArt(s.p, 540, 36, 24));
    return { ...done(s, PREVIEW_SIZE, words, 0), defs: card.defs };
  }
  if (drawing) {
    const { box, art } = fitted(drawing, { x: 330, y: 24, width: 246, height: 246 });
    draw(s, box, art);
  }
  s.items.push(...row(faces, 330, 115, 60));
  if (head) s.items.push({ ...head, x: 36, y: 36, size: 56 });
  const top = head ? 108 : 36;
  s.items.push(
    text(card.name, "title36", "text-primary", 36, top, { width: 284 }),
    text(card.says, "heading20", "text-secondary", 36, top + 46, { width: 280, lines: 3 }),
    text("commitscape", "heading20", "text-primary", 69, 255),
  );
  s.art.push(logoArt(s.p, 36, 256, 24));
  return { ...done(s, PREVIEW_SIZE, words, 0), defs: card.defs };
}
