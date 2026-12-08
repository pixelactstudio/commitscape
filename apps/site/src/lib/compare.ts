import { MAX_COMPARED, MIN_COMPARED, parseGitHub, type RepoName } from "@commitscape/data";

const nameOf = (r: RepoName) => `${r.owner}/${r.name}`;

/** The repositories a `?repos=` address names, in its order, each once whatever its case; what is not owner/name is left out. */
export function reposOf(text: string | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of (text ?? "").split(",")) {
    const r = parseGitHub(part);
    if (!r || seen.has(nameOf(r).toLowerCase())) continue;
    seen.add(nameOf(r).toLowerCase());
    out.push(nameOf(r));
  }
  return out;
}

/** The repositories a comparison asks for when there are two to four distinct owner/name names, else null. */
export function comparedNames(names: string[]): RepoName[] | null {
  if (names.length < MIN_COMPARED || names.length > MAX_COMPARED) return null;
  const parsed = names.map((n) => (/^[^/\s]+\/[^/\s]+$/.test(n) ? parseGitHub(n) : null));
  if (parsed.some((p) => p === null)) return null;
  const found = parsed as RepoName[];
  return new Set(found.map((r) => nameOf(r).toLowerCase())).size === found.length ? found : null;
}

/** The `?repos=` value for a list of repositories. */
export function reposText(names: string[]): string | undefined {
  return names.length > 0 ? names.join(",") : undefined;
}
