/// <reference lib="webworker" />
import { prepare, search, type Prepared, type Query } from "@commitscape/data";

let prepared: Prepared | null = null;

self.onmessage = (
  e: MessageEvent<{ list?: Parameters<typeof prepare>[0]; id?: number; query?: Query }>,
) => {
  if (e.origin && e.origin !== self.location.origin) return;
  const m = e.data;
  if (m.list) {
    prepared = prepare(m.list);
    return;
  }
  if (!prepared || m.query === undefined) return;
  const rows = search(prepared, m.query);
  (self as unknown as Worker).postMessage({ id: m.id, rows }, [rows.buffer]);
};
