import "@tanstack/react-start/server-only";
import { workMarkdown, type Work } from "@commitscape/data";
import { env } from "./env";
import { says, SiteError } from "./http";
import { allow, PDF_LIMIT } from "./limits";
import type { Deps } from "./repos";
import { workPdf } from "./work-pdf";

/** The answer to a file a Proof of Work does not come as, so it is refused before anything is read; null for one it does. */
export const noSuchFile = (file: string): Response | null =>
  file === "proof.md" || file === "proof.pdf" ? null : says(404, "Ask for proof.md or proof.pdf.");

/** A Proof of Work as a Markdown or PDF download; a PDF is drawn anew each time, so each counts against the address's limit. */
export async function serveWork(
  db: Deps["db"],
  address: string,
  work: Work,
  file: string,
): Promise<Response> {
  const site = new URL(env.BETTER_AUTH_URL).origin;
  const name = `proof-of-work-${work.login}-${work.from}-to-${work.to}`;
  const headers = {
    "cache-control":
      work.scope === "self" || work.shared ? "private, no-store" : "public, max-age=600",
    ...(work.shared ? { "x-robots-tag": "noindex" } : {}),
    vary: "cookie",
    "x-content-type-options": "nosniff",
  };
  if (file === "proof.md")
    return new Response(workMarkdown(work, site), {
      headers: {
        ...headers,
        "content-type": "text/markdown; charset=utf-8",
        "content-disposition": `attachment; filename="${name}.md"`,
      },
    });
  if (file === "proof.pdf") {
    if (!(await allow(db, PDF_LIMIT, address)))
      throw new SiteError(
        429,
        "Too many PDFs from this address in the last hour. Try again later.",
      );
    return new Response((await workPdf(work, site)) as BodyInit, {
      headers: {
        ...headers,
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="${name}.pdf"`,
      },
    });
  }
  return says(404, "Ask for proof.md or proof.pdf.");
}
