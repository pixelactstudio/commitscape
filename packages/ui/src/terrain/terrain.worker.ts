import { decodeAtlas, decodeNames } from "@commitscape/data/universe";
import { TerrainEngine, type Scene } from "./engine";
import type { Ask, Told } from "./protocol";
import { answer, needsNames } from "./source";

const scope = self as unknown as {
  postMessage(message: Told, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<Ask>) => void) | null;
};

let engine: TerrainEngine | null = null;
let gotNames: () => void = () => undefined;
const named = new Promise<void>((done) => {
  gotNames = done;
});

function open(map: ArrayBuffer): void {
  try {
    engine = new TerrainEngine(decodeAtlas(new Uint8Array(map)));
    scope.postMessage({ type: "ready", ground: engine.ground });
  } catch (e) {
    scope.postMessage({
      type: "failed",
      message: e instanceof Error ? e.message : "The history could not be read.",
    });
  }
}

function takeNames(names: ArrayBuffer | null): void {
  try {
    if (names && engine) engine.names = decodeNames(new Uint8Array(names)).names;
  } finally {
    gotNames();
  }
}

const buffers = (s: Scene): Transferable[] => [
  s.there.buffer,
  s.lines.buffer,
  s.commits.buffer,
  s.holder.buffer,
  s.presence.buffer,
  s.touched.buffer,
  s.row.buffer,
];

scope.onmessage = async (event) => {
  if (event.origin && event.origin !== self.location.origin) return;
  const m = event.data;
  if (m.type === "open") return open(m.map);
  if (m.type === "names") return takeNames(m.names);
  if (needsNames(m.type, m.ask)) await named;
  const e = engine;
  if (!e) return scope.postMessage({ type: "answer", id: m.id, value: null });
  const value = answer(e, m.type, m.ask as never);
  scope.postMessage(
    { type: "answer", id: m.id, value },
    m.type === "scene" ? buffers(value as Scene) : [],
  );
};
