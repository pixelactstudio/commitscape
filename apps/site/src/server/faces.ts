import "@tanstack/react-start/server-only";

const KEPT = 500;
const FOR_MS = 3_600_000;

const faces = new Map<string, { at: number; face: Promise<string | null> }>();

/** A GitHub avatar as a data URL, kept in memory for an hour; one that could not be fetched again leaves the one had before. Avatars come from GitHub's image host, never its API. */
export function avatarOf(login: string, fetcher: typeof fetch = fetch): Promise<string | null> {
  const key = login.toLowerCase();
  const had = faces.get(key);
  if (had && Date.now() - had.at < FOR_MS) return had.face;
  const failed = () => {
    if (faces.get(key) === entry) {
      if (had) faces.set(key, had);
      else faces.delete(key);
    }
    return had?.face ?? null;
  };
  const face: Promise<string | null> = fetcher(
    `https://github.com/${encodeURIComponent(login)}.png?size=112`,
  )
    .then(async (r) => {
      if (r.ok)
        return `data:${r.headers.get("content-type") ?? "image/png"};base64,${Buffer.from(await r.arrayBuffer()).toString("base64")}`;
      return r.status === 404 ? null : failed();
    })
    .catch(failed);
  const entry = { at: Date.now(), face };
  faces.delete(key);
  faces.set(key, entry);
  if (faces.size > KEPT) faces.delete(faces.keys().next().value as string);
  return face;
}
