import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import type { Copy } from "@commitscape/data";
import { siteAnalytics } from "#/server/context";
import { copiesOf, deleteCopy, makeCopy, readCopy } from "#/server/copies";
import { SIGN_IN_WORDS } from "#/server/gate";
import { SiteError } from "#/server/http";
import { deps, profileViewer } from "#/server/viewer";

const name = z.string().min(1).max(100);
const login = z.string().min(1).max(39);
const day = z.string().length(10);

const ask = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("report"), owner: name, repo: name }),
  z.object({ kind: z.literal("profile"), login }),
  z.object({ kind: z.literal("versus"), a: login, b: login }),
  z.object({
    kind: z.literal("work"),
    login,
    from: day,
    to: day,
    filter: z.string().max(140).nullable().optional(),
    counts: z.boolean().optional(),
    off: z.array(z.string().max(140)).max(200).optional(),
    prsOnly: z.boolean().optional(),
    reviews: z.boolean().optional(),
  }),
  z.object({ kind: z.literal("compare"), repos: z.array(z.string().max(201)).max(4) }),
  z.object({ kind: z.literal("org"), owner: login }),
]);

/** Makes a Copy anybody with its link can open, of what somebody signed in is looking at; `path` is its address. */
export const shareCopy = createServerFn({ method: "POST" })
  .validator(ask)
  .handler(async ({ data }) => {
    const request = getRequest();
    const maker = profileViewer(request);
    const { id, path, made } = await makeCopy(deps(), maker, data);
    if (made) {
      const s = await maker.session();
      siteAnalytics().capture(
        "share created",
        { userId: s?.userId ?? null, headers: request.headers },
        { kind: data.kind },
      );
    }
    return { id, path };
  });

/** A Copy as it was made, for whoever has its link, signed in or not; null when it opens nothing. */
export const getCopy = createServerFn({ method: "GET" })
  .validator(z.object({ id: z.string().min(1).max(40) }))
  .handler(async ({ data }): Promise<Copy | null> => {
    const copy = await readCopy(deps(), data.id).catch((e: unknown) => {
      if (e instanceof SiteError && e.status === 404) return null;
      throw e;
    });
    if (copy)
      siteAnalytics().capture(
        "share opened",
        { userId: null, headers: getRequest().headers },
        { kind: copy.kind },
        copy.id,
      );
    return copy;
  });

async function me(): Promise<string> {
  const viewer = profileViewer(getRequest());
  const s = await viewer.session();
  if (!s) throw new SiteError(401, SIGN_IN_WORDS);
  if (!viewer.sameOrigin) throw new SiteError(403, "Not from this Site.");
  return s.userId;
}

/** The Copies the signed-in person made. */
export const getMyCopies = createServerFn({ method: "GET" }).handler(async () =>
  copiesOf(deps(), await me()),
);

/** Deletes one of the signed-in person's Copies: its link opens nothing from now on. */
export const deleteMyCopy = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1).max(40) }))
  .handler(async ({ data }) => {
    const userId = await me();
    const kind = await deleteCopy(deps(), userId, data.id);
    siteAnalytics().capture("share deleted", { userId, headers: getRequest().headers }, { kind });
    return { deleted: true };
  });
