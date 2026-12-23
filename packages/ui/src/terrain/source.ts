import type { Atlas } from "@commitscape/data/universe";
import { TerrainEngine, type Ground } from "./engine";
import type { Answers, Questions } from "./protocol";

/** Where the Terrain asks its questions: a worker for a real repository, this thread for a sample. */
export interface TerrainSource {
  readonly ground: Ground;
  ask<K extends keyof Questions>(type: K, ask: Questions[K]): Promise<Answers[K]>;
}

const ANSWERS: { [K in keyof Questions]: (e: TerrainEngine, q: Questions[K]) => Answers[K] } = {
  scene: (e, q) => e.scene(q.view, q.holders),
  stretch: (e, q) => e.stretch(q.from, q.to, q.view),
  busiest: (e, q) => e.busiest(q.view),
  path: (e, q) => e.path(q.rank, q.to),
  rank: (e, q) => e.rankOfPath(q.path),
  find: (e, q) => e.find(q.words),
  file: (e, q) => e.file(q.rank, q.view, q.you),
  left: (e, q) => e.left(q.from, q.to, q.person, q.view, q.you),
};

/** The questions that need the names of the files. */
export const NAMED: ReadonlySet<keyof Questions> = new Set([
  "path",
  "rank",
  "find",
  "file",
  "left",
]);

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

  constructor(atlas: Atlas, names: string[] | null, aspect: number) {
    this.engine = new TerrainEngine(atlas, aspect);
    this.engine.names = names;
    this.ground = this.engine.ground;
  }

  ask<K extends keyof Questions>(type: K, q: Questions[K]): Promise<Answers[K]> {
    return Promise.resolve(answer(this.engine, type, q));
  }
}
