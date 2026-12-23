import type { PullLabel } from "./git";
import type { HeldIn, NotePull, ReleaseReport, ReleaseRow, Released, Releases } from "./types";

export type GitHubRelease = {
  name: string | null;
  prerelease: boolean;
  published_at: number | null;
  url: string;
  body?: string | null;
};

export const RELEASE_BODY_MAX = 20_000;

export type GitHubReleasesRead = { read_at: number | null; releases: number; unmatched: number };

export type HostedPull = NotePull & {
  title: string | null;
  author: string | null;
  labels: PullLabel[];
  state: string | null;
  url: string;
};

export type HostedReleaseRow = ReleaseRow & { github?: GitHubRelease | null };

export type HostedReleases = Omit<Releases, "tags"> & {
  tags: HostedReleaseRow[];
  github?: GitHubReleasesRead;
};

export type HostedRelease = Omit<ReleaseReport, "pulls"> & {
  pulls: (NotePull & Partial<HostedPull>)[];
  github?: GitHubRelease | null;
};

export type HostedHeldIn = HeldIn & { github?: GitHubRelease | null };

export type HostedReleased = Omit<Released, "stable" | "any"> & {
  stable: HostedHeldIn | null;
  any: HostedHeldIn | null;
  pull?: HostedPull | null;
};

/** Release notes with each `(#123)` turned into a link to that pull request, and its author after it when known. */
export function linkedNotes(
  notes: string,
  pullUrl: (n: number) => string,
  authorOf: (n: number) => string | null = () => null,
): string {
  return notes.replace(/\(#(\d{1,9})\)/g, (_, n: string) => {
    const author = authorOf(Number(n));
    return `([#${n}](${pullUrl(Number(n))})${author ? ` by @${author}` : ""})`;
  });
}
