import type { NeedItem } from "./home";

export type MondayRepository = {
  owner: string;
  name: string;
  private: boolean;
  commits: number;
  bots: number;
  people: number;
  merged: number;
  yours: number;
  releases: string[];
};

export type Monday = {
  from: number;
  to: number;
  login: string;
  waits: NeedItem[];
  waitsMore: number;
  waitsIn: number;
  repositories: MondayRepository[];
  yours: { commits: number; merged: number; reviewed: number };
};
