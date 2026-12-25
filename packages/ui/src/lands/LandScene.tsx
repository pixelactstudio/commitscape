import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { FilesLand } from "../drawings/FilesLand";
import { useKeepInside } from "../drawings/hooks";
import type { LandFile } from "../drawings/land";
import { cx } from "../ds/cx";
import { Spinner } from "../ds/Spinner";
import { useMedia, useSize, useThemeStamp, useWebgl } from "../terrain/hooks";
import type { Shown, Under } from "../terrain/land";
import type { Mark } from "../terrain/lettering";
import { lookOf, reader, SEA } from "../terrain/look";
import { flatOf, shownOf, type ColumnLook } from "./paint";
import {
  planOf,
  stepTo,
  type Plan,
  type SceneColumn,
  type SceneIsland,
  type Towards,
} from "./plan";
import type { SmallLand } from "./studio";
import { coastPath, stageOf } from "./view";

export type SceneName = {
  name: string;
  detail?: string;
  /** A colour of the design for the detail, where it says something the reader must see. */
  tone?: string;
  quiet?: boolean;
};

export type SceneWords = {
  title: string;
  lines: readonly string[];
  /** What a press does, beginning with "Click". */
  does?: string;
};

export type SceneLand = {
  islands: readonly SceneIsland[];
  columns: readonly SceneColumn[];
  /** How far the tallest column may rise over the lowest, where the islands are too small for as much as on Terrain. */
  rise?: number;
};

export type LandSceneProps = {
  /** What this land is called among all lands, so that it rises from the water once and stands from then on. */
  id: string;
  label: string;
  height: number;
  /** The islands and their columns, the same object while nothing of them changed; null while they are read. */
  land: SceneLand | null;
  /** How a column looks; a new function lets the columns turn to what it says. */
  look: (column: number) => ColumnLook;
  name: (island: number) => SceneName | null;
  /** The columns say nothing by themselves: the pointer finds islands. */
  whole?: boolean;
  /** Columns that carry a name of their own; the same array while they are the same. */
  pins?: readonly { column: number; name: string }[];
  say: (column: number | null, island: number) => SceneWords;
  onPick?: (column: number | null, island: number) => void;
  /** The land told in words. */
  text: ReactNode;
  className?: string;
};

type Pointed = Under & { x: number; y: number; keys: boolean };

const NOTHING: Under = { rank: -1, island: -1 };
const NO_FILES: LandFile[] = [];
const PHONE = 390;
const ROOMS: readonly (readonly [below: number, room: number])[] = [
  [640, PHONE],
  [900, 760],
  [1800, 1300],
  [Infinity, 2200],
];
const USUAL = 1300;
const SAND =
  "light-dark(color-mix(in srgb, color-mix(in srgb, var(--data-amount-1), var(--data-shoal)) 80%, white), color-mix(in srgb, var(--data-ground) 55%, var(--data-shoal)))";
const TURNS = 0.7;
const HOLD_MS = 300;
const ARROWS: ReadonlySet<string> = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]);

const risen = new Set<string>();

const studio = () => import("./studio");

const never = () => () => undefined;

const savesData = (): boolean =>
  (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true ||
  window.matchMedia("(prefers-reduced-data: reduce)").matches;

/** The width a land is laid out for: one of a few, so that it is laid anew only on another kind of screen. */
const roomOf = (width: number) => (width > 0 ? ROOMS.find(([below]) => width < below)![1] : USUAL);

const sameShown = (a: Shown, b: Shown) =>
  a.height.every((v, i) => v === b.height[i]) && a.colour.every((v, i) => v === b.colour[i]);

/** The names of the islands. On a phone only a detail that has a colour stays, so that more names fit. */
function islandMarks(
  plan: Plan,
  name: (island: number) => SceneName | null,
  phone: boolean,
  whole: boolean,
): Mark[] {
  const columns = new Int32Array(plan.islands.length);
  for (const i of plan.place.island) columns[i]!++;
  return plan.islands.flatMap((s, island): Mark[] => {
    const n = name(s.at);
    return n
      ? [
          {
            key: s.id,
            name: n.name,
            detail: (phone && !n.tone ? null : n.detail) ?? null,
            tone: n.tone,
            quiet: n.quiet,
            weight: columns[island]! + (n.quiet && !whole ? 0 : 1e4),
            island,
            hull: s.hull,
          },
        ]
      : [];
  });
}

const pinMarks = (plan: Plan, pins: readonly { column: number; name: string }[]): Mark[] =>
  pins.map((p): Mark => {
    const rank = plan.column.indexOf(p.column);
    return {
      key: `pin ${p.column}`,
      name: p.name,
      detail: null,
      weight: 1e5,
      chosen: true,
      rank,
      x: plan.place.x[rank]!,
      z: plan.place.z[rank]!,
    };
  });

/** Whether an element is on the screen or close to it. */
function useNear(el: HTMLElement | null): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!el) return;
    const watch = new IntersectionObserver(([e]) => setNear(e?.isIntersecting ?? false), {
      rootMargin: "160px 0px",
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [el]);
  return near;
}

/** The bare islands of a land where they will stand, from the first picture the server sends until the land covers them. */
function Coasts({ plan, width, height }: { plan: Plan; width: number; height: number }) {
  const wide = width || USUAL;
  const path = useMemo(() => coastPath(plan, stageOf(wide, height)), [plan, wide, height]);
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${wide} ${height}`}
      className={cx("absolute inset-0 size-full", !width && "max-sm:hidden")}
    >
      <path d={path} style={{ fill: SAND }} suppressHydrationWarning />
    </svg>
  );
}

/** What is drawn in two dimensions: on paper, where data is spared, and where a browser has no third one. */
function StillLand({ plan, props, width }: { plan: Plan; props: LandSceneProps; width: number }) {
  const land = useMemo(() => flatOf(plan), [plan]);
  const { look, name, say, onPick, whole, pins } = props;
  const ranks = useMemo(
    () => pins?.map((p) => ({ file: plan.column.indexOf(p.column), label: p.name })),
    [pins, plan],
  );
  const rankOf = (c: number) => land.columns[c]!.files[0]!;
  const asked = (rank: number): [number | null, number] => [
    whole ? null : plan.column[rank]!,
    plan.islands[plan.place.island[rank]!]!.at,
  ];
  return (
    <FilesLand
      files={NO_FILES}
      land={land}
      width={width}
      height={props.height}
      top={28}
      bottom={28}
      fixed
      pins={ranks}
      label={props.label}
      tone={(c) => look(plan.column[rankOf(c)]!).tone}
      flat={(c) => look(plan.column[rankOf(c)]!).flat ?? false}
      names={(i) => {
        const n = name(plan.islands[i]!.at);
        return n && { name: n.name, detail: n.detail, detailTone: n.tone, quiet: n.quiet };
      }}
      describe={(c) => {
        const said = say(...asked(rankOf(c)));
        return { title: said.title, detail: said.lines.join(". ") };
      }}
      onSelect={onPick && ((ranks) => onPick(...asked(ranks[0]!)))}
      text={props.text}
    />
  );
}

/**
 * A small land on a page, drawn by the engine of Terrain: the same columns, light, water and coast. A drag turns it a
 * little, pointing says what is there, a press goes there, the wheel scrolls the page. It rises once, rests when nothing
 * moves, and all lands of a page share one renderer that exists while one of them is near the screen.
 */
export function LandScene(props: LandSceneProps) {
  const { id, height, land, look, name, say, onPick, pins, whole = false } = props;
  const gl = useWebgl();
  const saves = useSyncExternalStore(never, savesData, () => false);
  const paper = useMedia("print");
  const calm = useMedia("(prefers-reduced-motion: reduce)");
  const [lost, setLost] = useState(false);
  const flat = gl === false || lost || saves || paper;

  const [measure, size] = useSize<HTMLDivElement>();
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const attach = useCallback(
    (el: HTMLDivElement | null) => {
      measure(el);
      setBox(el);
    },
    [measure],
  );
  const near = useNear(box);
  const room = roomOf(size.width);
  const plan = useMemo(
    () => (land ? planOf(land.islands, land.columns, { width: room, height }, land.rise) : null),
    [land, room, height],
  );

  const stamp = useThemeStamp();
  const colours = useMemo(() => {
    if (!gl) return null;
    void stamp;
    const read = reader();
    return { read, look: lookOf(read) };
  }, [gl, stamp]);
  const shown = useMemo(
    () => (plan && colours ? shownOf(plan, look, colours.read) : null),
    [plan, look, colours],
  );
  const marks = useMemo(
    () =>
      plan
        ? [...islandMarks(plan, name, room === PHONE, whole), ...pinMarks(plan, pins ?? [])]
        : null,
    [plan, name, pins, room, whole],
  );

  const canvas = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<SmallLand | null>(null);
  const [ready, setReady] = useState(false);
  const [covered, setCovered] = useState(false);
  const [pointed, setPointed] = useState<Pointed | null>(null);
  const press = useRef<{
    x: number;
    y: number;
    id: number;
    moved: boolean;
    held: boolean;
    hold: ReturnType<typeof setTimeout> | null;
  } | null>(null);

  const pick = (u: Under) => {
    const island = plan?.islands[u.island];
    if (plan && island) onPick?.(whole || u.rank < 0 ? null : plan.column[u.rank]!, island.at);
  };
  const latest = useRef({ pick });
  useLayoutEffect(() => {
    latest.current = { pick };
  });

  const wanted = !flat && near && size.width > 0 && plan !== null && colours !== null;
  useEffect(() => {
    if (!wanted) return;
    let made: SmallLand | null = null;
    let left = false;
    const { current: page } = canvas;
    const { current: names } = over;
    if (!page || !names) return;
    studio()
      .then(({ SmallLand }) =>
        SmallLand.on({
          canvas: page,
          over: names,
          calm,
          hooks: {
            pick: (island) => latest.current.pick({ rank: -1, island }),
            drawn: () => setReady(true),
            lost: () => setLost(true),
          },
        }),
      )
      .then(
        (land) => {
          if (left) return land.dispose();
          made = land;
          setView(land);
        },
        () => {
          if (!left) setLost(true);
        },
      );
    return () => {
      left = true;
      made?.dispose();
      setView(null);
      setPointed(null);
    };
  }, [wanted, calm]);

  useEffect(() => {
    if (view && colours) view.look(colours.look);
  }, [view, colours]);
  useEffect(() => view?.size(size.width, height), [view, size.width, height]);
  useEffect(() => {
    if (view && marks) view.mark(marks);
  }, [view, marks]);
  const laid = useRef<{ view: SmallLand; plan: Plan; shown: Shown; colours: unknown } | null>(null);
  useEffect(() => {
    if (!view || !plan || !shown) return;
    const was = laid.current;
    laid.current = { view, plan, shown, colours };
    if (was?.view !== view || was.plan !== plan) {
      view.lay(plan, shown, !risen.has(id));
      risen.add(id);
    } else if (!sameShown(was.shown, shown)) view.show(shown, was.colours === colours ? TURNS : 0);
  }, [view, plan, shown, colours, id]);

  const point = (u: Under, x: number, y: number, keys = false) => {
    const at: Under = whole && u.rank >= 0 ? { rank: -1, island: u.island } : u;
    view?.point(at);
    setPointed(at.island < 0 ? null : { ...at, x, y, keys });
  };
  const spot = (e: PointerEvent<HTMLElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const onName = (e: PointerEvent<HTMLElement>): number | null => {
    const sign = (e.target as HTMLElement).closest<HTMLElement>("[data-island]");
    return sign ? Number(sign.dataset.island) : null;
  };
  const letGo = () => {
    const p = press.current;
    if (p?.hold) clearTimeout(p.hold);
    press.current = null;
    return p;
  };
  useEffect(() => () => void letGo(), []);
  const hands = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || onName(e) !== null) return;
      const [x, y] = spot(e);
      letGo();
      const p = { x, y, id: e.pointerId, moved: false, held: false, hold: null };
      press.current = p;
      if (e.pointerType === "touch")
        press.current.hold = setTimeout(() => {
          press.current = { ...p, held: true };
          if (view) point(view.under(x, y), x, y);
        }, HOLD_MS);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const [x, y] = spot(e);
      const p = press.current;
      if (!p) {
        if (e.pointerType === "touch" || !view) return;
        const sign = onName(e);
        point(sign === null ? view.under(x, y) : { rank: -1, island: sign }, x, y);
        return;
      }
      if (p.id !== e.pointerId) return;
      if (p.held) {
        if (view) point(view.under(x, y), x, y);
        return;
      }
      if (!p.moved) {
        if (Math.hypot(x - p.x, y - p.y) < 5) return;
        if (p.hold) clearTimeout(p.hold);
        p.moved = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        point(NOTHING, x, y);
      }
      view?.turn(x - p.x, y - p.y);
      p.x = x;
      p.y = y;
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      const p = letGo();
      if (!p || p.moved || !view) return;
      if (p.held) return point(NOTHING, 0, 0);
      const [x, y] = spot(e);
      const u = view.under(x, y);
      const again =
        pointed !== null && pointed.island === u.island && (whole || pointed.rank === u.rank);
      if (e.pointerType === "touch" && !again) point(u, x, y);
      else pick(u);
    },
    onPointerCancel: () => {
      if (letGo()?.held) point(NOTHING, 0, 0);
    },
    onPointerLeave: (e: PointerEvent<HTMLElement>) => {
      if (e.pointerType !== "touch" && !press.current && pointed && !pointed.keys)
        point(NOTHING, 0, 0);
    },
  };

  const spots = useMemo(() => {
    if (!plan) return [];
    const { x, z, island, count } = plan.place;
    return whole
      ? plan.islands.map((s, i) => ({ rank: -1, island: i, at: s.middle }))
      : Array.from({ length: count }, (_, r) => ({
          rank: r,
          island: island[r]!,
          at: [x[r]!, z[r]!] as [number, number],
        }));
  }, [plan, whole]);
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget || e.altKey || e.metaKey || e.ctrlKey) return;
    if (ARROWS.has(e.key) || e.key === "Home" || e.key === "End") {
      e.preventDefault();
      const from = pointed
        ? spots.findIndex((s) => s.rank === pointed.rank && s.island === pointed.island)
        : -1;
      const at =
        e.key === "End"
          ? spots.length - 1
          : from < 0 || e.key === "Home"
            ? 0
            : stepTo(
                spots.map((s) => s.at),
                from,
                e.key as Towards,
              );
      const next = spots[at];
      if (!next) return;
      const [x, y] = view?.where(...next.at, next.rank) ?? [size.width / 2, height / 2];
      point(next, x, y, true);
    } else if ((e.key === "Enter" || e.key === " ") && pointed) {
      e.preventDefault();
      pick(pointed);
    } else if (e.key === "Escape" && pointed) {
      e.stopPropagation();
      point(NOTHING, 0, 0);
    }
  };

  const said =
    pointed && plan && plan.islands[pointed.island]
      ? say(pointed.rank < 0 ? null : plan.column[pointed.rank]!, plan.islands[pointed.island]!.at)
      : null;
  const touch = useMedia("(pointer: coarse)");
  const does =
    onPick && said?.does ? said.does.replace(/^Click/, touch ? "Touch again" : "Click") : "";

  return (
    <div
      ref={attach}
      data-land={flat ? "still" : ready ? "stands" : "waits"}
      className={cx("relative isolate", props.className)}
      style={{ height, background: SEA }}
      {...(flat ? {} : hands)}
    >
      {!flat && !covered && plan && <Coasts plan={plan} width={size.width} height={height} />}
      {flat ? (
        plan && size.width > 0 && <StillLand plan={plan} props={props} width={size.width} />
      ) : (
        <div
          role="group"
          aria-roledescription="drawing"
          aria-label={props.label}
          aria-busy={(wanted && !ready) || undefined}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onBlur={() => pointed?.keys && point(NOTHING, 0, 0)}
          className={cx(
            "absolute inset-0 touch-pan-y outline-none select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
            pointed && onPick ? "cursor-pointer" : "cursor-grab active:cursor-grabbing",
          )}
        >
          <canvas
            ref={canvas}
            aria-hidden
            onTransitionEnd={() => setCovered(true)}
            className={cx(
              "absolute inset-0 block size-full transition-opacity duration-200",
              !ready && "opacity-0",
            )}
          />
          {pointed && said && <Tip at={pointed} said={said} does={does} width={size.width} />}
          <div className="sr-only">{props.text}</div>
          <p aria-live="polite" className="sr-only">
            {pointed?.keys && said ? [said.title, ...said.lines].join(". ") : ""}
          </p>
        </div>
      )}
      {!flat && (
        <div
          ref={over}
          aria-hidden
          className="pointer-events-none absolute inset-0 overflow-hidden"
        />
      )}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-9 bg-linear-to-b from-surface-sheet to-transparent"
      />
      {!flat && !ready && (
        <span className="wait-sign pointer-events-none absolute inset-0 m-auto size-6 text-secondary">
          <Spinner size={24} />
        </span>
      )}
    </div>
  );
}

/** The words beside the pointer or the spot the arrow keys are on, inside the window. */
function Tip({
  at,
  said,
  does,
  width,
}: {
  at: Pointed;
  said: SceneWords;
  does: string;
  width: number;
}) {
  const kept = useKeepInside();
  const left = at.x > width / 2;
  return (
    <div
      ref={kept}
      aria-hidden
      data-drawing-tip
      className="pointer-events-none absolute z-20 flex w-max max-w-72 flex-col rounded-md border border-line-strong bg-surface-raised px-3 py-2 shadow-pop"
      style={{
        left: at.x,
        top: at.y,
        transform: `translate(${left ? "calc(-100% - 14px)" : "14px"}, ${at.y < 130 ? "14px" : "calc(-100% - 10px)"})`,
      }}
    >
      <span className="type-body-14-medium [overflow-wrap:anywhere] text-primary">
        {said.title}
      </span>
      {said.lines.map((l) => (
        <span key={l} className="type-small-13 text-secondary">
          {l}
        </span>
      ))}
      {does && <span className="mt-1 type-small-13-medium text-primary">{does}</span>}
    </div>
  );
}
