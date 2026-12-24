export const SEARCH_KINDS = [
  "repository",
  "pull",
  "person",
  "branch",
  "release",
  "file",
  "commit",
  "package",
] as const;

export type SearchKind = (typeof SEARCH_KINDS)[number];

export type SearchRow = { repo: string; private: boolean } & (
  | {
      kind: "repository";
      description: string | null;
      language: string | null;
      stars: number | null;
      ready: boolean;
    }
  | {
      kind: "pull";
      number: number;
      title: string;
      state: "open" | "merged" | "closed";
      author: string | null;
      at: number;
    }
  | {
      kind: "person";
      login: string | null;
      name: string;
      personId: number;
      commits: number;
      repositories: number;
    }
  | { kind: "branch"; name: string; login: string | null; author: string; at: number }
  | { kind: "release"; tag: string; name: string | null; at: number | null }
  | { kind: "file"; path: string; folder: boolean }
  | { kind: "commit"; sha: string; subject: string; author: string; at: number }
  | { kind: "package"; name: string; ecosystem: string; version: string | null }
);

export type SearchGroup = { kind: SearchKind; rows: SearchRow[]; more: boolean };

export type Searched = {
  q: string;
  repositories: number;
  groups: SearchGroup[];
  late: SearchKind[];
  close: string | null;
};
