import type { CardData } from "@commitscape/data";
import { svgBounds, touches, within } from "./bounds";
import { composeCard } from "./compose";
import type { DrawContext } from "./draft";
import type { DrawnKind } from "./kinds";
import { paletteOf } from "./palette";
import { wordBoxes, type Face } from "./words";

const MARGIN = 16;
const GAP = 3;

/** What is wrong with the way a Card is laid out: a drawing out of its box, a word on a drawing it is not set on, a word cut by the edge, or two words on each other. Nothing when it is right. */
export async function layoutProblems<K extends DrawnKind>(
  kind: K,
  data: CardData[K],
  ctx: DrawContext,
  fonts: Face[],
): Promise<string[]> {
  const draft = composeCard(kind, data, ctx);
  const found: string[] = [];
  const round = (n: number) => Math.round(n * 10) / 10;
  const words = (await wordBoxes(draft, paletteOf(ctx.theme, ctx.options.colour), fonts)).filter(
    (w) => w.box.width > 0,
  );
  draft.drawings.forEach(({ box, art }, d) => {
    const drawn = svgBounds(art);
    if (drawn && !within(drawn, box, 1))
      found.push(
        `drawing ${d} runs out of its box: it is ${round(drawn.x)},${round(drawn.y)} ${round(drawn.width)}x${round(drawn.height)} and its box is ${box.x},${box.y} ${box.width}x${box.height}`,
      );
    for (const { item, box: at } of words) {
      if (item.type === "text" && item.over) continue;
      if (touches(at, box, GAP))
        found.push(
          `${item.type === "text" ? `"${item.text}"` : "a photo"} at ${round(at.x)},${round(at.y)} ${round(at.width)}x${round(at.height)} touches drawing ${d}`,
        );
    }
  });
  words.forEach(({ item, box }, i) => {
    const name = item.type === "text" ? `"${item.text}"` : "a photo";
    if (
      box.x < MARGIN ||
      box.y < MARGIN / 2 ||
      box.x + box.width > draft.width - MARGIN ||
      box.y + box.height > draft.height - MARGIN / 2
    )
      found.push(
        `${name} at ${round(box.x)},${round(box.y)} ${round(box.width)}x${round(box.height)} is too near the edge`,
      );
    for (const other of words.slice(i + 1)) {
      if (item.type === "photo" && other.item.type === "photo") continue;
      if (touches(box, other.box))
        found.push(
          `${name} touches ${other.item.type === "text" ? `"${other.item.text}"` : "a photo"}`,
        );
    }
  });
  return found;
}
