import type { FileFacts, Found, Ground, Left, Scene, Stretch, View } from "./engine";

export type Questions = {
  scene: { view: View; holders: boolean };
  stretch: { from: number; to: number; view: View };
  busiest: { view: View };
  path: { rank: number; to: number };
  rank: { path: string };
  find: { words: string };
  file: { rank: number; view: View; you: number };
  left: { from: number; to: number; person: number; view: View; you: number };
};

export type Answers = {
  scene: Scene;
  stretch: Stretch;
  busiest: { region: number; commits: number }[];
  path: string;
  rank: number;
  find: Found[];
  file: FileFacts | null;
  left: Left;
};

export type Ask =
  | { type: "open"; map: ArrayBuffer; aspect: number }
  | { type: "names"; names: ArrayBuffer | null }
  | { [K in keyof Questions]: { type: K; id: number; ask: Questions[K] } }[keyof Questions];

export type Told =
  | { type: "ready"; ground: Ground }
  | { type: "named" }
  | { type: "failed"; message: string }
  | { type: "answer"; id: number; value: unknown };
