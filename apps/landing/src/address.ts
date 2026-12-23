import { parseTarget } from "@commitscape/data/github";

export const WRONG = "Type a repository, like owner/repository, or paste its GitHub link.";

export const PATTERN = String.raw`\s*(git@github\.com:|(https?:\/\/)?(www\.)?github\.com\/)?@?[A-Za-z0-9_.\-]+(\/[A-Za-z0-9_.\-]+)?([\/?#].*)?\s*`;

/** The app's address for what someone typed or pasted: a repository or a person. `null` when it is neither. */
export function appPathOf(typed: string): { kind: "person" | "repository"; path: string } | null {
  const target = parseTarget(typed);
  if (!target) return null;
  return {
    kind: target.kind,
    path:
      target.kind === "person"
        ? `/u/${encodeURIComponent(target.login)}`
        : `/gh/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.name)}`,
  };
}
