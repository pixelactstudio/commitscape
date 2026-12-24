import { useEffect, useRef, useState } from "react";
import type { Ground } from "./engine";
import type { Answers, Ask, Questions, Told } from "./protocol";
import type { TerrainSource } from "./source";

class StillReading extends Error {}

async function bytesOf(url: string): Promise<ArrayBuffer> {
  const answer = await fetch(url);
  if (!answer.ok) {
    const said = (await answer.json().catch(() => null)) as {
      error?: string;
      reason?: string;
    } | null;
    const message = said?.error ?? `The history could not be read (${answer.status}).`;
    throw said?.reason === "reading" ? new StillReading(message) : new Error(message);
  }
  return answer.arrayBuffer();
}

type Heard = Exclude<Told, { type: "answer" }> | { type: "waiting"; message: string };

/** The worker that knows the repository's history, asked one question at a time. */
export class TerrainClient implements TerrainSource {
  ground: Ground = null as unknown as Ground;
  private readonly worker: Worker;
  private readonly waiting = new Map<number, (value: unknown) => void>();
  private next = 1;

  constructor(url: string, tell: (m: Heard) => void) {
    this.worker = new Worker(new URL("./terrain.worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = (e: MessageEvent<Told>) => {
      const m = e.data;
      if (m.type === "ready") this.ground = m.ground;
      if (m.type !== "answer") return tell(m);
      this.waiting.get(m.id)?.(m.value);
      this.waiting.delete(m.id);
    };
    this.worker.onerror = (e) =>
      tell({
        type: "failed",
        message: e.message || "The land could not be worked out in this browser.",
      });
    const names = bytesOf(`${url}&part=names`).catch(() => null);
    bytesOf(`${url}&part=map`).then(
      async (map) => {
        this.send({ type: "open", map }, [map]);
        const got = await names;
        this.send({ type: "names", names: got }, got ? [got] : []);
      },
      (e: unknown) =>
        tell(
          e instanceof StillReading
            ? { type: "waiting", message: e.message }
            : {
                type: "failed",
                message: e instanceof Error ? e.message : "The history could not be read.",
              },
        ),
    );
  }

  private send(m: Ask, transfer: Transferable[] = []): void {
    this.worker.postMessage(m, transfer);
  }

  ask<K extends keyof Questions>(type: K, ask: Questions[K]): Promise<Answers[K]> {
    const id = this.next++;
    return new Promise((done) => {
      this.waiting.set(id, done as (value: unknown) => void);
      this.send({ type, id, ask } as Ask);
    });
  }

  close(): void {
    this.worker.terminate();
    this.waiting.clear();
  }
}

export type TerrainState =
  | { phase: "loading" }
  | { phase: "waiting"; message: string }
  | { phase: "failed"; message: string }
  | { phase: "ready"; source: TerrainSource };

/** Opens a repository's history in a worker and follows it from loading to ready, to waiting while the Report has not read the whole history, or to what went wrong. A newer history takes the place of an older one only when it is ready. */
export function useTerrain(url: string, attempt = 0): TerrainState {
  const key = `${url} ${attempt}`;
  const serving = useRef<TerrainClient | null>(null);
  const [got, setGot] = useState<{ key: string; state: TerrainState } | null>(null);
  useEffect(() => {
    let client: TerrainClient | null = null;
    let live = true;
    const put = (state: TerrainState) => {
      if (live && (state.phase === "ready" || !serving.current)) setGot({ key, state });
    };
    try {
      const next = new TerrainClient(url, (m) => {
        if (m.type === "failed") put({ phase: "failed", message: m.message });
        else if (m.type === "waiting") put({ phase: "waiting", message: m.message });
        else if (live) {
          const old = serving.current;
          serving.current = next;
          put({ phase: "ready", source: next });
          if (old) setTimeout(() => old.close(), 1000);
        }
      });
      client = next;
    } catch {
      queueMicrotask(() =>
        put({ phase: "failed", message: "This browser cannot work out the land." }),
      );
    }
    return () => {
      live = false;
      if (client !== serving.current) client?.close();
    };
  }, [key, url]);
  useEffect(
    () => () => {
      serving.current?.close();
      serving.current = null;
    },
    [],
  );
  return got && (got.key === key || got.state.phase === "ready") ? got.state : { phase: "loading" };
}
