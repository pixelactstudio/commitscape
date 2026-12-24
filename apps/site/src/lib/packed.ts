export type Packed = { packed: string } | { raw: unknown };

const ROWS = "";

const plain = (value: unknown): value is Record<string, unknown> => {
  if (value === null || typeof value !== "object") return false;
  const made = Object.getPrototypeOf(value) as unknown;
  return made === Object.prototype || made === null;
};

function columnsOf(rows: readonly unknown[]): string[] | null {
  const first = rows[0];
  if (rows.length < 2 || !plain(first)) return null;
  const keys = Object.keys(first);
  if (keys.length === 0) return null;
  for (const row of rows) {
    if (!plain(row)) return null;
    const own = Object.keys(row);
    if (own.length !== keys.length || own.some((k, i) => k !== keys[i])) return null;
  }
  return keys;
}

function folded(value: unknown): unknown {
  if (value === undefined) return { [ROWS]: 0 };
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (Number.isFinite(value)) return value;
  if (Array.isArray(value)) {
    const keys = columnsOf(value);
    if (!keys) return value.map(folded);
    const columns = keys.map((k) => folded(value.map((row: Record<string, unknown>) => row[k])));
    return { [ROWS]: keys, columns };
  }
  if (!plain(value) || ROWS in value) throw new TypeError("Not plain data.");
  return Object.fromEntries(
    Object.entries(value).flatMap(([k, v]) => (v === undefined ? [] : [[k, folded(v)]])),
  );
}

function unfolded(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(unfolded);
  const found = value as Record<string, unknown>;
  const keys = found[ROWS];
  if (keys === 0) return undefined;
  if (Array.isArray(keys)) {
    const columns = (found.columns as unknown[]).map(unfolded) as unknown[][];
    return columns[0]!.map((_, i) =>
      Object.fromEntries(keys.map((k: string, at) => [k, columns[at]![i]])),
    );
  }
  for (const k of Object.keys(found)) found[k] = unfolded(found[k]);
  return found;
}

const quotesSwapped = (text: string) => text.replace(/["']/g, (q) => (q === '"' ? "'" : '"'));

/** An answer written short, for the page it is sent in: the keys of a list of alike rows once, and the quotes the page would escape swapped for ones it does not. What is not plain data stays as it is. */
export function pack(data: unknown): Packed {
  try {
    return { packed: quotesSwapped(JSON.stringify(folded(data))) };
  } catch {
    return { raw: data };
  }
}

/** The answer `pack` wrote. */
export function unpack(sent: Packed): unknown {
  return "packed" in sent ? unfolded(JSON.parse(quotesSwapped(sent.packed))) : sent.raw;
}
