export const KEEPER_COMMITS = 3;

export const KEEPER_DAYS = 90;

export type Keeper = { name: string; login: string | null; commits: number };

export type ToAsk = Keeper & { last: number; why: "wrote_most" | "changed_last" };

export type Project = {
  owner: string;
  name: string;
  private: boolean;
  archived: boolean;
  description: string | null;
  language: string | null;
  stars: number | null;
  pushedAt: number | null;
  readAt: number | null;
  reading: boolean;
  lines: number | null;
  commits: number | null;
  people: number | null;
  lastCommit: number | null;
  weeks: number[] | null;
  open: number | null;
  keepers: Keeper[] | null;
  ask: ToAsk | null;
};

export type Projects = {
  state: "ok";
  owner: string;
  kind: "organization" | "user";
  mine: boolean;
  more: boolean;
  at: number;
  firstWeek: number;
  projects: Project[];
  counts: {
    projects: number;
    read: number;
    open: number;
    nobody: number;
    one: number;
    several: number;
  };
};

export type ProjectUse = {
  usedBy: Record<string, string[]>;
  advisories: Record<string, number>;
  read: number;
  of: number;
};
