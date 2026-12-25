import "@tanstack/react-start/server-only";
import { cardAt, isBadge, parseOptions, type CardSubject } from "@commitscape/ui";
import { eachTime } from "@commitscape/server";
import { stillOf } from "@commitscape/ui/cards/render";
import { isQuiet } from "./ahead";
import { cardImage, type Subject } from "./cards";
import { siteAnalytics } from "./context";
import { env } from "./env";
import { answer, says } from "./http";
import { deps } from "./viewer";

const FILE = /^([a-z0-9-]+)\.(svg|png)$/;
const LONGEST_TAG = 200;

/** Answers a request for a Card image: the name in the address picks the Card of that subject, the names of earlier Cards too. */
export function serveCard(
  request: Request,
  file: string,
  subject: CardSubject,
  who: Subject,
): Promise<Response> {
  return answer(async () => {
    const m = FILE.exec(file);
    if (!m) return says(404, "No such Card.");
    const [, name = "", format = ""] = m;
    const badge = subject === "repository" && isBadge(name) ? name : null;
    const found = cardAt(subject, name);
    const kind = badge ?? found?.kind;
    if (!kind) return says(404, "No such Card.");
    const query = new URL(request.url).searchParams;
    const theme = query.get("theme") === "dark" ? "dark" : "light";
    const tag = kind === "release" ? query.get("tag") : null;
    if (tag && tag.length > LONGEST_TAG) return says(404, "No such release.");
    const milestone = found?.milestone ?? null;
    const card = await cardImage(
      { ...deps(), site: new URL(env.BETTER_AUTH_URL).host },
      kind,
      { ...who, milestone, tag },
      theme,
      format as "svg" | "png",
      parseOptions(query),
    );
    if (!isQuiet())
      eachTime(request, ({ headers }) =>
        siteAnalytics().capture(
          "card served",
          { userId: null, headers },
          {
            kind,
            format,
            theme,
            achievement: milestone,
            styled: [...query.keys()].some((k) => k !== "theme" && k !== "still"),
          },
        ),
      );
    const still = format === "svg" && query.has("still");
    const body = still
      ? new TextEncoder().encode(stillOf(new TextDecoder().decode(card.body)))
      : card.body;
    return new Response(body as BodyInit, {
      headers: {
        "content-type": card.type,
        "cache-control": `public, max-age=${card.maxAge}`,
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:",
        ...(card.ms !== null ? { "x-render-ms": card.ms.toFixed(1) } : {}),
      },
    });
  });
}
