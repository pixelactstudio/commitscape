import { FOLDERS, type FolderName, type PersonId } from "./history";
import { alloc, rnd, sum, times } from "./random";

export type Holder = PersonId | "x";

export type AtlasFile = {
  folder: FolderName;
  part: string;
  lines: number;
  weight: number;
  heat: number;
  name?: string;
  commits?: number;
  owner: Holder;
};

type Part = [name: string, share: number, busy: number, holder: PersonId];

export const PARTS_OF: Record<FolderName, Part[]> = {
  render: [
    ["stream", 0.2, 3, "priya"],
    ["tree", 0.24, 1.6, "jordan"],
    ["hydrate", 0.18, 1, "tomas"],
    ["cache", 0.16, 0.8, "jordan"],
    ["errors", 0.12, 0.7, "priya"],
    ["compat", 0.1, 0.2, "tomas"],
  ],
  router: [
    ["match", 0.26, 2.2, "maya"],
    ["loaders", 0.24, 3, "maya"],
    ["history", 0.18, 0.7, "jordan"],
    ["manifest", 0.2, 1, "jordan"],
    ["links", 0.12, 0.6, "jordan"],
  ],
  server: [
    ["actions", 0.24, 3, "priya"],
    ["auth", 0.3, 0.9, "tomas"],
    ["http", 0.26, 1, "priya"],
    ["workers", 0.2, 0.6, "jordan"],
  ],
  i18n: [
    ["messages", 0.5, 1, "ines"],
    ["format", 0.28, 0.6, "ines"],
    ["locale", 0.22, 1.6, "riley"],
  ],
  adapters: [
    ["node", 0.36, 1.4, "morgan"],
    ["edge", 0.34, 1.2, "leo"],
    ["static", 0.3, 0.6, "jordan"],
  ],
  cli: [
    ["commands", 0.44, 1.6, "riley"],
    ["prompts", 0.24, 0.5, "jordan"],
    ["output", 0.32, 0.8, "riley"],
  ],
  devtools: [
    ["panel", 0.4, 1, "jordan"],
    ["inspect", 0.34, 0.5, "leo"],
    ["bridge", 0.26, 0.4, "jordan"],
  ],
  build: [
    ["plugins", 0.5, 1.4, "sam"],
    ["graph", 0.3, 0.9, "sam"],
    ["minify", 0.2, 0.4, "tomas"],
  ],
  utils: [
    ["paths", 0.34, 1, "kenji"],
    ["async", 0.3, 1.3, "maya"],
    ["types", 0.36, 0.4, "tomas"],
  ],
  scripts: [
    ["release", 0.55, 1, "maya"],
    ["bench", 0.45, 0.5, "tomas"],
  ],
};

const PINNED: Record<string, string> = {
  "loaders.ts": "loaders",
  "loaders.test.ts": "loaders",
  "matcher.ts": "match",
  "actions.ts": "actions",
  "stream.ts": "stream",
  "manifest.ts": "graph",
};

const NEAR: Partial<Record<PersonId, Holder>> = {
  tomas: "x",
  priya: "jordan",
  jordan: "priya",
  maya: "jordan",
  ines: "riley",
  morgan: "kenji",
  leo: "jordan",
  riley: "jordan",
  sam: "x",
  kenji: "x",
};

function lay(): AtlasFile[] {
  const r = rnd(9001);
  const all: AtlasFile[] = [];
  for (const f of FOLDERS) {
    const raw = times(f.files, () => Math.exp((r() + r() + r() - 1.5) * 2.1));
    const s = sum(raw);
    for (const v of raw)
      all.push({
        folder: f.name,
        part: "",
        lines: Math.max(4, Math.min(2100, Math.round((v / s) * f.kiloLines * 1000))),
        weight:
          Math.pow(r(), 2.4) * (f.window / f.files) * (0.5 + (v / s) * f.files * 0.5),
        heat: 0,
        owner: "x",
      });
  }
  const by = [...all].sort((a, b) => b.weight - a.weight);
  const cut = [3, 91, 403, 1264];
  by.forEach((q, i) => {
    q.heat = i < cut[0] ? 4 : i < cut[1] ? 3 : i < cut[2] ? 2 : i < cut[3] ? 1 : 0;
  });
  const name = (folder: FolderName, file: string, commits: number, lines: number, heat: number) => {
    const q = all
      .filter((x) => x.folder === folder && !x.name)
      .sort((a, b) => Math.abs(a.heat - heat) - Math.abs(b.heat - heat) || b.weight - a.weight)[0];
    const swap = all.find((x) => x.heat === heat && !x.name && x !== q);
    if (q.heat !== heat && swap) {
      const o = q.heat;
      q.heat = heat;
      swap.heat = o;
    }
    Object.assign(q, { name: file, commits, lines });
  };
  name("router", "loaders.ts", 61, 1840, 4);
  name("server", "actions.ts", 48, 1310, 4);
  name("render", "stream.ts", 44, 2100, 4);
  name("router", "loaders.test.ts", 39, 1120, 3);
  name("router", "matcher.ts", 38, 1420, 3);
  name("build", "manifest.ts", 22, 640, 3);
  return all;
}

function hold(files: AtlasFile[]) {
  const r = rnd(77);
  for (const f of FOLDERS) {
    const parts = PARTS_OF[f.name];
    const own = files.filter((q) => q.folder === f.name);
    const cap = alloc(
      parts.map((x) => x[1]),
      own.length,
    );
    const hot = [...own].sort((a, b) => b.heat - a.heat || b.weight - a.weight);
    const free = parts.map((x, i) => ({ part: x[0], busy: x[2], room: cap[i] }));
    for (const q of own) {
      const pin = q.name ? PINNED[q.name] : undefined;
      if (!pin) continue;
      const s = free.find((x) => x.part === pin);
      if (!s) continue;
      q.part = s.part;
      s.room--;
    }
    for (const q of hot) {
      if (q.part) continue;
      const w = free.map((s) =>
        s.room > 0 ? s.room * (q.heat ? Math.pow(s.busy, q.heat * 0.9) : 1 / s.busy) : 0,
      );
      let z = r() * sum(w);
      let i = 0;
      while (i < w.length - 1 && (z -= w[i]) > 0) i++;
      q.part = free[i].part;
      free[i].room--;
    }
    for (const q of own) {
      const holder = parts.find((x) => x[0] === q.part)?.[3] ?? "maya";
      q.owner = r() < (holder === "maya" ? 1 : 0.9) ? holder : (NEAR[holder] ?? "x");
    }
  }
  const mine = () => files.filter((z) => z.owner === "maya");
  let guard = 0;
  while (mine().length > 223 && guard++ < 999) {
    const q = files
      .filter((x) => x.owner === "maya" && !x.name)
      .sort(
        (a, b) =>
          Number(a.folder === "router") - Number(b.folder === "router") || a.heat - b.heat,
      )[0];
    q.owner = "jordan";
  }
  while (mine().length < 223 && guard++ < 999) {
    const q =
      files.find((x) => x.folder === "router" && x.part === "manifest" && x.owner !== "maya") ??
      files.find((x) => x.folder === "render" && x.part === "stream" && x.owner !== "maya");
    if (q) q.owner = "maya";
  }
  const loaders = files.find((q) => q.name === "loaders.ts");
  if (loaders) loaders.owner = "maya";
}

function measure(files: AtlasFile[]) {
  for (const f of FOLDERS) {
    const own = files.filter((q) => q.folder === f.name);
    const free = own.filter((q) => !q.name);
    const k = f.kiloLines * 1000 - sum(own.filter((q) => q.name).map((q) => q.lines));
    const v = alloc(
      free.map((q) => q.lines),
      k,
    );
    free.forEach((q, i) => {
      q.lines = Math.min(2090, Math.max(2, v[i]));
    });
    let d = f.kiloLines * 1000 - sum(own.map((q) => q.lines));
    let i = 0;
    const order = free.filter((q) => q.lines < 1500).sort((a, b) => b.lines - a.lines);
    while (d !== 0) {
      const q = order[i++ % order.length];
      const s = Math.sign(d) * Math.min(Math.abs(d), 7);
      if (q.lines + s > 2) {
        q.lines += s;
        d -= s;
      }
    }
  }
}

const tomasAuth = (files: AtlasFile[]) =>
  files
    .filter((x) => x.folder === "server" && x.part === "auth" && x.owner === "tomas")
    .sort((a, b) => b.lines - a.lines);

function nameTheRest(files: AtlasFile[]) {
  ["session.ts", "tokens.ts", "oauth-providers.ts", "cookies.ts"].forEach((n) => {
    const q = tomasAuth(files).filter((x) => x.heat > 0 && !x.name)[0];
    q.name = n;
  });
  const rest = tomasAuth(files)
    .slice(0, 4)
    .filter((x) => !x.name);
  ["legacy-login.ts", "saml.ts", "password.ts"].forEach((n, i) => {
    if (rest[i]) rest[i].name = n;
  });
}

export const FILES: AtlasFile[] = (() => {
  const files = lay();
  hold(files);
  measure(files);
  nameTheRest(files);
  return files;
})();
