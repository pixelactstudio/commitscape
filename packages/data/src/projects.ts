export const KEEPER_COMMITS = 3;

export const KEEPER_DAYS = 90;

export type Keeper = { name: string; login: string | null; commits: number };

export type ToAsk = Keeper & { last: number; why: "wrote_most" | "changed_last" };

export type Readable = "yes" | "app";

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
  sizeKb?: number | null;
  issues?: number | null;
  license?: string | null;
  commits90?: number | null;
  months?: number[] | null;
  languages?: { name: string; bytes: number }[] | null;
  from?: "report" | "github";
  readable?: Readable;
  step?: string | null;
  bot?: { name: string; commits: number } | null;
};

export type EstateReading = {
  done: number;
  of: number;
  stopped: { resetAt: number } | null;
};

export type AppState = {
  configured: boolean;
  install: string | null;
  manage: string | null;
  installed: boolean;
  covers: "all" | "selected" | null;
  owners: string | null;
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
  reading?: EstateReading | null;
  app?: AppState | null;
  counts: {
    projects: number;
    read: number;
    open: number;
    nobody: number;
    one: number;
    several: number;
  };
};

export type ProjectsReading = { state: "reading"; owner: string; done: number; of: number };

export type ProjectUse = {
  usedBy: Record<string, string[]>;
  advisories: Record<string, number>;
  read: number;
  of: number;
};
