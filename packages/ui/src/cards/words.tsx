import satori from "satori";
import { svgBounds, type Box } from "./bounds";
import type { Draft } from "./draft";
import type { Palette } from "./palette";
import { TEXT, type Item } from "./text";

export type Face = { name: string; data: ArrayBuffer; weight: 400 | 500 | 600; style: "normal" };

export function placed(item: Item, i: number, width: number, p: Palette) {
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


/** The box each word and photo of a Card takes once it is set in type, in the order of its items: where the ink of a word is, not the room it was given. */
export async function wordBoxes(
  draft: Pick<Draft, "items" | "width" | "height">,
  p: Palette,
  fonts: Face[],
): Promise<{ item: Item; box: Box }[]> {
  const { width, height } = draft;
  return Promise.all(
    draft.items.map(async (item, i) => {
      if (item.type === "photo")
        return { item, box: { x: item.x, y: item.y, width: item.size, height: item.size } };
      const svg = await satori(
        <div style={{ display: "flex", position: "relative", width, height }}>
          {placed(item, i, width, p)}
        </div>,
        { width, height, fonts },
      );
      return { item, box: svgBounds(svg) ?? { x: item.x, y: item.y, width: 0, height: 0 } };
    }),
  );
}
