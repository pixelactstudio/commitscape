import { useEffect, useState } from "react";
import type { Ground } from "./engine";
import type { Answers, Ask, Questions, Told } from "./protocol";

async function bytesOf(url: string): Promise<ArrayBuffer> {
  const answer = await fetch(url);
  if (!answer.ok) {
    const said = (await answer.json().catch(() => null)) as { error?: string } | null;
    throw new Error(said?.error ?? `The history could not be read (${answer.status}).`);
  }
  return answer.arrayBuffer();
}

/** The worker that knows the repository's history, asked one question at a time. */
export class TerrainClient {
  private readonly worker: Worker;
  private readonly waiting = new Map<number, (value: unknown) => void>();
  private next = 1;

  constructor(url: string, aspect: number, tell: (m: Exclude<Told, { type: "answer" }>) => void) {
    this.worker = new Worker(new URL("./terrain.worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = (e: MessageEvent<Told>) => {
      const m = e.data;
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
        this.send({ type: "open", map, aspect }, [map]);
        const got = await names;
        this.send({ type: "names", names: got }, got ? [got] : []);
      },
      (e: unknown) =>
        tell({
          type: "failed",
          message: e instanceof Error ? e.message : "The history could not be read.",
        }),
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
  | { phase: "failed"; message: string }
  | { phase: "ready"; ground: Ground; client: TerrainClient; named: boolean };

/** Opens a repository's history in a worker and follows it from loading to ready, or to what went wrong. */
export function useTerrain(url: string, aspect: number): TerrainState {
  const key = `${url} ${aspect}`;
  const [got, setGot] = useState<{ key: string; state: TerrainState } | null>(null);
  useEffect(() => {
    let client: TerrainClient | null = null;
    let live = true;
    const put = (state: TerrainState) => live && setGot({ key, state });
    try {
      client = new TerrainClient(url, aspect, (m) => {
        if (m.type === "failed") put({ phase: "failed", message: m.message });
        else if (m.type === "ready" && client)
          put({ phase: "ready", ground: m.ground, client, named: false });
        else if (m.type === "named" && live)
          setGot((s) =>
            s?.key === key && s.state.phase === "ready"
              ? { key, state: { ...s.state, named: true } }
              : s,
          );
      });
    } catch {
      queueMicrotask(() =>
        put({ phase: "failed", message: "This browser cannot work out the land." }),
      );
    }
    return () => {
      live = false;
      client?.close();
    };
  }, [key, url, aspect]);
  return got?.key === key ? got.state : { phase: "loading" };
}
