import { decodeAtlas, decodeNames } from "@commitscape/data/universe";
import { TerrainEngine } from "./engine";
import type { Ask, Told } from "./protocol";

const scope = self as unknown as {
  postMessage(message: Told, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<Ask>) => void) | null;
};

let engine: TerrainEngine | null = null;
let gotNames: () => void = () => undefined;
const named = new Promise<void>((done) => {
  gotNames = done;
});

const answer = (id: number, value: unknown, transfer?: Transferable[]) =>
  scope.postMessage({ type: "answer", id, value }, transfer);

function open(map: ArrayBuffer, aspect: number): void {
  try {
    engine = new TerrainEngine(decodeAtlas(new Uint8Array(map)), aspect);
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
    scope.postMessage({ type: "named" });
  }
}

scope.onmessage = async (event) => {
  if (event.origin && event.origin !== self.location.origin) return;
  const m = event.data;
  if (m.type === "open") return open(m.map, m.aspect);
  if (m.type === "names") return takeNames(m.names);
  const e = engine;
  if (!e) return answer(m.id, null);
  switch (m.type) {
    case "scene": {
      const s = e.scene(m.ask.view, m.ask.holders);
      return answer(m.id, s, [
        s.state.buffer,
        s.lines.buffer,
        s.commits.buffer,
        s.holder.buffer,
        s.presence.buffer,
        s.touched.buffer,
        s.born.buffer,
      ]);
    }
    case "stretch":
      return answer(m.id, e.stretch(m.ask.from, m.ask.to, m.ask.view));
    case "busiest":
      return answer(m.id, e.busiest(m.ask.view));
    case "path":
      await named;
      return answer(m.id, e.path(m.ask.rank, m.ask.to));
    case "rank":
      await named;
      return answer(m.id, e.rankOfPath(m.ask.path));
    case "find":
      await named;
      return answer(m.id, e.find(m.ask.words));
  }
};
