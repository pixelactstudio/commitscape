import "@tanstack/react-start/server-only";
import { keyOfQuery } from "./catalog";
import { commitAskOf } from "./commits";
import { gone } from "./copies";
import { copyAnswer, copyAtlas, copyCommits, copyGit, type CopySent } from "./copy-reads";
import { answer, SiteError } from "./http";
import { sendPacked, type Packed } from "./packed";
import type { Deps } from "./repos";
import { atlasBody } from "./universe";

const QUESTION = 4000;

const headersOf = (etag: string) => ({
  etag,
  "cache-control": "private, no-cache",
  vary: "accept-encoding",
  "x-robots-tag": "noindex",
});

function askOf(text: string | null): unknown {
  if (text === null || text === "") return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new SiteError(400, "ask must be JSON.");
  }
}

/** Answers a question to a Copy: `answer`, `commits`, `atlas` or `git`. A browser may keep an answer but asks each time whether the Copy still opens before it uses it, and nothing between may keep one. */
export function serveCopy(
  deps: Deps,
  address: string,
  request: Request,
  params: { id: string; part: string; what: string },
): Promise<Response> {
  return answer(async () => {
    if (!/^\d$/.test(params.part)) throw gone();
    const part = Number(params.part);
    const { search, searchParams: q } = new URL(request.url);
    if (search.length > QUESTION) throw new SiteError(400, "That question is too long.");
    const seen = request.headers.get("if-none-match");
    const send = async (made: Promise<CopySent<Packed>>) => {
      const { value, etag } = await made;
      return value
        ? sendPacked(request, value, headersOf(etag))
        : new Response(null, { status: 304, headers: headersOf(etag) });
    };
    const { id } = params;
    switch (params.what) {
      case "answer":
        return send(copyAnswer(deps, address, id, part, keyOfQuery(q), seen));
      case "commits":
        return send(copyCommits(deps, address, id, part, commitAskOf(q), seen));
      case "git":
        return send(
          copyGit(deps, address, id, part, q.get("name") ?? "", askOf(q.get("ask")), seen),
        );
      case "atlas": {
        const file = q.get("part") ?? "map";
        if (file !== "map" && file !== "names")
          throw new SiteError(400, "part must be map or names.");
        const { value, etag } = await copyAtlas(deps, id, part, file, seen);
        if (!value) return new Response(null, { status: 304, headers: headersOf(etag) });
        const { body, encoding } = await atlasBody(value, request.headers.get("accept-encoding"));
        return new Response(body as BodyInit, {
          headers: {
            ...headersOf(etag),
            "content-type": "application/octet-stream",
            ...(encoding ? { "content-encoding": encoding } : {}),
          },
        });
      }
      default:
        throw gone();
    }
  });
}
