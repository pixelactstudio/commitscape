import { useEffect, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { FilesLand } from "../src/drawings/FilesLand";
import { layoutLand, type LandFile } from "../src/drawings/land";
import { fitLand } from "../src/drawings/land-view";
import { bytesOf, type Place, type Shown } from "../src/terrain/land";
import { lookOf, reader } from "../src/terrain/look";
import { outline } from "../src/terrain/names";
import Stage, { type Mark, type StageApi } from "../src/terrain/Stage";
import "./lab.css";

const q = new URLSearchParams(location.search);
const theme = q.get("theme") ?? "light";
const by = q.get("by") ?? "changes";
const view = q.get("view") ?? "far";
const times = Number(q.get("times") ?? 1);
document.documentElement.dataset.theme = theme;

let seed = 77;
const r = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const FOLDS: [string, number, number, [string, number, number][]][] = [
  ["render", 348, 116, [["stream", 0.2, 3], ["tree", 0.24, 1.6], ["hydrate", 0.18, 1], ["cache", 0.16, 0.8], ["errors", 0.12, 0.7], ["compat", 0.1, 0.2]]],
  ["router", 286, 82, [["match", 0.26, 2.2], ["loaders", 0.24, 3], ["history", 0.18, 0.7], ["manifest", 0.2, 1], ["links", 0.12, 0.6]]],
  ["server", 271, 71, [["actions", 0.24, 3], ["auth", 0.3, 0.9], ["http", 0.26, 1], ["workers", 0.2, 0.6]]],
  ["i18n", 214, 33, [["messages", 0.5, 1], ["format", 0.28, 0.6], ["locale", 0.22, 1.6]]],
  ["adapters", 176, 45, [["node", 0.36, 1.4], ["edge", 0.34, 1.2], ["static", 0.3, 0.6]]],
  ["cli", 158, 32, [["commands", 0.44, 1.6], ["prompts", 0.24, 0.5], ["output", 0.32, 0.8]]],
  ["devtools", 149, 35, [["panel", 0.4, 1], ["inspect", 0.34, 0.5], ["bridge", 0.26, 0.4]]],
  ["build", 124, 34, [["plugins", 0.5, 1.4], ["graph", 0.3, 0.9], ["minify", 0.2, 0.4]]],
  ["utils", 118, 19, [["paths", 0.34, 1], ["async", 0.3, 1.3], ["types", 0.36, 0.4]]],
  ["scripts", 62, 8, [["release", 0.55, 1], ["bench", 0.45, 0.5]]],
];
type F = LandFile & { heat: number; who: number };
const files: F[] = [];
for (let t = 0; t < times; t++)
  for (const [folder, n, k, parts] of FOLDS) {
    const raw = Array.from({ length: n }, () => Math.exp((r() + r() + r() - 1.5) * 2.1));
    const total = raw.reduce((a, b) => a + b, 0);
    raw.forEach((v, i) => {
      let z = r();
      const part = parts.find((p) => (z -= p[1]) < 0) ?? parts[0]!;
      const owner = r();
      files.push({
        id: `${folder}${t}/${i}`,
        folder: `${folder}${t || ""}`,
        region: part[0],
        lines: Math.max(4, Math.min(2100, (v / total) * k * 1000)),
        born: r() * 100,
        deleted: false,
        heat: r() ** 2.4 * part[2] ** 2.2 * (0.6 + (v / total) * n * 0.4),
        who: part[0] === "auth" || part[0] === "hydrate" ? (owner < 0.9 ? 3 : 1) : part[0] === "match" || part[0] === "loaders" ? 0 : owner < 0.12 ? 2 : 1,
      });
    });
    for (let i = 0; i < n * 0.45; i++)
      files.push({ id: `${folder}${t}/dead${i}`, folder: `${folder}${t || ""}`, region: parts[i % parts.length]![0], lines: 0, born: r() * 100, deleted: true, heat: 0, who: 1 });
  }
const heats = files.map((f) => f.heat).sort((a, b) => b - a);
const cut = [3, 91, 403, 1264].map((c) => heats[c * times] as number);
const land = layoutLand(files, { aspect: Number(q.get("aspect") ?? 1.05), columns: 40000 });
const n = land.columns.length;
const place: Place = {
  count: n,
  x: Float32Array.from(land.columns, (c) => c.x),
  z: Float32Array.from(land.columns, (c) => c.z),
  region: Int32Array.from(land.columns, (c) => c.region),
};
const read = reader();
const TONES = ["data-ground", "data-amount-2", "data-amount-4", "data-amount-6", "data-amount-7"];
const OWNERS: [string, number][] = [["data-you", 0], ["data-held", 0], ["data-quiet", 2], ["status-act", 1]];
const height = new Float32Array(n);
const colour = new Uint8Array(n * 4);
land.columns.forEach((c, i) => {
  const f = files[c.files[0] as number] as F;
  height[i] = c.deleted ? -0.3 : 0.5 + c.tall * 7.5;
  const tone = cut.findIndex((v) => f.heat > v);
  const band = tone < 0 ? 0 : 4 - tone;
  const [name, style] = by === "owner" ? OWNERS[f.who]! : [TONES[band]!, band >= 3 ? 4 : 0];
  colour.set(c.deleted ? bytesOf(read("data-shoal")) : bytesOf(read(name), style), i * 4);
});
const shown: Shown = { height, colour };
const all: Mark[] = land.islands.map((q_, i) => ({
  id: i,
  name: q_.name,
  detail: String(q_.files),
  outline: outline(q_.columns.map((c) => [land.columns[c]!.x, land.columns[c]!.z] as const)),
  weight: q_.files,
  inside: false,
}));
const router = land.islands.findIndex((i) => i.name === "router");
const inner: Mark[] = [
  ...all,
  ...land.regions.flatMap((g, i) =>
    g.island === router
      ? [{ id: 1000 + i, name: g.name, detail: String(g.columns.length), outline: outline(g.columns.map((c) => [land.columns[c]!.x, land.columns[c]!.z] as const)), weight: 1e5 + g.columns.length, inside: true }]
      : [],
  ),
];
const hot = land.columns
  .map((c, i) => ({ i, c, heat: files[c.files[0] as number]!.heat }))
  .sort((a, b) => b.heat - a.heat);
const chosen = hot.find((h) => h.c.island === router && h.c.tall > 0.25)!.i;
const threads = [hot[0]!.i, hot[3]!.i, hot[9]!.i].filter((i) => i !== chosen).map((rank, i) => ({ rank, name: ["stream.ts", "matcher.ts", "manifest.ts"][i]!, detail: ["51%", "28%", "19%"][i]! }));

declare global {
  interface Window {
    __READY__?: boolean;
    __STATS__?: StageApi["stats"];
  }
}

const INSETS = { top: 96, right: 40, bottom: 92, left: 28 };
const toneOf = (i: number) => {
  const c = land.columns[i]!;
  if (c.deleted) return "data-shoal";
  const f = files[c.files[0] as number] as F;
  const tone = cut.findIndex((v) => f.heat > v);
  return by === "owner" ? OWNERS[f.who]![0] : TONES[tone < 0 ? 0 : 4 - tone]!;
};

function Lab() {
  const look = useMemo(() => lookOf(read), []);
  useEffect(() => {
    if (view === "svg") setTimeout(() => (window.__READY__ = true), 300);
  }, []);
  const wantsFile = view === "file" || view === "stand";
  const width = window.innerWidth;
  const tall = window.innerHeight;
  const still = fitLand(land, { width, height: tall, top: INSETS.top, bottom: INSETS.bottom, side: INSETS.left });
  if (view === "svg")
    return (
      <div style={{ position: "relative", width: "100vw", height: "100vh" }}>
        <FilesLand
          files={files}
          land={land}
          width={width}
          height={tall}
          top={INSETS.top}
          bottom={INSETS.bottom}
          label="The land"
          tone={(i) => toneOf(i)}
          describe={() => ({ title: "" })}
          names={(i) => ({ name: land.islands[i]!.name, detail: String(land.islands[i]!.files) })}
          still
        />
        <Title />
      </div>
    );
  return (
    <div style={{ position: "relative", width: "100vw", height: "100vh" }}>
      <Stage
        still={still}
        place={place}
        look={look}
        marks={view === "inside" || view === "low" || view === "stand" ? inner : all}
        chosen={wantsFile ? { rank: chosen, name: "loaders.ts", detail: "" } : null}
        threads={wantsFile ? threads : []}
        insets={INSETS}
        calm
        nameOf={(rank) => `file-${rank}.ts`}
        onPoint={() => undefined}
        onPick={() => undefined}
        onMark={() => undefined}
        onLost={() => document.title = "lost"}
        onReady={(api) => {
          api.show(shown, 0);
          const pts = land.islands[router]!.columns.flatMap((c) => [land.columns[c]!.x, land.columns[c]!.z]);
          if (view === "inside") api.visit(pts);
          if (view === "low") {
            api.visit(pts);
            api.land.turn(0.7, -0.38);
            api.land.zoom(0.6);
          }
          if (view === "stand") api.stand(chosen);
          if (view === "take") api.land.holdStill();
          window.__STATS__ = api.stats;
          setTimeout(() => (window.__READY__ = true), 400);
        }}
      />
      <Title />
    </div>
  );
}

function Title() {
  return (
    <div style={{ position: "absolute", left: 24, top: 22, font: "600 20px/26px IBM Plex Sans", color: "var(--text-primary)" }}>
      Loaders and stream change the most
      <div style={{ font: "400 14px/20px IBM Plex Sans", color: "var(--text-secondary)", marginTop: 4 }}>A column is a file: taller has more lines, a stronger colour has more commits.</div>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<Lab />);
