import type { CardData } from "@commitscape/data";
import { PERSON, place, versus } from "./compose-person";
import {
  age,
  land,
  organisation,
  people,
  release,
  repository,
  repoNumbers,
  repoStrip,
} from "./compose-repo";
import type { DrawContext, Draft } from "./draft";
import { CARDS, type DrawnKind } from "./kinds";

type Composers = {
  [K in DrawnKind]: (data: CardData[K], ctx: DrawContext, narrow: boolean) => Draft;
};

const COMPOSERS: Composers = {
  ...PERSON,
  place,
  versus,
  repository,
  people,
  land,
  age,
  release,
  "repo-numbers": repoNumbers,
  "repo-strip": repoStrip,
  organisation,
};

/** A Card of one kind from its data, before it is set in type. */
export function composeCard<K extends DrawnKind>(
  kind: K,
  data: CardData[K],
  ctx: DrawContext,
): Draft {
  const compose = COMPOSERS[kind] as (d: CardData[K], c: DrawContext, n: boolean) => Draft;
  return compose(data, ctx, ctx.options.narrow && CARDS[kind].narrow);
}
