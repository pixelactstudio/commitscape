import type { Atlas } from "@commitscape/data/universe";
import { TerrainEngine, type Ground } from "./engine";
import type { Answers, Questions } from "./protocol";

/** Where the Terrain asks its questions: a worker for a real repository, this thread for a sample. */
export interface TerrainSource {
  readonly ground: Ground;
  ask<K extends keyof Questions>(type: K, ask: Questions[K]): Promise<Answers[K]>;
}

const ANSWERS: { [K in keyof Questions]: (e: TerrainEngine, q: Questions[K]) => Answers[K] } = {
  lay: (e, q) => e.lay(q),
  scene: (e, q) => e.scene(q),
  column: (e, q) => e.column(q.id, q.rank),
  named: (e, q) => e.named(q.id, q.limit),
  rank: (e, q) => e.rankOfPath(q.id, q.path),
  stretch: (e, q) => e.stretch(q.path, q.view),
  find: (e, q) => e.find(q.words),
  file: (e, q) => e.file(q.path, q.view, q.you),
  left: (e, q) => e.left(q.path, q.person, q.view, q.you),
};

const NAMED: ReadonlySet<keyof Questions> = new Set([
  "column",
  "named",
  "rank",
  "stretch",
  "find",
  "file",
  "left",
]);

/** Whether a question can only be answered with the names of the files. */
export const needsNames = (type: keyof Questions, ask: Questions[keyof Questions]): boolean =>
  NAMED.has(type) || ("by" in ask && ask.by === "language");

/** Answers one question of the Terrain from the engine. */
export function answer<K extends keyof Questions>(
  e: TerrainEngine,
  type: K,
  q: Questions[K],
): Answers[K] {
  const run = Object.hasOwn(ANSWERS, type) ? ANSWERS[type] : null;
  if (typeof run !== "function") throw new Error("The Terrain has no such question.");
  return (run as (e: TerrainEngine, q: Questions[K]) => Answers[K])(e, q);
}

/** The Terrain of an Atlas worked out on this thread. */
export class LocalTerrain implements TerrainSource {
  readonly ground: Ground;
  private readonly engine: TerrainEngine;

  constructor(atlas: Atlas, names: string[] | null) {
    this.engine = new TerrainEngine(atlas);
    this.engine.names = names;
    this.ground = this.engine.ground;
  }

  ask<K extends keyof Questions>(type: K, q: Questions[K]): Promise<Answers[K]> {
    return Promise.resolve(answer(this.engine, type, q));
  }
}
