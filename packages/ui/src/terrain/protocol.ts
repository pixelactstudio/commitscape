import type {
  ColumnFacts,
  FileFacts,
  Found,
  Ground,
  Laid,
  Left,
  Scene,
  SceneAsk,
  Stretch,
  View,
} from "./engine";
import type { LevelAsk } from "./levels";

export type Questions = {
  lay: LevelAsk & { was: number | null };
  scene: SceneAsk;
  column: { id: number; rank: number };
  named: { id: number; limit: number };
  rank: { id: number; path: string };
  stretch: { path: string; view: View };
  find: { words: string };
  file: { path: string; view: View; you: number };
  left: { path: string; person: number; view: View; you: number };
};

export type Answers = {
  lay: Laid;
  scene: Scene;
  column: ColumnFacts;
  named: { rank: number; name: string }[];
  rank: number;
  stretch: Stretch;
  find: Found[];
  file: FileFacts | null;
  left: Left;
};

export type Ask =
  | { type: "open"; map: ArrayBuffer }
  | { type: "names"; names: ArrayBuffer | null }
  | { [K in keyof Questions]: { type: K; id: number; ask: Questions[K] } }[keyof Questions];

export type Told =
  | { type: "ready"; ground: Ground }
  | { type: "failed"; message: string }
  | { type: "answer"; id: number; value: unknown };
