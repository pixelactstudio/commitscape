import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  ChevronLeft,
  ChevronRight,
  Maximize02,
  Minus,
  PauseCircle,
  Play,
  Plus,
} from "@untitledui/icons";
import { Drawer, DrawerBackdrop, DrawerContent, DrawerTitle } from "@ui-sdk/react/drawer";
import { WEEK_SECONDS } from "@commitscape/data/universe";
import type { Params } from "@commitscape/data";
import { FilesLand } from "../drawings/FilesLand";
import { HistoryStrip } from "../drawings/HistoryStrip";
import type { LandFile } from "../drawings/land";
import { fitLand } from "../drawings/land-view";
import { Button } from "../ds/Button";
import { cx } from "../ds/cx";
import { SHEET, VEIL } from "../ds/frame/PhoneNav";
import { IconButton } from "../ds/IconButton";
import { PhoneSheetHead } from "../ds/PhoneSheetHead";
import { ViewTab } from "../ds/ViewTab";
import { grouped } from "../format";
import { PageBarParts } from "../pageBar";
import {
  FILE_STATE,
  type FileFacts,
  type Found,
  type Left,
  type Scene,
  type Stretch,
} from "./engine";
import { Find } from "./Find";
import { useMedia, useSize, useThemeStamp, useWebgl } from "./hooks";
import { Islet } from "./Islet";
import { TerrainKey } from "./Key";
import { lookOf, reader } from "./look";
import { outline } from "./names";
import { bandsOf, COLOURINGS, NO_ROW, painted, RISE, STYLE, type Colouring } from "./paint";
import { changedWords, FilePanel, PlacePanel } from "./Panel";
import type { TerrainSource } from "./source";
import type { Mark, StageApi, Thread } from "./Stage";
import { findingOf, legendOf, shortMonth, spanWords, splitPath } from "./words";

const Stage = lazy(() => import("./Stage"));

/** What the Terrain shows: the colouring, the Window, the folder it stands in and the file chosen. */
export type TerrainView = {
  by: Colouring;
  from: number;
  to: number;
  folder: string | null;
  path: string | null;
};

export type TerrainPageProps = {
  source: TerrainSource;
  name: string;
  view: TerrainView;
  you: number;
  readerId: number | null;
  asked: Params;
  onView: (next: Partial<TerrainView>) => void;
  onWindow: (from: number, to: number) => void;
  onOpenFile: (path: string) => void;
  onOpenFolder: (path: string) => void;
  onHistory: (path: string) => void;
  onStage?: (api: StageApi) => void;
};

const COLOUR_WORDS: Record<Colouring, string> = {
  changes: "Changes",
  owner: "Main owner",
  age: "Age",
  language: "Language",
};

const DESK = { top: 88, right: 24, bottom: 16, left: 24 };
const PHONE = { top: 76, right: 12, bottom: 12, left: 12 };
const NO_FILES: LandFile[] = [];
const STEP_MS = 260;
const DESK_BELOW = 9;
const SIGNS_AT_MOST = 48;
const BAND_FADE = 16;
const RELATION_LEAST = 110;
const BAND =
  "pointer-events-none absolute inset-x-0 top-0 bg-linear-to-b from-surface-sheet from-60% to-transparent pb-8";
const NO_MARKS: Mark[] = [];
const PHONE_BELOW = 76;
const MONTH = 30.44 * 86_400;

type Place = {
  kind: "island" | "region";
  index: number;
  path: string;
  name: string;
  from: number;
  to: number;
  parent: string | null;
};

const placeOf = (source: TerrainSource, folder: string | null): Place | null => {
  if (!folder) return null;
  const clean = folder.replace(/^\/+|\/+$/g, "");
  const g = source.ground;
  const i = g.islands.findIndex((x) => x.path === clean);
  if (i >= 0) {
    const x = g.islands[i]!;
    return {
      kind: "island",
      index: i,
      path: x.path,
      name: x.name,
      from: x.from,
      to: x.to,
      parent: null,
    };
  }
  const r = g.regions.findIndex((x) => x.path === clean);
  if (r < 0) return null;
  const x = g.regions[r]!;
  return {
    kind: "region",
    index: r,
    path: x.path,
    name: x.name,
    from: x.from,
    to: x.to,
    parent: g.islands[x.island]?.path ?? null,
  };
};

/** The Terrain page: the land in three dimensions or as a still drawing, its key, the whole history to choose the Window from, and the panel of the file or folder chosen. */
export function TerrainPage(props: TerrainPageProps) {
  const { source, view, you } = props;
  const ground = source.ground;
  const narrow = useMedia("(max-width: 639px)");
  const [root, rootSize] = useSize<HTMLDivElement>();
  const phone = rootSize.width > 0 ? rootSize.width < 640 : narrow;
  const rootEl = useRef<HTMLDivElement | null>(null);
  const attach = useCallback(
    (el: HTMLDivElement | null) => {
      rootEl.current = el;
      root(el);
    },
    [root],
  );
  const [top, setTop] = useState(0);
  useLayoutEffect(() => {
    const read = () => {
      const el = rootEl.current;
      if (el) setTop(Math.round(el.getBoundingClientRect().top + window.scrollY));
    };
    read();
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, [view.folder, view.path, phone]);
  const below = phone ? PHONE_BELOW : DESK_BELOW;
  const height = top > 0 ? `calc(100dvh - ${top + below}px)` : undefined;
  const calm = useMedia("(prefers-reduced-motion: reduce)");
  const gl = useWebgl();
  const stamp = useThemeStamp();
  const read = useMemo(() => {
    void stamp;
    return reader();
  }, [stamp]);
  const look = useMemo(() => lookOf(read), [read]);
  const [attempt, setAttempt] = useState(0);
  const [lost, setLost] = useState(false);
  const [first, setFirst] = useState(false);
  const [stillGone, setStillGone] = useState(false);
  const [api, setApi] = useState<StageApi | null>(null);
  const [only, setOnly] = useState<number | null>(null);
  const [pointed, setPointed] = useState<{
    rank: number;
    x: number;
    y: number;
    keys: boolean;
  } | null>(null);
  const [replay, setReplay] = useState<{ from: number; to: number } | null>(null);
  const [frozen, setFrozen] = useState<number[] | null>(null);
  const [sheet, setSheet] = useState(false);
  const [box, size] = useSize<HTMLDivElement>();
  const stageEl = useRef<HTMLDivElement>(null);
  const [head, headSize] = useSize<HTMLDivElement>();
  const insets = useMemo(() => {
    const base = phone ? PHONE : DESK;
    const top = Math.round(headSize.height) - BAND_FADE;
    return top > base.top ? { ...base, top } : base;
  }, [phone, headSize.height]);

  const shown = replay ?? { from: view.from, to: view.to };
  const place = useMemo(() => placeOf(source, view.folder), [source, view.folder]);
  const span = spanWords(view.from, view.to, ground.origin);

  const [scene, setScene] = useState<Scene | null>(null);
  useEffect(() => {
    let live = true;
    void source
      .ask("scene", { view: { from: shown.from, to: shown.to }, holders: view.by === "owner" })
      .then((s) => live && setScene(s));
    return () => {
      live = false;
    };
  }, [source, shown.from, shown.to, view.by]);

  const bands = useMemo(() => frozen ?? (scene ? bandsOf(scene.commits) : []), [frozen, scene]);
  const paint = useMemo(
    () =>
      scene
        ? painted(
            ground,
            scene,
            {
              by: view.by,
              you,
              bands,
              only,
              inside: place ? [place.from, place.to] : null,
              rise: RISE,
            },
            read,
          )
        : null,
    [ground, scene, view.by, you, bands, only, place, read],
  );

  const [chosen, setChosen] = useState(-1);
  useEffect(() => {
    if (!view.path) {
      setChosen(-1);
      return;
    }
    let live = true;
    void source.ask("rank", { path: view.path }).then((r) => live && setChosen(r));
    return () => {
      live = false;
    };
  }, [source, view.path]);

  const [facts, setFacts] = useState<FileFacts | null>(null);
  useEffect(() => {
    if (chosen < 0) {
      setFacts(null);
      return;
    }
    let live = true;
    void source
      .ask("file", { rank: chosen, view: { from: view.from, to: view.to }, you })
      .then((f) => live && setFacts(f));
    return () => {
      live = false;
    };
  }, [source, chosen, view.from, view.to, you]);

  const [stretch, setStretch] = useState<{
    stretch: Stretch;
    busiest: string | null;
    parentLines: number;
    left: Left | null;
  } | null>(null);
  useEffect(() => {
    if (!place) {
      setStretch(null);
      return;
    }
    let live = true;
    const v = { from: view.from, to: view.to };
    const up =
      place.kind === "region" ? ground.islands[ground.regions[place.index]?.island ?? -1] : null;
    void (async () => {
      const s = await source.ask("stretch", { from: place.from, to: place.to, view: v });
      const [busiest, outer] = await Promise.all([
        s.busiest ? source.ask("path", { rank: s.busiest.rank, to: v.to }) : null,
        source.ask("stretch", { from: up?.from ?? 0, to: up?.to ?? ground.count, view: v }),
      ]);
      const gone = goneOf(s, view.by);
      const left = gone
        ? await source.ask("left", {
            from: place.from,
            to: place.to,
            person: gone.person,
            view: v,
            you,
          })
        : null;
      if (live) setStretch({ stretch: s, busiest, parentLines: outer.lines, left });
    })();
    return () => {
      live = false;
    };
  }, [source, ground, place, view.from, view.to, view.by, you]);

  const [busiest, setBusiest] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    void source.ask("busiest", { view: { from: view.from, to: view.to } }).then((b) => {
      if (!live) return;
      const named = b.map((r) => {
        const region = ground.regions[r.region];
        const island = ground.islands[region?.island ?? -1]?.name;
        const name = region?.name || island || "the top folder";
        return { name, longer: region?.name && island ? `${region.name} in ${island}` : name };
      });
      const twice = named.length > 1 && named[0]?.name === named[1]?.name;
      setBusiest(named.map((n) => (twice ? n.longer : n.name)));
    });
    return () => {
      live = false;
    };
  }, [source, ground, view.from, view.to]);

  const names = useRef(new Map<number, string>());
  const asked = useRef(new Set<number>());
  const [, setNamed] = useState(0);
  const nameOf = useCallback(
    (rank: number): string | null => {
      const known = names.current.get(rank);
      if (known !== undefined) return known;
      if (!asked.current.has(rank)) {
        asked.current.add(rank);
        void source.ask("path", { rank, to: view.to }).then((path) => {
          names.current.set(rank, splitPath(path)[1]);
          setNamed((n) => n + 1);
        });
      }
      return null;
    },
    [source, view.to],
  );

  const where = useMemo(
    () => ({ count: ground.count, x: ground.x, z: ground.z, region: ground.region }),
    [ground],
  );

  const rankOfColumn = useMemo(() => {
    const out = new Int32Array(ground.land.columns.length).fill(-1);
    ground.column.forEach((c, rank) => {
      out[c] = rank;
    });
    return out;
  }, [ground]);

  const state = scene?.state ?? null;
  const outlines = useMemo(() => {
    const of = (from: number, to: number) => {
      const pts: [number, number][] = [];
      for (let r = from; r < to; r++)
        if (!state || state[r] === FILE_STATE.there)
          pts.push([ground.x[r] as number, ground.z[r] as number]);
      return outline(pts);
    };
    return {
      islands: ground.islands.map((x) => of(x.from, x.to)),
      regions: ground.regions.map((g) => of(g.from, g.to)),
      centres: ground.islands.map((x): [number, number] => {
        let cx = 0;
        let cz = 0;
        for (let r = x.from; r < x.to; r++) {
          cx += ground.x[r] as number;
          cz += ground.z[r] as number;
        }
        const n = Math.max(1, x.to - x.from);
        return [cx / n, cz / n];
      }),
    };
  }, [ground, state]);

  const living = useMemo(() => {
    const alive = ground.land.columns.filter((c) => !c.deleted);
    if (alive.length === 0) return ground.land;
    const bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
    for (const c of alive) {
      bounds.minX = Math.min(bounds.minX, c.x);
      bounds.maxX = Math.max(bounds.maxX, c.x);
      bounds.minZ = Math.min(bounds.minZ, c.z);
      bounds.maxZ = Math.max(bounds.maxZ, c.z);
    }
    return { ...ground.land, bounds };
  }, [ground]);

  const standingIn = useCallback(
    (from: number, to: number): number => {
      if (!paint) return 0;
      let n = 0;
      for (let r = from; r < to; r++) if (paint.row[r] !== NO_ROW) n++;
      return n;
    },
    [paint],
  );

  const islandDetail = useCallback(
    (from: number, to: number): string | null => {
      if (!paint) return null;
      let standing = 0;
      let gone = 0;
      for (let r = from; r < to; r++) {
        const row = paint.row[r] as number;
        if (row === NO_ROW) continue;
        standing++;
        if (view.by === "owner" && paint.tones[row]?.style === STYLE.hollow) gone++;
      }
      if (view.by === "owner")
        return gone > 0 ? `${Math.max(1, Math.round((gone * 100) / standing))}% Gone` : null;
      return grouped(standing);
    },
    [paint, view.by],
  );

  const island = place
    ? place.kind === "island"
      ? place.index
      : (ground.regions[place.index]?.island ?? -1)
    : -1;
  const marks = useMemo<Mark[]>(() => {
    const out: Mark[] = [];
    ground.islands.forEach((x, i) => {
      if (standingIn(x.from, x.to) > 0)
        out.push({
          id: i,
          name: x.name || props.name,
          detail: islandDetail(x.from, x.to),
          outline: outlines.islands[i] ?? [],
          weight: x.to - x.from,
          region: -1,
          around: outlines.centres[i] ?? [0, 0],
        });
    });
    const size = (r: number) => (ground.regions[r]?.to ?? 0) - (ground.regions[r]?.from ?? 0);
    const signs = (ground.islands[island]?.regions ?? [])
      .filter((r) => {
        const region = ground.regions[r];
        return region?.name && standingIn(region.from, region.to) > 0;
      })
      .sort((a, b) => size(b) - size(a))
      .slice(0, SIGNS_AT_MOST);
    for (const g of signs) {
      const region = ground.regions[g];
      if (region)
        out.push({
          id: 10_000 + g,
          name: region.name,
          detail: islandDetail(region.from, region.to),
          outline: outlines.regions[g] ?? [],
          weight: 1e6 + region.to - region.from,
          region: g,
          around: outlines.centres[island] ?? [0, 0],
        });
    }
    return out;
  }, [ground, island, islandDetail, standingIn, outlines, props.name]);

  const chosenThread = useMemo<Thread | null>(
    () =>
      chosen >= 0 && view.path ? { rank: chosen, name: splitPath(view.path)[1], detail: "" } : null,
    [chosen, view.path],
  );
  const threads = useMemo<Thread[]>(
    () =>
      (facts?.coupled ?? []).map((c) => ({
        rank: c.rank,
        name: splitPath(c.path)[1],
        detail: `${Math.round(c.share * 100)}%`,
      })),
    [facts],
  );

  const choose = useCallback(
    (rank: number, enter = true) => {
      if (rank < 0) return;
      void source.ask("path", { rank, to: view.to }).then((path) => {
        if (!path) return;
        const r = ground.region[rank] ?? -1;
        const owner = ground.regions[r]?.island ?? -1;
        props.onView({
          path,
          folder: enter ? (ground.islands[owner]?.path ?? view.folder) : view.folder,
        });
      });
    },
    [source, view.to, view.folder, ground, props],
  );

  const enterIsland = useCallback(
    (id: number) => {
      const path = id >= 10_000 ? ground.regions[id - 10_000]?.path : ground.islands[id]?.path;
      const root = id < 10_000 ? ground.islands[id] : undefined;
      if (path === "" && root) {
        const points: number[] = [];
        for (let r = root.from; r < root.to; r++)
          points.push(ground.x[r] as number, ground.z[r] as number);
        api?.visit(points);
      } else if (path !== undefined) props.onView({ folder: path, path: null });
    },
    [ground, props, api],
  );

  const back = useCallback((): boolean => {
    if (only !== null) setOnly(null);
    else if (view.path) props.onView({ path: null });
    else if (place?.kind === "region") props.onView({ folder: place.parent });
    else if (place) props.onView({ folder: null });
    else return false;
    return true;
  }, [only, view.path, place, props]);

  const shownLook = useRef(read);
  useEffect(() => {
    if (!api || !paint) return;
    const themed = shownLook.current !== read;
    shownLook.current = read;
    const seconds = calm || themed ? 0 : replay ? STEP_MS / 1000 : 0.48;
    api.show({ height: paint.height, colour: paint.colour }, seconds, !replay);
  }, [api, paint, calm, replay, read]);

  const placePoints = useMemo(() => {
    if (!place) return null;
    const pts: number[] = [];
    for (let r = place.from; r < place.to; r++)
      pts.push(ground.x[r] as number, ground.z[r] as number);
    return pts;
  }, [place, ground]);
  const relation =
    facts && facts.rank === chosen ? [chosen, ...facts.coupled.map((c) => c.rank)].join(" ") : null;
  const travelled = useRef(false);
  useEffect(() => {
    if (!api) return;
    if (view.path) {
      if (relation)
        api.visit(
          relation.split(" ").flatMap((r) => [ground.x[+r] as number, ground.z[+r] as number]),
          RELATION_LEAST,
        );
    } else if (placePoints) api.visit(placePoints);
    else if (travelled.current) api.home();
    travelled.current = true;
  }, [api, view.path, relation, placePoints, ground]);

  useEffect(() => {
    if (!replay || !paint) return;
    const id = setTimeout(() => {
      const end = { from: view.from, to: view.to };
      const grows = view.from < ground.origin;
      const step = Math.max(MONTH, (end.to - ground.origin) / 120);
      const next = grows
        ? { from: replay.from, to: replay.to + step }
        : { from: replay.from + step, to: replay.to + step };
      if (next.to >= end.to) {
        setReplay(null);
        setFrozen(null);
      } else setReplay(next);
    }, STEP_MS);
    return () => clearTimeout(id);
  }, [replay, paint, view.from, view.to, ground.origin]);

  const play = () => {
    if (replay) {
      props.onWindow(Math.max(ground.origin - 1, replay.from), replay.to);
      setReplay(null);
      setFrozen(null);
      return;
    }
    const length = view.to - view.from;
    const grows = view.from < ground.origin;
    setFrozen(bands);
    setReplay(
      grows
        ? { from: view.from, to: ground.origin + 4 * WEEK_SECONDS }
        : { from: ground.origin - 1, to: ground.origin - 1 + length },
    );
  };

  const pointAt = useCallback(
    (rank: number, keys: boolean) => {
      api?.point(rank);
      if (rank < 0) {
        setPointed(null);
        return;
      }
      nameOf(rank);
      setPointed({ rank, x: 0, y: 0, keys });
    },
    [api, nameOf],
  );

  const stepFrom = (rank: number, key: string): number => {
    const dir: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const [dx, dz] = dir[key] ?? [0, 0];
    const x0 = ground.x[rank] as number;
    const z0 = ground.z[rank] as number;
    const lo = place?.from ?? 0;
    const hi = place?.to ?? ground.count;
    let best = rank;
    let bestScore = Infinity;
    for (let r = lo; r < hi; r++) {
      if (r === rank || !paint || paint.row[r] === NO_ROW) continue;
      const ex = (ground.x[r] as number) - x0;
      const ez = (ground.z[r] as number) - z0;
      const along = ex * dx + ez * dz;
      if (along <= 0.5) continue;
      const across = Math.abs(ex * dz - ez * dx);
      if (across > along * 1.2) continue;
      const score = along + across * 2;
      if (score < bestScore) {
        bestScore = score;
        best = r;
      }
    }
    return best;
  };

  const startRank = (): number => {
    if (pointed && pointed.rank >= 0) return pointed.rank;
    if (chosen >= 0) return chosen;
    const lo = place?.from ?? 0;
    const hi = place?.to ?? ground.count;
    let best = -1;
    for (let r = lo; r < hi; r++)
      if (
        paint &&
        paint.row[r] !== NO_ROW &&
        (best < 0 || (paint.height[r] as number) > (paint.height[best] as number))
      )
        best = r;
    return best;
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== stageEl.current) return;
    const k = e.key;
    const done = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (k.startsWith("Arrow")) {
      done();
      const from = startRank();
      if (from < 0) return;
      pointAt(pointed ? stepFrom(from, k) : from, true);
    } else if (k === "Enter") {
      done();
      if (pointed && pointed.rank !== chosen) choose(pointed.rank);
      else if (view.path && facts?.alive) props.onOpenFile(view.path);
    } else if (k === "+" || k === "=") {
      done();
      api?.zoom(1 / 1.3);
    } else if (k === "-") {
      done();
      api?.zoom(1.3);
    } else if (k === "0") {
      done();
      api?.home();
    } else if (k === "q" || k === "e") {
      done();
      api?.turn(k === "q" ? 0.25 : -0.25);
    } else if (k === "Escape") {
      if (pointed?.keys) {
        done();
        pointAt(-1, false);
      } else if (back()) done();
    }
  };

  useEffect(() => {
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const el = document.activeElement as HTMLElement | null;
      if (el?.closest("input, textarea, select, [role=dialog]")) return;
      if (el && el !== document.body && !stageEl.current?.closest("[data-terrain]")?.contains(el))
        return;
      if (back()) e.preventDefault();
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [back]);

  const found = (f: Found) => {
    if (f.kind === "folder") props.onView({ folder: f.path, path: null });
    else choose(f.rank);
  };

  const still = useMemo(
    () =>
      size.width > 0 && size.height > 0
        ? fitLand(living, {
            width: size.width,
            height: size.height,
            top: insets.top,
            bottom: insets.bottom,
          })
        : null,
    [living, size.width, size.height, insets.top, insets.bottom],
  );

  const tone = (column: number) => {
    const rank = rankOfColumn[column] ?? -1;
    const row = rank < 0 || !paint ? NO_ROW : (paint.row[rank] as number);
    if (row === NO_ROW) return "data-shoal";
    const t = paint!.tones[row]!;
    return t.style === STYLE.hollow ? { fill: t.colour, hollow: true } : t.colour;
  };

  const drawing = (interactive: boolean) =>
    size.width > 0 && size.height > 0 ? (
      <FilesLand
        files={NO_FILES}
        land={living}
        width={size.width}
        height={size.height}
        top={insets.top}
        bottom={insets.bottom}
        label={`${props.name} as land: ${ground.islands.length} folders, ${grouped(ground.files)} files`}
        tone={tone}
        flat={(column) => {
          const rank = rankOfColumn[column] ?? -1;
          return rank < 0 || !paint || paint.row[rank] === NO_ROW;
        }}
        describe={(column) => {
          const rank = rankOfColumn[column] ?? -1;
          const region = ground.regions[ground.region[rank] ?? -1];
          const commits = rank >= 0 && scene ? (scene.commits[rank] as number) : 0;
          return {
            title: names.current.get(rank) ?? region?.path ?? "",
            detail: `${grouped(commits)} ${commits === 1 ? "commit" : "commits"} ${span}`,
          };
        }}
        names={
          interactive || !first
            ? (i) => {
                const x = ground.islands[i];
                return x && standingIn(x.from, x.to) > 0
                  ? {
                      name: x.name || props.name,
                      detail: islandDetail(x.from, x.to) ?? undefined,
                    }
                  : null;
              }
            : undefined
        }
        onActive={(files) => {
          if (!files) return;
          const column = ground.land.columns.findIndex((c) => c.files[0] === files[0]);
          const rank = rankOfColumn[column] ?? -1;
          if (rank >= 0) nameOf(rank);
        }}
        onSelect={(files) => {
          const column = ground.land.columns.findIndex((c) => c.files[0] === files[0]);
          choose(rankOfColumn[column] ?? -1);
        }}
        still={!interactive}
      />
    ) : null;

  const three = gl && !lost && still !== null;
  const panel =
    facts && view.path ? (
      <FilePanel
        facts={facts}
        people={ground.people}
        you={you}
        span={span}
        sentence={sentenceOf(facts, scene)}
        asked={props.asked}
        readerId={props.readerId}
        onClose={() => props.onView({ path: null })}
        onOpen={props.onOpenFile}
        onHistory={props.onHistory}
        onFile={(rank) => choose(rank, false)}
      />
    ) : place && stretch ? (
      <PlacePanel
        path={place.path}
        parent={place.parent}
        stretch={stretch.stretch}
        parentLines={stretch.parentLines}
        parentName={place.parent ? splitPath(place.parent)[1] || place.parent : props.name}
        busiestPath={stretch.busiest}
        gone={goneOf(stretch.stretch, view.by)}
        left={stretch.left}
        now={ground.newest}
        people={ground.people}
        you={you}
        span={span}
        asked={props.asked}
        readerId={props.readerId}
        onClose={() => props.onView({ folder: place.parent })}
        onOpenFolder={props.onOpenFolder}
        onHistory={props.onHistory}
        onFile={(rank) => choose(rank, false)}
      />
    ) : null;

  const tip =
    pointed && pointed.rank >= 0 && !phone ? (
      <PointedTip
        name={names.current.get(pointed.rank) ?? null}
        commits={scene ? (scene.commits[pointed.rank] as number) : 0}
        lines={scene ? Math.round(scene.lines[pointed.rank] as number) : 0}
        x={pointed.x}
        y={pointed.y}
        keys={pointed.keys}
        span={span}
      />
    ) : null;

  const stage = (
    <div
      ref={stageEl}
      tabIndex={0}
      role="application"
      aria-roledescription="land"
      aria-label={`${props.name} as land. Arrow keys go from file to file, Enter chooses it and opens it, plus and minus come closer and go back, Escape goes back.`}
      aria-busy={(gl && !lost && !first) || !paint ? true : undefined}
      onKeyDown={onKey}
      className="absolute inset-0 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
    >
      {three ? (
        <>
          <div
            aria-hidden={first}
            className={cx(
              "pointer-events-none absolute inset-0 z-10 transition-opacity",
              first ? "opacity-0" : "opacity-100",
            )}
            style={{ transitionDuration: calm ? "120ms" : "var(--move-calm, 240ms)" }}
            onTransitionEnd={() => first && setStillGone(true)}
          >
            {!stillGone && drawing(false)}
          </div>
          <Suspense fallback={null}>
            <Stage
              key={attempt}
              place={where}
              look={look}
              marks={first ? marks : NO_MARKS}
              chosen={chosenThread}
              threads={threads}
              insets={insets}
              still={still}
              calm={calm}
              nameOf={nameOf}
              onPoint={(rank, x, y) => {
                if (rank < 0) setPointed(null);
                else {
                  nameOf(rank);
                  setPointed({ rank, x, y, keys: false });
                }
              }}
              onPick={(rank) =>
                phone && !place && rank >= 0
                  ? enterIslandOf(rank)
                  : rank >= 0 && rank === chosen
                    ? api?.stand(rank)
                    : choose(rank)
              }
              onMark={enterIsland}
              onReady={(a) => {
                setApi(a);
                props.onStage?.(a);
              }}
              onFirst={() => setFirst(true)}
              onLost={() => {
                setLost(true);
                setFirst(false);
                setStillGone(false);
                setApi(null);
                if (attempt < 2)
                  setTimeout(() => {
                    setAttempt((a) => a + 1);
                    setLost(false);
                  }, 1500);
              }}
            />
          </Suspense>
        </>
      ) : (
        drawing(true)
      )}
    </div>
  );

  function enterIslandOf(rank: number) {
    const r = ground.region[rank] ?? -1;
    const owner = ground.regions[r]?.island ?? -1;
    if (owner >= 0) enterIsland(owner);
  }

  const zoom = three && api && (
    <div className="absolute right-4 bottom-4 flex flex-col rounded-md border border-line-strong bg-surface-raised max-sm:hidden">
      <IconButton icon={Plus} label="Come closer" size="xs" onClick={() => api.zoom(1 / 1.3)} />
      <IconButton icon={Minus} label="Go back" size="xs" onClick={() => api.zoom(1.3)} />
      <IconButton
        icon={Maximize02}
        label="All of the land"
        size="xs"
        onClick={() => props.onView({ folder: null, path: null })}
      />
    </div>
  );

  const finding = replay
    ? `The land in ${shortMonth(replay.to)}`
    : findingOf(view.by, paint?.key ?? null, busiest, span);
  const said =
    pointed && pointed.keys
      ? pointedWords(names.current.get(pointed.rank) ?? null, scene, pointed.rank, span)
      : "";

  const bar = (
    <PageBarParts
      tabs={
        <div className="flex items-center gap-5">
          <span className="type-small-13 whitespace-nowrap text-tertiary">Colour by</span>
          {COLOURINGS.map((c) => (
            <ViewTab
              key={c}
              label={COLOUR_WORDS[c]}
              current={view.by === c}
              onClick={() => {
                setOnly(null);
                props.onView({ by: c });
              }}
            />
          ))}
        </div>
      }
      actions={
        <Button icon={replay ? PauseCircle : Play} onClick={play} aria-pressed={!!replay}>
          {replay ? "Pause" : "Replay"}
        </Button>
      }
    />
  );

  const weeks = useMemo(() => Array.from(ground.weeks), [ground]);
  const startDay = new Date(ground.origin * 1000).toISOString().slice(0, 10);
  const weekOf = (t: number) =>
    Math.max(0, Math.min(weeks.length, Math.round((t - ground.origin) / WEEK_SECONDS)));
  const strip = (
    <HistoryStrip
      weeks={weeks}
      start={startDay}
      from={shown.from < ground.origin ? 0 : weekOf(shown.from)}
      to={Math.max(1, weekOf(shown.to))}
      onWindow={(f, t) =>
        props.onWindow(
          f === 0 ? ground.origin - 1 : ground.origin + f * WEEK_SECONDS,
          Math.min(ground.newest, ground.origin + t * WEEK_SECONDS),
        )
      }
      inset={phone ? [0, 0] : [100, 0]}
      height={46}
      still={calm}
    />
  );

  if (phone)
    return (
      <div
        data-terrain
        ref={attach}
        className="flex flex-col"
        style={{ height: height ?? "calc(100dvh - 8.25rem)", minHeight: 520 }}
      >
        <div ref={box} className="relative min-h-0 flex-1 overflow-hidden">
          {stage}
          <div ref={head} className={cx(BAND, "flex flex-col gap-1 px-4 pt-4")}>
            {place ? (
              <div className="pointer-events-auto flex h-11 items-center justify-between">
                <button
                  type="button"
                  onClick={() => props.onView({ folder: null, path: null })}
                  className="flex h-11 cursor-pointer items-center gap-1 type-body-16-medium text-primary outline-none focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <ChevronLeft size={20} aria-hidden />
                  All of {props.name}
                </button>
                <span className="type-body-14 text-secondary">
                  {place.name}, {stretch ? grouped(stretch.stretch.files) : "…"} files
                </span>
              </div>
            ) : (
              <>
                <h2 className="type-heading-20 text-primary">{finding}</h2>
                <p className="type-body-14 text-secondary">{legendOf(view.by, ground.per, true)}</p>
              </>
            )}
          </div>
        </div>
        {facts && view.path ? (
          <div className="flex items-center gap-3 border-t border-line-default px-4 py-3">
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="truncate type-body-16-medium text-primary">
                {splitPath(view.path)[1]}
              </span>
              <span className="type-body-14 text-secondary">
                {grouped(facts.commits)} {facts.commits === 1 ? "commit" : "commits"}
                {you >= 0 && facts.mine > 0 ? `, ${grouped(facts.mine)} of them yours` : ""}
              </span>
            </div>
            <Button variant="primary" size="lg" onClick={() => setSheet(true)}>
              Open
            </Button>
          </div>
        ) : place && stretch ? (
          <button
            type="button"
            onClick={() => setSheet(true)}
            className="flex min-h-13 cursor-pointer items-center gap-3 border-t border-line-default px-4 py-2 text-left outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate type-body-16-medium text-primary">{place.name}</span>
              <span className="type-body-14 text-secondary">
                {grouped(stretch.stretch.files)} files, {grouped(stretch.stretch.commits)} commits{" "}
                {span}
              </span>
            </span>
            <ChevronRight size={20} className="text-tertiary" aria-hidden />
          </button>
        ) : null}
        {place && paint && (
          <nav
            aria-label="Other folders"
            className="flex shrink-0 gap-2 overflow-x-auto border-t border-line-default px-2 py-2"
          >
            {ground.islands.map((x, i) =>
              i === island ? null : (
                <button
                  key={x.path}
                  type="button"
                  onClick={() => enterIsland(i)}
                  className="flex min-h-11 w-20 shrink-0 cursor-pointer flex-col items-center gap-1 rounded-md outline-none focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <Islet ground={ground} island={i} row={paint.row} tones={paint.tones} />
                  <span className="max-w-full truncate type-body-14 text-primary">
                    {x.name || props.name}
                  </span>
                </button>
              ),
            )}
          </nav>
        )}
        <Drawer open={sheet && !!panel} onOpenChange={setSheet}>
          <DrawerBackdrop className={VEIL} />
          <DrawerContent className={SHEET}>
            <DrawerTitle className="sr-only">
              {view.path ? splitPath(view.path)[1] : (place?.name ?? "")}
            </DrawerTitle>
            <PhoneSheetHead
              title={view.path ? splitPath(view.path)[1] : (place?.name ?? "")}
              onClose={() => setSheet(false)}
            />
            <div className="min-h-0 overflow-y-auto pb-4">{panel}</div>
          </DrawerContent>
        </Drawer>
        <p aria-live="polite" className="sr-only">
          {said}
        </p>
      </div>
    );

  return (
    <div
      data-terrain
      ref={attach}
      className="flex min-h-[560px] w-full"
      style={{ height: height ?? "calc(100dvh - 4.375rem)" }}
    >
      {bar}
      <section aria-label="The land" className="relative flex min-w-0 flex-1 flex-col">
        <div ref={box} className="relative min-h-0 flex-1 overflow-hidden">
          {stage}
          <div ref={head} className={cx(BAND, "flex items-start gap-6 px-6 pt-[22px]")}>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <h2 className="type-heading-20 text-balance text-primary">{finding}</h2>
              <p className="type-body-14 text-secondary">{legendOf(view.by, ground.per, false)}</p>
            </div>
            <div className="pointer-events-auto">
              <Find source={source} onFound={found} />
            </div>
          </div>
          {zoom}
          {tip}
        </div>
        <TerrainKey keyOf={paint?.key ?? null} only={only} onOnly={setOnly} />
        <div className="h-[102px] shrink-0 border-t border-line-default px-6 pt-[19px]">
          {strip}
        </div>
      </section>
      {panel && (
        <aside
          aria-label="Chosen"
          className="w-[340px] shrink-0 overflow-y-auto border-l border-line-default"
        >
          {panel}
        </aside>
      )}
      <p aria-live="polite" className="sr-only">
        {said}
      </p>
    </div>
  );
}

function sentenceOf(facts: FileFacts, scene: Scene | null): string {
  if (!scene) return "";
  let more = 0;
  let standing = 0;
  for (let r = 0; r < scene.commits.length; r++) {
    if (scene.state[r] !== 1) continue;
    standing++;
    if ((scene.commits[r] as number) > facts.commits) more++;
  }
  return changedWords(facts.commits, more, standing, "in this Window");
}

function goneOf(stretch: Stretch, by: Colouring): { person: number; files: number } | null {
  if (by !== "owner") return null;
  const gone = stretch.holders.find((h) => h.presence === 3);
  return gone && gone.files * 2 >= stretch.files
    ? { person: gone.person, files: gone.files }
    : null;
}

function pointedWords(
  name: string | null,
  scene: Scene | null,
  rank: number,
  span: string,
): string {
  if (!scene) return "";
  const commits = scene.commits[rank] as number;
  return `${name ?? "A file"}: ${grouped(commits)} ${commits === 1 ? "commit" : "commits"} ${span}, ${grouped(Math.round(scene.lines[rank] as number))} lines.`;
}

function PointedTip({
  name,
  commits,
  lines,
  x,
  y,
  keys,
  span,
}: {
  name: string | null;
  commits: number;
  lines: number;
  x: number;
  y: number;
  keys: boolean;
  span: string;
}) {
  if (!name) return null;
  return (
    <div
      aria-hidden
      className={cx(
        "pointer-events-none absolute z-20 flex flex-col rounded-sm border border-line-strong bg-surface-raised px-2 py-1 shadow-pop",
        keys && "top-[96px] left-6",
      )}
      style={keys ? undefined : { left: x + 14, top: Math.max(8, y - 44) }}
    >
      <span className="type-label-12-medium text-primary">{name}</span>
      <span className="type-label-12 text-secondary">
        {grouped(commits)} {commits === 1 ? "commit" : "commits"} {span}, {grouped(lines)} lines
      </span>
    </div>
  );
}
