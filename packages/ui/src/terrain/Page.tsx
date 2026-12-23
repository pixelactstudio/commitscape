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
  type ReactNode,
} from "react";
import {
  ChevronRight,
  InfoCircle,
  Maximize02,
  Minus,
  PauseCircle,
  Play,
  Plus,
} from "@untitledui/icons";
import { Drawer, DrawerBackdrop, DrawerContent, DrawerTitle } from "@ui-sdk/react/drawer";
import { DAY_SECONDS, WEEK_SECONDS } from "@commitscape/data/universe";
import { FilesLand } from "../drawings/FilesLand";
import { HistoryStrip } from "../drawings/HistoryStrip";
import type { LandFile } from "../drawings/land";
import { Button } from "../ds/Button";
import { cx } from "../ds/cx";
import { SHEET, VEIL } from "../ds/frame/PhoneNav";
import { IconButton } from "../ds/IconButton";
import { PhoneSheetHead } from "../ds/PhoneSheetHead";
import { Spinner } from "../ds/Spinner";
import { ViewTab } from "../ds/ViewTab";
import { useWaitSign, WaitMark } from "../ds/waiting";
import { grouped } from "../format";
import { PageBarParts } from "../pageBar";
import type { ColumnFacts, FileFacts, Found, Ground, Laid, Left, Scene, Stretch } from "./engine";
import { Find } from "./Find";
import { flatLand } from "./flat";
import { useMedia, useOnce, useSize, useThemeStamp, useWebgl } from "./hooks";
import { Reading, TerrainKey } from "./Key";
import { lookOf, reader } from "./look";
import type { Mark } from "./lettering";
import { painted } from "./paint";
import { changedWords, FilePanel, PlacePanel } from "./Panel";
import { COLOURINGS, STYLE, type Colouring } from "./rows";
import type { TerrainSource } from "./source";
import type { StageApi, Under } from "./Stage";
import { Tip, pointedLines, type Pointed } from "./Tip";
import { findingOf, holdsWords, shortMonth, spanWords, splitPath } from "./words";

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
  /** Where the answers come from, or null while the history is read. */
  source: TerrainSource | null;
  /** Only the shape of the page, before anything is known: no canvas is made for it. */
  idle?: boolean;
  /** What it waits for, when it is more than the history. */
  waiting?: string;
  name: string;
  view: TerrainView;
  you: number;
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

const DESK = { top: 98, right: 20, bottom: 18, left: 20 };
const PHONE = { top: 122, right: 8, bottom: 14, left: 8 };
const PANEL = 340;
const COLUMNS = 2600;
const PHONE_COLUMNS = 900;
const FILES_NAMED = 36;
const NO_FILES: LandFile[] = [];
const NO_MARKS: Mark[] = [];
const STEP_MS = 260;
const STEP_SHOWN = 0.42;
const DESK_BELOW = 9;
const PHONE_BELOW = 76;
const MONTH = 30.44 * 86_400;
const SEA =
  "light-dark(color-mix(in srgb, var(--data-new-1) 82%, var(--data-new-2)), color-mix(in srgb, var(--surface-sheet) 38%, var(--data-new-1)))";
const BAND =
  "pointer-events-none absolute inset-x-0 top-0 z-10 bg-linear-to-b from-surface-sheet from-60% to-transparent pb-8";

const WATER: Under = { rank: -1, island: -1 };

type Shown = { source: TerrainSource; key: string; laid: Laid; scene: Scene };

/** The Terrain page: a folder as an archipelago to walk into, its key, the whole history to choose the Window from, and the panel of the folder or file chosen. */
export function TerrainPage(props: TerrainPageProps) {
  const { source, view, you, name, onView } = props;
  const ground = source?.ground ?? null;
  const narrow = useMedia("(max-width: 639px)");
  const calm = useMedia("(prefers-reduced-motion: reduce)");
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
  }, [phone]);
  const height =
    top > 0 ? `calc(100dvh - ${top + (phone ? PHONE_BELOW : DESK_BELOW)}px)` : undefined;

  const gl = useWebgl();
  const stamp = useThemeStamp();
  const read = useMemo(() => {
    void stamp;
    return reader();
  }, [stamp]);
  const look = useMemo(() => (gl ? lookOf(read) : null), [gl, read]);
  const [attempt, setAttempt] = useState(0);
  const [lost, setLost] = useState(false);
  const flat = gl === false || lost;
  const [api, setApi] = useState<StageApi | null>(null);

  const [box, size] = useSize<HTMLDivElement>();
  const stageEl = useRef<HTMLDivElement>(null);
  const [only, setOnly] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [pointed, setPointed] = useState<Pointed | null>(null);
  const [replay, setReplay] = useState<{ from: number; to: number } | null>(null);
  const [frozen, setFrozen] = useState<number[] | null>(null);
  const [aside, setAside] = useState(true);
  const [sheet, setSheet] = useState(false);
  const [knows, learn] = useOnce("terrain-went-in");

  const window_ = replay ?? { from: view.from, to: view.to };
  const at = ground
    ? view.to >= ground.newest - DAY_SECONDS
      ? ground.newest
      : view.to
    : view.to;
  const folder = view.folder ?? (view.path ? splitPath(view.path)[0].slice(0, -1) : "");
  const wants = `${folder}|${at}|${phone ? "phone" : "desk"}`;
  const panelled = !phone && aside && (!!view.path || !!folder);
  const insets = useMemo(
    () => (phone ? PHONE : panelled ? { ...DESK, right: PANEL + DESK.right } : DESK),
    [phone, panelled],
  );

  const [shown, setShown] = useState<Shown | null>(null);
  const latest = useRef<Shown | null>(null);
  const room = useRef({ width: 0, height: 0 });
  room.current = {
    width: Math.max(200, size.width - insets.left - insets.right),
    height: Math.max(160, size.height - insets.top - insets.bottom),
  };
  const measured = size.width > 0;
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!source || !measured) return;
    let live = true;
    const was = latest.current?.source === source ? latest.current : null;
    setAsking(true);
    void (async () => {
      const laid =
        was?.key === wants
          ? was.laid
          : await source.ask("lay", {
              folder,
              to: at,
              ...room.current,
              columns: phone ? PHONE_COLUMNS : COLUMNS,
              name,
              was: was?.laid.id ?? null,
            });
      if (!live) return;
      const scene = await source.ask("scene", {
        id: laid.id,
        view: { from: window_.from, to: window_.to },
        by: view.by,
        you,
        bands: frozen,
      });
      if (!live) return;
      const next = { source, key: wants, laid, scene };
      latest.current = next;
      setShown(next);
      setAsking(false);
    })();
    return () => {
      live = false;
    };
  }, [source, measured, wants, window_.from, window_.to, view.by, you, frozen]);

  const laid = shown?.laid ?? null;
  const scene = shown?.scene ?? null;
  const level = laid?.level ?? null;
  const span = spanWords(view.from, view.to, ground?.origin ?? 0);
  const lit = hover ?? only;
  const paint = useMemo(
    () => (laid && scene ? painted(laid, scene, lit, read) : null),
    [laid, scene, lit, read],
  );

  const onStage = useRef<{ laid: number; api: StageApi; read: unknown; source: unknown } | null>(
    null,
  );
  useEffect(() => {
    if (!api || !paint || !laid || !shown) return;
    const before = onStage.current?.api === api ? onStage.current : null;
    onStage.current = { laid: laid.id, api, read, source: shown.source };
    if (before?.laid !== laid.id || before.source !== shown.source) {
      const known = before && before.source === shown.source ? laid.moves : null;
      api.lay(laid.level, paint, known);
      setPointed(null);
      return;
    }
    const seconds = before.read !== read ? 0 : replay ? STEP_SHOWN : hover !== null ? 0.2 : 0.45;
    api.show(paint, seconds, !!replay);
  }, [api, paint, laid, shown, read, replay, hover]);

  const [chosen, setChosen] = useState(-1);
  useEffect(() => {
    if (!view.path || !shown) {
      setChosen(-1);
      return;
    }
    let live = true;
    void shown.source
      .ask("rank", { id: shown.laid.id, path: view.path })
      .then((r) => live && setChosen(r));
    return () => {
      live = false;
    };
  }, [shown?.source, laid, view.path]);

  const [facts, setFacts] = useState<FileFacts | null>(null);
  useEffect(() => {
    if (!source || !view.path) {
      setFacts(null);
      return;
    }
    let live = true;
    void source
      .ask("file", { path: view.path, view: { from: view.from, to: view.to }, you })
      .then((f) => live && setFacts(f));
    return () => {
      live = false;
    };
  }, [source, view.path, view.from, view.to, you]);

  const [stretch, setStretch] = useState<{
    path: string;
    stretch: Stretch;
    whole: number;
    gone: { person: number; files: number } | null;
    left: Left | null;
  } | null>(null);
  useEffect(() => {
    if (!source || !folder) {
      setStretch(null);
      return;
    }
    let live = true;
    const v = { from: view.from, to: view.to };
    void (async () => {
      const [mine, all] = await Promise.all([
        source.ask("stretch", { path: folder, view: v }),
        source.ask("stretch", { path: "", view: v }),
      ]);
      const gone = goneOf(mine, view.by);
      const left = gone
        ? await source.ask("left", { path: folder, person: gone.person, view: v, you })
        : null;
      if (live) setStretch({ path: folder, stretch: mine, whole: all.lines, gone, left });
    })();
    return () => {
      live = false;
    };
  }, [source, folder, view.from, view.to, view.by, you]);

  const [named, setNamed] = useState<{ id: number; files: { rank: number; name: string }[] }>();
  useEffect(() => {
    if (!shown || !level?.islands.some((q) => q.kind === "files" && q.per === 1)) return;
    let live = true;
    void shown.source
      .ask("named", { id: shown.laid.id, limit: FILES_NAMED })
      .then((files) => live && setNamed({ id: shown.laid.id, files }));
    return () => {
      live = false;
    };
  }, [shown?.source, laid]);

  const columns = useRef(new Map<string, ColumnFacts>());
  const [column, setColumn] = useState<ColumnFacts | null>(null);
  const pointedRank = pointed?.rank ?? -1;
  useEffect(() => {
    if (!shown || pointedRank < 0) {
      setColumn(null);
      return;
    }
    const key = `${shown.laid.id}:${pointedRank}`;
    const known = columns.current.get(key);
    if (known) {
      setColumn(known);
      return;
    }
    let live = true;
    void shown.source.ask("column", { id: shown.laid.id, rank: pointedRank }).then((c) => {
      columns.current.set(key, c);
      if (live) setColumn(c);
    });
    return () => {
      live = false;
    };
  }, [shown?.source, laid, pointedRank]);

  const marks = useMemo<Mark[]>(() => {
    if (!level || !scene) return NO_MARKS;
    const out: Mark[] = level.islands.map((q, island) => ({
      key: `${level.folder}|${q.kind}|${q.path}`,
      name: q.name,
      detail: grouped(scene.islands[island]?.files ?? 0),
      weight: (q.to - q.from) * (q.aside ? 0.1 : 1),
      quiet: q.aside || q.kind === "files",
      island,
      hull: q.hull,
    }));
    const files = named && named.id === laid?.id ? [...named.files] : [];
    if (chosen >= 0 && view.path && !files.some((f) => f.rank === chosen))
      files.push({ rank: chosen, name: splitPath(view.path)[1] });
    for (const f of files)
      if (f.name)
        out.push({
          key: `${level.folder}|file|${f.rank}`,
          name: f.name,
          detail: null,
          weight: (scene.lines[f.rank] as number) / 1e7,
          chosen: f.rank === chosen,
          rank: f.rank,
          x: level.x[f.rank] as number,
          z: level.z[f.rank] as number,
        });
    return out;
  }, [level, scene?.islands, named, chosen, view.path]);

  const choose = useCallback(
    (path: string) => onView({ path, folder: splitPath(path)[0].slice(0, -1) || null }),
    [onView],
  );

  const above = level && level.trail.length > 1 ? level.trail[level.trail.length - 2]! : null;
  const back = useCallback((): boolean => {
    if (only !== null) setOnly(null);
    else if (view.path) onView({ path: null, folder: folder || null });
    else if (above) onView({ folder: above.path || null });
    else return false;
    return true;
  }, [only, view.path, above, onView, folder]);

  const pick = useCallback(
    (u: Under) => {
      if (!level || !shown) return;
      const q = level.islands[u.island];
      if (!q) {
        if (only === null) back();
        else setOnly(null);
        return;
      }
      if (q.kind === "files" && q.per === 1 && u.rank >= 0) {
        setPointed(null);
        void shown.source
          .ask("column", { id: shown.laid.id, rank: u.rank })
          .then((c) => c.path && onView({ path: c.path, folder: folder || null }));
        return;
      }
      if (level.islands.length === 1 && q.kind === "files") return;
      learn();
      onView({ folder: q.path, path: null });
    },
    [level, shown, only, back, onView, folder, learn],
  );

  useEffect(() => {
    if (!replay || !scene || scene.to !== replay.to || !ground) return;
    const id = setTimeout(() => {
      const step = Math.max(MONTH / 2, (view.to - ground.origin) / 110);
      const to = replay.to + step;
      if (to >= view.to) {
        setReplay(null);
        setFrozen(null);
      } else setReplay({ from: view.from < ground.origin ? view.from : replay.from + step, to });
    }, STEP_MS);
    return () => clearTimeout(id);
  }, [replay, scene, view.from, view.to, ground]);

  const play = () => {
    if (!ground || !scene) return;
    if (replay) {
      props.onWindow(Math.max(ground.origin - 1, replay.from), replay.to);
      setReplay(null);
      setFrozen(null);
      return;
    }
    setFrozen(scene.by === "changes" ? scene.bands : null);
    setReplay(
      view.from < ground.origin
        ? { from: view.from, to: ground.origin + 2 * WEEK_SECONDS }
        : { from: ground.origin - 1, to: ground.origin - 1 + (view.to - view.from) },
    );
  };

  const point = useCallback(
    (u: Under, x: number, y: number, keys = false) => {
      setPointed((was) =>
        u.island < 0 ? null : was && was.rank === u.rank && was.island === u.island && !keys && Math.hypot(was.x - x, was.y - y) < 3 ? was : { ...u, x, y, keys },
      );
      if (keys) api?.point(u);
    },
    [api],
  );

  const targets = useMemo<(Under & { x: number; z: number })[]>(() => {
    if (!level || !scene) return [];
    const all = level.islands.map((q, island) => ({ q, island }));
    return [
      ...all.filter(({ q }) => q.kind === "folder"),
      ...all.filter(({ q }) => q.kind === "files"),
    ].flatMap(({ q, island }) =>
      q.kind === "files" && q.per === 1
        ? Array.from({ length: q.to - q.from }, (_, k) => q.from + k)
            .filter((r) => scene.there[r])
            .map((rank) => ({ rank, island, x: level.x[rank]!, z: level.z[rank]! }))
        : [{ rank: -1, island, x: q.middle[0], z: q.middle[1] }],
    );
  }, [level, scene]);

  const step = (key: string): Under | null => {
    const from = pointed && targets.find((t) => t.rank === pointed.rank && t.island === pointed.island);
    if (!from) return targets.find((t) => t.rank === chosen && chosen >= 0) ?? targets[0] ?? null;
    const [dx = 0, dz = 0] = (
      { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>
    )[key] ?? [0, 0];
    let best = from;
    let least = Infinity;
    for (const t of targets) {
      const ex = t.x - from.x;
      const ez = t.z - from.z;
      const along = ex * dx + ez * dz;
      if (along <= 0.5) continue;
      const score = along + Math.abs(ex * dz - ez * dx) * 2;
      if (score < least) [best, least] = [t, score];
    }
    return best;
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== stageEl.current || e.altKey || e.metaKey || e.ctrlKey) return;
    const k = e.key;
    const done = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (k.startsWith("Arrow")) {
      done();
      const t = step(k);
      if (t) point({ rank: t.rank, island: t.island }, 0, 0, true);
    } else if (k === "Enter" || k === " ") {
      done();
      if (pointed && pointed.rank >= 0 && pointed.rank === chosen && view.path && facts?.alive)
        props.onOpenFile(view.path);
      else if (pointed) pick(pointed);
    } else if (k === "Backspace") {
      if (back()) done();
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
        point(WATER, 0, 0, true);
      } else if (back()) done();
    }
  };

  useEffect(() => {
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const el = document.activeElement as HTMLElement | null;
      if (el?.closest("input, textarea, select, [role=dialog]")) return;
      if (el && el !== document.body && !rootEl.current?.contains(el)) return;
      if (back()) e.preventDefault();
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [back]);

  const found = (f: Found) =>
    f.kind === "folder" ? onView({ folder: f.path, path: null }) : choose(f.path);

  const drawn = useMemo(
    () => (flat && laid && scene ? flatLand(laid, scene) : null),
    [flat, laid, scene],
  );
  const drawing = drawn && paint && size.width > 0 && (
    <FilesLand
      files={NO_FILES}
      land={drawn}
      width={size.width}
      height={size.height}
      top={insets.top}
      bottom={insets.bottom}
      label={landWords(name, laid)}
      tone={(c) => {
        if (level?.islands[drawn.columns[c]!.island]?.aside) return "data-ground";
        const t = paint.tones[paint.row[drawn.columns[c]!.files[0]!] as number];
        if (!t) return "data-shoal";
        return t.style === STYLE.hollow ? { fill: t.colour, hollow: true } : t.colour;
      }}
      describe={(c) => {
        const col = drawn.columns[c]!;
        const said =
          laid &&
          scene &&
          pointedLines(laid, scene, { rank: col.files[0]!, island: col.island }, null, null, span);
        return { title: said ? said.title : "", detail: said ? `${said.lines.join(". ")}.` : "" };
      }}
      names={(i) => {
        const q = level?.islands[i];
        return q && (scene?.islands[i]?.files ?? 0) > 0
          ? { name: q.name, detail: grouped(q.files) }
          : null;
      }}
      onSelect={(files) => {
        const rank = files[0] ?? -1;
        if (rank >= 0 && level) pick({ rank, island: level.island[rank] as number });
      }}
      still={calm}
    />
  );

  const said =
    laid && scene && pointed
      ? pointedLines(
          laid,
          scene,
          pointed,
          column?.rank === pointed.rank ? column : null,
          pointed.rank >= 0 ? ownerWords(ground, scene, pointed.rank, you) : null,
          span,
        )
      : null;

  const open = (view.path && facts?.path === view.path) || (folder && stretch) ? true : false;
  const panel =
    view.path && facts && ground ? (
      <FilePanel
        facts={facts}
        people={ground.people}
        you={you}
        span={span}
        sentence={changedWords(facts.commits, facts.busier, facts.files, "in this Window")}
        onClose={() => (folder ? onView({ path: null, folder }) : onView({ path: null }))}
        onOpen={props.onOpenFile}
        onHistory={props.onHistory}
        onFile={choose}
      />
    ) : folder && stretch && ground ? (
      <PlacePanel
        path={stretch.path.replace(/\/?\.$/, "")}
        parent={above?.path || null}
        stretch={stretch.stretch}
        parentLines={stretch.whole}
        parentName={name}
        gone={stretch.gone}
        left={stretch.left}
        now={ground.newest}
        people={ground.people}
        you={you}
        span={span}
        onClose={() => setAside(false)}
        onOpenFolder={props.onOpenFolder}
        onHistory={props.onHistory}
        onFile={choose}
      />
    ) : null;

  const finding = replay
    ? `${shortMonth(replay.to)}: ${grouped(scene?.files ?? 0)} of the files of today`
    : laid && scene
      ? findingOf(laid, scene, you, span)
      : null;
  const slow = useWaitSign(!laid);

  const head = (
    <div className={cx(BAND, "flex items-start gap-6", phone ? "px-4 pt-3" : "px-6 pt-4")}>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex h-7 items-center gap-2 max-sm:h-11">
          {level ? (
            <nav aria-label="Where you are" className="min-w-0">
              <ol className="flex min-w-0 items-center">
                {level.trail.map((s, i) => {
                  const here = i === level.trail.length - 1 && !view.path;
                  return (
                    <li key={s.path} className="flex min-w-0 items-center">
                      {i > 0 && (
                        <ChevronRight size={16} className="shrink-0 text-tertiary" aria-hidden />
                      )}
                      <button
                        type="button"
                        aria-current={here ? "page" : undefined}
                        disabled={here}
                        onClick={() => onView({ folder: s.path || null, path: null })}
                        className={cx(
                          "pointer-events-auto max-w-56 min-w-8 truncate rounded-sm px-1 type-body-14 outline-none first:-ml-1 focus-visible:outline-2 focus-visible:outline-primary max-sm:h-11 max-sm:min-w-11",
                          here
                            ? "type-body-14-medium text-primary"
                            : "cursor-pointer text-secondary underline decoration-line-strong underline-offset-4 hov:text-primary hov:decoration-primary",
                        )}
                      >
                        {s.name}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </nav>
          ) : (
            <span className="type-body-14-medium text-primary">{name}</span>
          )}
          {laid && !phone && (
            <span className="shrink-0 type-body-14 whitespace-nowrap text-tertiary">
              {holdsWords(laid)}
            </span>
          )}
          {!knows && level?.trail.length === 1 && level.islands.length > 1 && !replay && (
            <span data-hint className="truncate type-body-14 text-primary">
              {phone ? "Touch an island to go into it" : "Click an island to go into it"}
            </span>
          )}
          <WaitMark waiting={asking && !replay && !!laid} label="Working out the land" />
        </div>
        <h2 className="min-h-6.5 truncate type-heading-20 text-primary max-sm:line-clamp-2 max-sm:whitespace-normal" title={finding ?? undefined}>
          {finding ?? <span className="block h-5 w-80 max-w-full rounded-sm bg-surface-sunken" />}
        </h2>
      </div>
      {!phone && (
        <div className="pointer-events-auto flex shrink-0 items-center gap-2 pt-1">
          {!aside && open && (
            <Button icon={InfoCircle} onClick={() => setAside(true)}>
              About {splitPath(view.path ?? folder)[1] || name}
            </Button>
          )}
          {source && <Find source={source} onFound={found} />}
        </div>
      )}
    </div>
  );

  const stage = (
    <div
      ref={stageEl}
      tabIndex={0}
      role="application"
      aria-roledescription="land"
      aria-label={`${landWords(name, laid)}. Arrow keys go from island to island and from file to file, Enter goes into a folder or opens a file, plus and minus come closer and go back, Escape goes one folder up.`}
      aria-busy={!laid || (!flat && !api) ? true : undefined}
      onKeyDown={onKey}
      className="absolute inset-0 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
      style={{ background: SEA }}
    >
      {look && !lost && !props.idle ? (
        <Suspense fallback={null}>
          <Stage
            key={attempt}
            look={look}
            marks={marks}
            chosen={chosen}
            insets={insets}
            calm={calm}
            onPoint={(u, x, y) => point(u, x, y)}
            onPick={pick}
            onReady={(a) => {
              setApi(a);
              props.onStage?.(a);
            }}
            onLost={() => {
              setLost(true);
              setApi(null);
              if (attempt < 2)
                setTimeout(() => {
                  setAttempt((n) => n + 1);
                  setLost(false);
                }, 1500);
            }}
          />
        </Suspense>
      ) : (
        drawing
      )}
    </div>
  );

  const waits = !laid && (
    <div
      role="status"
      className={cx(
        "pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 transition-opacity duration-200",
        slow || props.waiting ? "opacity-100" : "opacity-0",
      )}
    >
      <span className="text-secondary">
        <Spinner size={24} />
      </span>
      <p className="max-w-[70%] text-center type-body-14 text-secondary">
        {props.waiting ?? `Reading every file ${name} ever had`}
      </p>
    </div>
  );

  const map = (extra: ReactNode) => (
    <div ref={box} className="relative min-h-0 flex-1 overflow-hidden" style={{ background: SEA }}>
      {stage}
      {head}
      {waits}
      {flat && laid && (
        <p className="pointer-events-none absolute bottom-3 left-4 z-10 rounded-sm bg-surface-sheet px-2 py-1 type-small-13 text-secondary">
          This browser cannot draw in three dimensions, so the land lies flat.
        </p>
      )}
      {extra}
    </div>
  );

  const key = paint ? (
    <TerrainKey keyOf={paint.key} only={only} onOnly={setOnly} onHover={setHover} />
  ) : (
    <span aria-hidden className="h-3 w-80 max-w-full rounded-sm bg-surface-sunken" />
  );

  const lenses = COLOURINGS.map((c) => (
    <ViewTab
      key={c}
      label={COLOUR_WORDS[c]}
      current={view.by === c}
      onClick={() => {
        setOnly(null);
        setHover(null);
        onView({ by: c });
      }}
    />
  ));
  const player = {
    icon: replay ? PauseCircle : Play,
    onClick: play,
    disabled: !laid,
    "aria-pressed": !!replay,
  };
  const bar = (
    <PageBarParts
      tabs={
        <div className="flex items-center gap-5">
          <span className="type-small-13 whitespace-nowrap text-tertiary">Colour by</span>
          {lenses}
        </div>
      }
      actions={
        <Button {...player} className="min-w-24">
          {replay ? "Pause" : "Replay"}
        </Button>
      }
    />
  );
  const phoneBar = (
    <div className="flex h-13 shrink-0 items-center border-b border-line-default pr-1 pl-4 sm:hidden">
      <nav
        aria-label="Colour by"
        className="flex min-w-0 flex-1 gap-4 overflow-x-auto overflow-y-hidden [scrollbar-width:none]"
      >
        {lenses}
      </nav>
      <IconButton {...player} size="touch" label={replay ? "Pause" : "Replay"} />
    </div>
  );

  const live = (
    <p aria-live="polite" className="sr-only">
      {pointed?.keys && said ? `${said.title}. ${said.lines.join(". ")}.` : ""}
    </p>
  );

  if (phone)
    return (
      <div
        data-terrain
        ref={attach}
        className="flex h-[calc(100dvh-8.25rem)] min-h-[520px] flex-col"
        style={{ height }}
      >
        {phoneBar}
        {map(null)}
        <div className="flex h-14 shrink-0 items-center border-t border-line-subtle px-4">{key}</div>
        {panel && (
          <button
            type="button"
            onClick={() => setSheet(true)}
            className="flex min-h-14 cursor-pointer items-center gap-3 border-t border-line-default px-4 py-2 text-left outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate type-body-16-medium text-primary">
                {splitPath(view.path ?? folder)[1]}
              </span>
              <span className="truncate type-body-14 text-secondary">
                {view.path && facts
                  ? `${grouped(facts.lines)} lines, ${grouped(facts.commits)} commits ${span}`
                  : stretch
                    ? `${grouped(stretch.stretch.files)} files, ${grouped(stretch.stretch.commits)} commits ${span}`
                    : ""}
              </span>
            </span>
            <ChevronRight size={20} className="text-tertiary" aria-hidden />
          </button>
        )}
        <Drawer open={sheet && !!panel} onOpenChange={setSheet} driver="pointer">
          <DrawerBackdrop className={VEIL} />
          <DrawerContent className={SHEET}>
            <DrawerTitle className="sr-only">{splitPath(view.path ?? folder)[1]}</DrawerTitle>
            <PhoneSheetHead
              title={
                <span className="type-body-16 text-secondary">
                  {splitPath(view.path ?? folder)[0] || `${name}/`}
                </span>
              }
              onClose={() => setSheet(false)}
            />
            <div className="min-h-0 overflow-y-auto pb-4">{panel}</div>
          </DrawerContent>
        </Drawer>
        {live}
      </div>
    );

  return (
    <div
      data-terrain
      ref={attach}
      className="flex h-[calc(100dvh-4.375rem)] min-h-[560px] w-full flex-col max-sm:h-[calc(100dvh-8.25rem)] max-sm:min-h-[520px]"
      style={{ height }}
    >
      {bar}
      {phoneBar}
      {map(
        <>
          {!flat && api && (
            <div
              className="absolute bottom-4 z-10 flex flex-col rounded-md border border-line-strong bg-surface-raised transition-[right] duration-300"
              style={{ right: panelled && open ? PANEL + 16 : 16 }}
            >
              <IconButton
                icon={Plus}
                label="Come closer"
                size="xs"
                onClick={() => api.zoom(1 / 1.3)}
              />
              <IconButton icon={Minus} label="Go back" size="xs" onClick={() => api.zoom(1.3)} />
              <IconButton
                icon={Maximize02}
                label="All of this land"
                size="xs"
                onClick={() => api.home()}
              />
            </div>
          )}
          {pointed && !pointed.keys && said && (
            <Tip
              at={pointed}
              said={said}
              width={size.width - (panelled && open ? PANEL : 0)}
              height={size.height}
            />
          )}
          {panelled && panel && (
            <aside
              aria-label="Chosen"
              className="absolute inset-y-0 right-0 z-20 overflow-y-auto border-l border-line-default bg-surface-sheet transition-[translate] duration-300 ease-arrive motion-safe:starting:translate-x-full"
              style={{ width: PANEL }}
            >
              {panel}
            </aside>
          )}
        </>,
      )}
      <section
        aria-label="How to read it"
        className="flex h-[74px] shrink-0 items-center gap-8 border-t border-line-default px-6 max-sm:h-14 max-sm:px-4"
      >
        {laid && (
          <Reading scale={laid.scale} several={laid.level.islands.some((q) => !q.aside && q.per > 1)} />
        )}
        {key}
      </section>
      <div className="h-[98px] shrink-0 border-t border-line-default px-6 pt-[17px] max-sm:hidden">
        {ground ? (
          <History ground={ground} window={window_} calm={calm} onWindow={props.onWindow} />
        ) : (
          <span aria-hidden className="ml-[100px] block h-[46px] rounded-sm bg-surface-sunken" />
        )}
      </div>
      {live}
    </div>
  );
}

function History({
  ground,
  window: w,
  calm,
  onWindow,
}: {
  ground: Ground;
  window: { from: number; to: number };
  calm: boolean;
  onWindow: (from: number, to: number) => void;
}) {
  const weeks = useMemo(() => Array.from(ground.weeks), [ground]);
  const weekOf = (t: number) =>
    Math.max(0, Math.min(weeks.length, Math.round((t - ground.origin) / WEEK_SECONDS)));
  return (
    <HistoryStrip
      weeks={weeks}
      start={new Date(ground.origin * 1000).toISOString().slice(0, 10)}
      from={w.from < ground.origin ? 0 : weekOf(w.from)}
      to={Math.max(1, weekOf(w.to))}
      onWindow={(f, t) =>
        onWindow(
          f === 0 ? ground.origin - 1 : ground.origin + f * WEEK_SECONDS,
          Math.min(ground.newest, ground.origin + t * WEEK_SECONDS),
        )
      }
      inset={[100, 0]}
      height={46}
      still={calm}
    />
  );
}

const landWords = (name: string, laid: Laid | null): string =>
  laid
    ? `${[name, laid.level.folder].filter(Boolean).join("/")} as land: ${holdsWords(laid)}`
    : `${name} as land`;

function ownerWords(ground: Ground | null, scene: Scene, rank: number, you: number): string | null {
  const p = scene.holder[rank] as number;
  if (!ground || p < 0) return null;
  const who = p === you ? "Mostly yours" : `Mostly by ${ground.people.names[p] ?? "somebody"}`;
  return scene.presence[rank] === 3 ? `${who}, who has gone` : who;
}

function goneOf(stretch: Stretch, by: Colouring): { person: number; files: number } | null {
  if (by !== "owner") return null;
  const gone = stretch.holders.find((h) => h.presence === 3);
  return gone && gone.files * 2 >= stretch.files
    ? { person: gone.person, files: gone.files }
    : null;
}
