import satori from "satori";
import type { CardData } from "@commitscape/data";
import { logoArt } from "./art-marks";
import { composeCard } from "./compose";
import { done, sheet, type DrawContext, type Draft } from "./draft";
import { PLEX } from "./fonts";
import { PREVIEW_SIZE, STRIP_SIZE, sizeOf, type CardShape, type DrawnKind } from "./kinds";
import { paletteOf, type Palette } from "./palette";
import { escapeXml } from "./svg";
import { TEXT, text, type Item } from "./text";

export { composeCard };
export type { DrawContext };

function bytes(dataUrl: string): ArrayBuffer {
  const decoded = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
  const out = new Uint8Array(decoded.length);
  for (let i = 0; i < decoded.length; i++) out[i] = decoded.charCodeAt(i);
  return out.buffer;
}

let fonts: { name: string; data: ArrayBuffer; weight: 400 | 500 | 600; style: "normal" }[] | null =
  null;

const loaded = () =>
  (fonts ??= PLEX.map((f) => ({
    name: f.name,
    weight: f.weight,
    data: bytes(f.url),
    style: "normal" as const,
  })));

function placed(item: Item, i: number, width: number, p: Palette) {
  if (item.type === "photo") {
    const ring = item.ring ? `2px solid ${p.of("surface-sheet").color}` : undefined;
    const at = {
      position: "absolute" as const,
      left: item.x,
      top: item.y,
      width: item.size,
      height: item.size,
      borderRadius: item.size / 2,
      border: ring,
    };
    if (item.src)
      return <img key={i} src={item.src} width={item.size} height={item.size} style={at} />;
    const small = item.size <= 32;
    return (
      <div
        key={i}
        style={{
          ...at,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: p.of("data-track").color,
          color: p.of("text-secondary").color,
          fontFamily: "Plex",
          fontWeight: 500,
          fontSize: small ? 12 : 14,
        }}
      >
        {item.initials}
      </div>
    );
  }
  const face = TEXT[item.style];
  const room = item.width ?? (item.align === "center" ? 200 : undefined);
  const lines = item.lines ?? 1;
  return (
    <div
      key={i}
      style={{
        position: "absolute",
        top: item.y,
        display: "flex",
        ...(item.align === "right"
          ? { right: width - item.x, justifyContent: "flex-end" }
          : item.align === "center"
            ? { left: item.x - room! / 2, width: room, justifyContent: "center" }
            : { left: item.x }),
        fontFamily: face.family,
        fontWeight: face.weight,
        fontSize: face.size,
        lineHeight: `${face.line}px`,
        letterSpacing: face.spacing,
        color: p.of(item.token).color,
      }}
    >
      <div
        style={{
          display: "block",
          overflow: "hidden",
          textOverflow: "ellipsis",
          ...(lines > 1
            ? { width: room, lineClamp: lines }
            : { maxWidth: room, whiteSpace: "nowrap" }),
        }}
      >
        {item.text}
      </div>
    </div>
  );
}

const MOTION =
  "<style>@keyframes cs-in{from{opacity:0}}.cs-d{animation:cs-in .48s cubic-bezier(.16,1,.3,1) backwards}@media (prefers-reduced-motion:reduce){.cs-d{animation-duration:.12s}}</style>";

export type Rendered = {
  svg: string;
  still: string;
  width: number;
  height: number;
  alt: string;
};

async function set(draft: Draft, p: Palette): Promise<Rendered> {
  const { width, height, radius, alt } = draft;
  const words = draft.items.length
    ? await satori(
        <div style={{ display: "flex", position: "relative", width, height }}>
          {draft.items.map((item, i) => placed(item, i, width, p))}
        </div>,
        { width, height, fonts: loaded() },
      )
    : "";
  const inner = words.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
  const label = escapeXml(alt);
  const edge = radius ? ` rx="${radius - 0.5}"` : "";
  const out = (motion: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${label}"><title>${label}</title>${motion}` +
    `<defs><clipPath id="cs-card"><rect width="${width}" height="${height}" rx="${radius}"/></clipPath>${draft.defs}</defs>` +
    `<g clip-path="url(#cs-card)"><rect width="${width}" height="${height}" fill="${p.of("surface-sheet").color}"/><g class="cs-d">${draft.art}</g>${inner}</g>` +
    `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}"${edge} fill="none" stroke="${p.of("line-default").color}"/></svg>`;
  return { svg: out(MOTION), still: out(""), width, height, alt };
}

/** Draws a Card as SVG twice from one layout: fading in for a README, and still, ready to become a PNG. */
export async function renderCard<K extends DrawnKind>(
  kind: K,
  data: CardData[K],
  ctx: DrawContext,
): Promise<Rendered> {
  const draft = composeCard(kind, data, ctx);
  return set(draft, paletteOf(ctx.theme, ctx.options.colour));
}

/** A Card that says why it has no drawing, in the shape of the Card that was asked for. */
export async function renderWords(
  title: string,
  line: string,
  kind: DrawnKind,
  ctx: DrawContext,
): Promise<Rendered> {
  const s = sheet(ctx, false);
  const shape: CardShape =
    kind === "preview" ? "preview" : kind === "strip" || kind === "repo-strip" ? "strip" : "card";
  const size = sizeOf(kind, ctx.options.narrow);
  if (shape === "strip") {
    s.items.push(
      text(title, "body14m", "text-primary", 24, 23, { width: 400 }),
      text(line, "small13", "text-secondary", 24, 43, { width: 430 }),
    );
    s.art.push(logoArt(s.p, 448, 16, 16));
  } else if (shape === "preview") {
    s.items.push(
      text(title, "title36", "text-primary", 36, 108, { width: 528 }),
      text(line, "heading20", "text-secondary", 36, 154, { width: 528, lines: 2 }),
      text("commitscape", "heading20", "text-primary", 69, 255),
    );
    s.art.push(logoArt(s.p, 36, 256, 24));
  } else {
    s.items.push(
      text(title, "heading16", "text-primary", 24, 22, { width: size.width - 48 }),
      text(line, "body14", "text-secondary", 24, 100, { width: size.width - 48, lines: 3 }),
      text("commitscape", "body14", "text-secondary", 47, size.height - 36),
    );
    s.art.push(logoArt(s.p, 24, size.height - 34, 16));
  }
  const draft = done(
    s,
    shape === "preview" ? PREVIEW_SIZE : shape === "strip" ? STRIP_SIZE : size,
    { alt: `${title}: ${line}`, title, line, path: "" },
    shape === "preview" ? 0 : 10,
  );
  return set(draft, s.p);
}

/** The Site's own link preview, still. */
export async function renderSite(theme: "light" | "dark", site: string): Promise<string> {
  const s = sheet(
    { theme, options: { colour: "land", photo: true, narrow: false }, images: {}, site },
    false,
  );
  s.art.push(logoArt(s.p, 380, 72, 170));
  s.items.push(
    text("commitscape", "title36", "text-primary", 36, 84),
    text(
      "Who built it, how it moves and what needs somebody.",
      "heading20",
      "text-secondary",
      36,
      134,
      {
        width: 290,
        lines: 3,
      },
    ),
    text(site, "label12", "text-tertiary", 36, 264),
  );
  const draft = done(s, PREVIEW_SIZE, { alt: "commitscape", title: "", line: "", path: "" }, 0);
  return (await set(draft, s.p)).still;
}
