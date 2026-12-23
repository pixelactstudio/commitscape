import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import {
  ChevronRight,
  FolderTree,
  Maximize,
  Minus,
  Plus,
  RotateCcw,
  RotateCw,
  Undo2,
} from "lucide-react";
import { OVERVIEW_TOP, type Overview, type Risk } from "@commitscape/data";
import { COLOUR, WEEK_SECONDS } from "@commitscape/data/universe";
import { useLazyData, useSource } from "../data";
import { grouped } from "../format";
import { Nothing } from "../motion/Nothing";
import { riskAsked } from "../route";
import { Button, Meter, Skel } from "../sheet";
import { useIsYou, useRepo } from "../story/context";
import { pickMoments } from "../story/moments";
import { monthWords } from "../story/time";
import { useAnswer } from "../universe/answer";
import { useAtlas, type AtlasClient } from "../universe/client";
import { Clock, SPEEDS, type Speed } from "../universe/clock";
import { trailOf } from "../universe/drill";
import { Feed } from "../universe/feed";
import { FileCard } from "../universe/FileCard";
import { FrameRequester } from "../universe/frames";
import { Islands, type Focus } from "../universe/Islands";
import { KeyCard, KeyCardSkeleton, MapKey } from "../universe/Key";
import { LENSES, type LensName } from "../universe/lenses";
import { withRows } from "../universe/look";
import {
  biggestDrop,
  countRows,
  keyOf,
  lifeByMonth,
  monthAt,
  monthsOf,
  rowOf,
  type KeyDef,
} from "../universe/model";
import { useLook, usePaint } from "../universe/palette";
import type { FileAnswer, FrameAnswer, Summary } from "../universe/protocol";
import { Replay, ReplaySkeleton } from "../universe/Replay";
import type { StageApi, Target } from "../universe/Stage";
import { openers, type ScreenProps } from "./props";
import { TERRAIN } from "../words";

const Stage = lazy(() => import("../universe/Stage"));

const DAY = 86_400;

const CARD_WIDTH = 288;

function Layout({ map, replay, below }: { map: ReactNode; replay: ReactNode; below?: ReactNode }) {
  return (
    <div className="flex flex-col md:h-(--main-height) md:min-h-160">
      <div className="relative h-[60vh] min-h-80 flex-1 overflow-hidden bg-(--color-bg-panel) md:h-auto">
        {map}
      </div>
      {below && <div className="border-t border-rule bg-canvas p-4 md:hidden">{below}</div>}
      <div className="border-t border-rule bg-canvas">{replay}</div>
    </div>
  );
}

/** The Universe while its history loads: the key and the replay where they will be, and how far the reading has got. */
export function UniverseSkeleton({ name, read = false }: { name?: string; read?: boolean }) {
  const words = read
    ? `Laying out every file ${name ?? "the repository"} ever had`
    : "Reading every commit on the default branch";
  return (
    <Layout
      map={
        <>
          <div className="absolute top-4 left-4">
            <Skel w={180} h={36} />
          </div>
          <div className="absolute top-4 right-4 max-md:hidden">
            <KeyCardSkeleton />
          </div>
          <div className="absolute inset-0 grid place-items-center">
            <div
              aria-busy
              className="flex flex-col items-center gap-2.5 rounded-[10px] border border-rule bg-canvas px-4.5 pt-3.5 pb-4 shadow-sm"
            >
              <span className="t-small-m text-ink">{words}</span>
              <Meter value={read ? 2 : 1} max={3} width={220} label={words} />
            </div>
          </div>
        </>
      }
      replay={<ReplaySkeleton />}
    />
  );
}

function Message({
  title,
  words,
  action,
}: {
  title: string;
  words: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex h-(--main-height) min-h-120 items-center justify-center bg-(--color-bg-panel) p-6">
      <Nothing title={title} words={words} action={action} />
    </div>
  );
}

const noop = () => () => undefined;

let canDraw: boolean | null = null;
function webgl(): boolean {
  if (canDraw === null) {
    try {
      canDraw = !!document.createElement("canvas").getContext("webgl2");
    } catch {
      canDraw = false;
    }
  }
  return canDraw;
}

/** The repository's history as land in 3D: every file the default branch ever had is a pillar as tall as the commits to it, each top-level folder an island; open a folder to see the folders inside it, open a file in Code, and replay it all month by month along the repository's Moments. */
export function UniverseScreen(props: ScreenProps) {
  const source = useSource();
  const gl = useSyncExternalStore(noop, webgl, () => null);
  const [attempt, setAttempt] = useState(0);
  if (!source.atlas)
    return (
      <Message
        title="No history to replay here"
        words={`${TERRAIN} replays the commits the Site keeps for the repositories it builds. This Report does not carry them; Files shows its files at HEAD.`}
        action={
          <Button
            size="sm"
            icon={FolderTree}
            onClick={() => props.go({ screen: "code", code: "/" })}
          >
            Open the code
          </Button>
        }
      />
    );
  if (gl === null) return <UniverseSkeleton />;
  return (
    <Loaded
      key={attempt}
      url={source.atlas}
      gl={gl}
      retry={() => setAttempt((a) => a + 1)}
      {...props}
    />
  );
}

function Loaded({
  url,
  gl,
  retry,
  ...props
}: ScreenProps & { url: string; gl: boolean; retry: () => void }) {
  const atlas = useAtlas(url);
  const repo = useRepo();
  if (atlas.phase === "loading") return <UniverseSkeleton name={repo?.name} read={atlas.read} />;
  if (atlas.phase === "failed")
    return (
      <Message
        title={`${TERRAIN} could not be drawn`}
        words={atlas.message}
        action={
          <Button size="sm" icon={RotateCcw} onClick={retry}>
            Try again
          </Button>
        }
      />
    );
  if (atlas.summary.count === 0)
    return (
      <Message
        title="No files yet"
        words="The default branch has no commits that change a file, so there is no land to draw."
      />
    );
  return <Atlas {...props} summary={atlas.summary} client={atlas.client} gl={gl} />;
}

function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (changed: () => void) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", changed);
      return () => m.removeEventListener("change", changed);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}

const LIT: Record<LensName, string[]> = {
  holder: [
    "held by you",
    "held by active people",
    "held by quiet people",
    "held by people who left",
    "no one holds",
  ],
  role: [
    "that are code",
    "that are tests",
    "that are docs",
    "for CI and dependencies",
    "that are generated",
  ],
  stale: [
    "changed in the last 90 days",
    "last changed in the last year",
    "last changed 1 to 2 years ago",
    "untouched for over 2 years",
  ],
  language: [],
};

const COLOUR_WORDS: Record<LensName, string> = {
  holder: "who holds it",
  role: "what it is for",
  stale: "when it last changed",
  language: "its language",
};

const LENS_INDEX: Record<LensName, number> = { holder: 0, role: 1, stale: 2, language: 3 };

const clean = (path: string) => path.replace(/^\/+|\/+$/g, "");

type Hover = { target: Target | null; x: number; y: number };

function Atlas({
  route,
  go,
  summary,
  client,
  gl,
}: ScreenProps & { summary: Summary; client: AtlasClient; gl: boolean }) {
  const first = summary.origin;
  const last = summary.newest;
  const reduced = useMedia("(prefers-reduced-motion: reduce)");
  const narrow = useMedia("(max-width: 767px)");
  const [lost, setLost] = useState(false);
  const flat = !gl || lost;
  const [clock] = useState(
    () =>
      new Clock(
        route.at !== undefined ? Math.max(first, Math.min(last, route.at * DAY + DAY - 1)) : last,
        first,
        last,
      ),
  );
  useEffect(() => () => clock.pause(), [clock]);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(() => clock.at);
  const [speed, setSpeed] = useState<Speed>("1");
  const [api, setApi] = useState<StageApi | null>(null);
  useEffect(() => {
    let shown = 0;
    return clock.listen(() => {
      const c = clock.state.current;
      setPlaying(c.playing);
      api?.wake();
      const now = performance.now();
      if (!c.playing || now - shown > 80) {
        shown = now;
        setAt(c.at);
      }
    });
  }, [clock, api]);

  const isYou = useIsYou();
  const people = useMemo(
    () => Array.from(summary.people.id.keys()).filter((p) => summary.people.bot[p] !== 1),
    [summary],
  );
  const you = useMemo(
    () =>
      people.find((p) =>
        isYou({ id: summary.people.id[p] as number, login: summary.people.logins[p] ?? null }),
      ) ?? null,
    [people, summary, isYou],
  );
  const solo = people.length === 1 ? (people[0] as number) : null;
  const person = useMemo(() => {
    if (route.person === undefined) return null;
    const i = summary.people.id.indexOf(route.person);
    return i >= 0 ? i : null;
  }, [route.person, summary]);

  const [frame, setFrame] = useState<FrameAnswer | null>(null);
  const [feed] = useState(() => new Feed<FrameAnswer | null>(null));
  const [frames] = useState(() => new FrameRequester(client, clock, feed, first, setFrame));
  useEffect(() => frames.start(), [frames]);
  useEffect(
    () =>
      frames.set({
        from: first - 1,
        to: null,
        solo: person,
        presence: person === null ? { you } : null,
      }),
    [frames, first, you, person],
  );

  const lens: LensName =
    LENSES.find((l) => l.value === route.lens)?.value ?? (solo !== null ? "stale" : "holder");
  const personName = person === null ? null : (summary.people.names[person] ?? "Someone");
  const def = useMemo<KeyDef>(() => {
    if (lens === "holder" && personName !== null)
      return {
        title: `What ${person === you ? "you hold" : `${personName} holds`}`,
        sub: "",
        rows: [
          { label: person === you ? "You" : personName, short: personName, colour: "var(--data)" },
          { label: "Everyone else", short: "Others", colour: "var(--presence-nobody)" },
        ],
      };
    return keyOf(lens, summary.languages);
  }, [lens, personName, person, you, summary.languages]);
  const paint = usePaint(def.rows.map((r) => r.colour));
  const base = useLook();
  const look = useMemo(() => (base && paint ? withRows(base, paint.rows) : null), [base, paint]);
  const week = (at - first) / WEEK_SECONDS;
  const row = useCallback(
    (rank: number) =>
      lens === "holder" && person !== null
        ? frame?.colour[rank] === COLOUR.solo
          ? 0
          : 1
        : rowOf(lens, rank, summary, frame, week, summary.languages.length),
    [lens, person, summary, frame, week],
  );

  const wanted = route.folder ? clean(route.folder) : "";
  const folderIndex = useAnswer<number>(wanted ? `folder:${wanted}` : null, () =>
    client.ask("lookup", { kind: "folder", path: wanted }),
  );
  const focus = useMemo<Focus | null>(() => {
    if (!wanted || folderIndex === null || folderIndex < 0) return null;
    const from = summary.folders.from[folderIndex] as number;
    const to = summary.folders.to[folderIndex] as number;
    if (from < 0 || to <= from) return null;
    return { folder: folderIndex, path: wanted, name: wanted.split("/").pop() ?? wanted, from, to };
  }, [wanted, folderIndex, summary]);
  const from = focus?.from ?? 0;
  const to = focus?.to ?? summary.count;
  const focusRange = useMemo<[number, number] | null>(
    () => (focus ? [focus.from, focus.to] : null),
    [focus],
  );
  const trail = useMemo(() => trailOf(summary, focus?.folder ?? null), [summary, focus]);

  const paths = useRef(
    new Map<number, string>(summary.regions.map((r) => [r.folder, clean(r.path)])),
  );
  const fileNames = useRef(new Map<number, string>());
  const asked = useRef(new Set<string>());
  const [, setNamed] = useState(0);
  const apiRef = useRef(api);
  const focusPath = useRef(wanted);
  useEffect(() => {
    apiRef.current = api;
    focusPath.current = focus ? focus.path : "";
  });
  const pathOf = useCallback(
    (kind: "file" | "folder", ref: number): string | null => {
      const known = kind === "file" ? fileNames.current.get(ref) : paths.current.get(ref);
      if (known === undefined) {
        const key = `${kind}:${ref}`;
        if (!asked.current.has(key)) {
          asked.current.add(key);
          void client.ask("path", { kind, ref }).then((path) => {
            if (kind === "file") fileNames.current.set(ref, path.split("/").pop() ?? path);
            else paths.current.set(ref, clean(path));
            apiRef.current?.wake();
            setNamed((n) => n + 1);
          });
        }
        return null;
      }
      return known;
    },
    [client],
  );
  const name = useCallback(
    (kind: "file" | "folder", ref: number): string | null => {
      const known = pathOf(kind, ref);
      if (known === null || kind === "file") return known;
      const inside = focusPath.current;
      return inside && known.startsWith(`${inside}/`)
        ? known.slice(inside.length + 1)
        : (known.split("/").pop() ?? known);
    },
    [pathOf],
  );

  const starts = useMemo(() => monthsOf(first, last), [first, last]);
  const life = useMemo(
    () => lifeByMonth(starts, first, summary, from, to),
    [starts, first, summary, from, to],
  );
  const month = monthAt(starts, at);
  const drop = useMemo(() => {
    const d = biggestDrop(life);
    return d && d.files >= Math.max(10, Math.max(...life.alive) * 0.03) ? d : null;
  }, [life]);
  const counts = useMemo(
    () => countRows(def.rows.length, from, to, week, summary, row),
    [def, from, to, week, summary, row],
  );
  const alive = counts.reduce((a, b) => a + b, 0);
  const ever = useMemo(() => {
    let n = 0;
    for (let i = from; i < to; i++) if ((summary.born[i] as number) <= week) n++;
    return n;
  }, [summary, from, to, week]);
  const today = at >= last - 3600;

  const [picked, setPicked] = useState<{ lens: LensName; row: number } | null>(null);
  const only = picked && picked.lens === lens ? picked.row : null;
  const litWhat =
    only === null
      ? ""
      : lens === "holder" && person !== null
        ? only === 0
          ? `${personName} holds`
          : "others hold"
        : lens === "language"
          ? `in ${only < summary.languages.length && only < 4 ? summary.languages[only] : "the other languages"}`
          : (LIT[lens][only] ?? "");

  const [hoverFeed] = useState(() => new Feed<Hover>({ target: null, x: 0, y: 0 }));

  const risk = useLazyData<Risk>("/api/risk", riskAsked({}, { window: "all" }));
  const hotRank = useMemo(
    () => new Map((risk.data?.hotspots ?? []).map((h, i) => [h.path, i + 1])),
    [risk.data],
  );
  const history = useLazyData<Overview>("/api/overview", { window: "all", top: OVERVIEW_TOP });
  const moments = useMemo(() => {
    const me = you !== null ? summary.people.names[you] : null;
    return pickMoments(history.data?.timeline ?? [], 8)
      .filter((m) => m.time <= last)
      .sort((a, b) => a.time - b.time)
      .map((m) =>
        me && m.title === `${me} joins`
          ? { ...m, title: "You join" }
          : me && m.title === `${me} leaves`
            ? { ...m, title: "You leave" }
            : m,
      );
  }, [history.data, last, you, summary]);

  const play = useCallback(() => {
    if (clock.playing) clock.pause();
    else {
      clock.speed(SPEEDS.find((s) => s.value === speed)?.seconds ?? SPEEDS[0].seconds);
      clock.play(reduced);
    }
  }, [clock, speed, reduced]);

  useEffect(() => {
    if (playing) return;
    const id = setTimeout(() => {
      const day = at >= last - 3600 ? undefined : Math.floor(at / DAY);
      if (route.at !== day) go({ at: day }, true);
    }, 350);
    return () => clearTimeout(id);
  }, [playing, at, last, route.at, go]);

  const open = useMemo(() => openers(go, route), [go, route]);
  const openFolder = useCallback(
    (folder: number | null) => {
      hoverFeed.set({ target: null, x: 0, y: 0 });
      setPicked(null);
      if (folder === null) {
        go({ folder: undefined }, true);
        return;
      }
      void client
        .ask("path", { kind: "folder", ref: folder })
        .then((path) => go({ folder: clean(path) ? `${clean(path)}/` : undefined }, true));
    },
    [client, go, hoverFeed],
  );
  const openFile = useCallback(
    (rank: number) => {
      void client.ask("path", { kind: "file", ref: rank }).then((path) => open.file(path));
    },
    [client, open],
  );
  const up = useCallback(() => {
    if (!focus) return;
    openFolder(trail.length >= 2 ? (trail[trail.length - 2] as number) : null);
  }, [focus, trail, openFolder]);

  const shownFolder = focus?.folder ?? null;
  useEffect(() => {
    if (!api) return;
    if (shownFolder === null) {
      api.home();
      return;
    }
    let live = true;
    void client.ask("folder", { folder: shownFolder, at: clock.at }).then((f) => {
      if (live) api.fly(f.x, f.z, f.radius);
    });
    return () => {
      live = false;
    };
  }, [api, shownFolder, client, clock]);

  const onPick = useCallback(
    (target: Target | null) => {
      if (target === null) return;
      if (target.kind === "folder") openFolder(target.folder);
      else openFile(target.rank);
    },
    [openFolder, openFile],
  );

  const stageBox = useRef<HTMLDivElement>(null);
  const section = useRef<HTMLElement>(null);
  const back = useRef<() => boolean>(() => false);
  useEffect(() => {
    back.current = () => {
      if (only !== null) setPicked(null);
      else if (focus) up();
      else return false;
      return true;
    };
  });
  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => {
      const el = document.activeElement;
      const here = !el || el === document.body || !!section.current?.contains(el);
      if (e.key !== "Escape" || e.defaultPrevented || !here) return;
      if ((el as HTMLElement | null)?.closest?.("input, textarea, select, [role=dialog]")) return;
      if (back.current()) e.preventDefault();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest("input, textarea, select, [role=radiogroup], [role=slider]")) return;
    const k = e.key;
    const handled = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    const onStage = target === stageBox.current;
    if (k === " " && !target.closest("button, a")) {
      handled();
      play();
    } else if (onStage && api && k.startsWith("Arrow")) {
      handled();
      api.pan(
        k === "ArrowLeft" ? 60 : k === "ArrowRight" ? -60 : 0,
        k === "ArrowUp" ? 60 : k === "ArrowDown" ? -60 : 0,
      );
    } else if (onStage && api && (k === "q" || k === "e")) {
      handled();
      api.turn(k === "q" ? 0.2 : -0.2);
    } else if (onStage && api && (k === "+" || k === "=" || k === "-")) {
      handled();
      api.zoom(k === "-" ? 1.3 : 1 / 1.3);
    } else if (onStage && api && k === "0") {
      handled();
      api.home();
    }
  };

  const holderOf = (f: FileAnswer) => {
    const p = f.ever[0]?.person;
    if (p === undefined) return null;
    return {
      name: summary.people.names[p] ?? "Someone",
      login: summary.people.logins[p] ?? null,
      you: p === you,
    };
  };

  const insets = useMemo(
    () =>
      narrow
        ? { top: 64, right: 16, bottom: 24, left: 16 }
        : { top: 64, right: CARD_WIDTH + 40, bottom: 64, left: 24 },
    [narrow],
  );
  const avatars = useCallback(
    (p: number) => ({
      name: summary.people.names[p] ?? "Someone",
      login: summary.people.logins[p] ?? null,
    }),
    [summary],
  );
  const hint = !focus
    ? "Click an island to go in"
    : "Click a folder to go in, a file to open it · Esc goes back";

  const keyCard = (
    <KeyCard
      lens={lens}
      onLens={(l) => {
        setPicked(null);
        go({ lens: l === (solo !== null ? "stale" : "holder") ? undefined : l }, true);
      }}
      value={alive}
      unit={
        today && !playing
          ? focus
            ? `files in ${focus.name} today`
            : "files today"
          : focus
            ? `files in ${focus.name}, ${monthWords(at)}`
            : `files in ${monthWords(at)}`
      }
      sub={
        playing
          ? `${grouped(life.arrived[month] ?? 0)} arrived and ${grouped(life.deleted[month] ?? 0)} deleted this month`
          : `${grouped(ever)} ever, ${grouped(ever - alive)} since deleted`
      }
      def={def}
      counts={counts}
      only={only}
      onOnly={(k) => setPicked(k === null ? null : { lens, row: k })}
      lit={`Lit: the ${grouped(counts[only ?? 0] ?? 0)} files ${litWhat}`}
    />
  );

  return (
    <section
      ref={section}
      aria-label={`${TERRAIN}: every file the default branch ever had, as land, over time`}
      onKeyDown={onKey}
    >
      <Layout
        map={
          <>
            <div
              ref={stageBox}
              tabIndex={0}
              className="absolute inset-0 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--color-border-focus) focus-visible:outline-solid"
              aria-label="The map. Drag to move, right-drag to turn, scroll to zoom; arrow keys move, Q and E turn, plus and minus zoom, 0 shows everything, Escape goes up a folder. Space plays."
            >
              {flat
                ? paint && (
                    <Islands
                      summary={summary}
                      week={week}
                      row={row}
                      paint={paint}
                      month={
                        playing
                          ? [
                              ((starts[month] as number) - first) / WEEK_SECONDS,
                              ((starts[month + 1] ?? last + 1) - first) / WEEK_SECONDS,
                            ]
                          : null
                      }
                      focus={focus}
                      only={only}
                      hovered={null}
                      playing={playing}
                      onHover={(rank, x, y) =>
                        hoverFeed.set({
                          target: rank === null ? null : { kind: "file", rank },
                          x,
                          y,
                        })
                      }
                      onOpen={openFile}
                      onFolder={openFolder}
                    />
                  )
                : look && (
                    <Suspense fallback={null}>
                      <Stage
                        summary={summary}
                        feed={feed}
                        clock={clock.state}
                        look={look}
                        lens={LENS_INDEX[lens]}
                        focus={focusRange}
                        folder={focus?.folder ?? null}
                        only={only}
                        selected={null}
                        solo={person !== null}
                        detail="auto"
                        top={false}
                        reduced={reduced}
                        initialCam={null}
                        insets={insets}
                        avatars={avatars}
                        name={name}
                        onHover={(target, x, y) => hoverFeed.set({ target, x, y })}
                        onPick={onPick}
                        onFolder={openFolder}
                        onPerson={(p) =>
                          go({ person: p === person ? undefined : summary.people.id[p] }, true)
                        }
                        onCam={() => undefined}
                        onApi={setApi}
                        onLost={() => setLost(true)}
                      />
                    </Suspense>
                  )}
            </div>
            <Trail
              trail={trail}
              pathOf={(d) => (d === focus?.folder ? focus.path : pathOf("folder", d))}
              open={focus !== null}
              onOpen={openFolder}
              onUp={up}
            />
            {!narrow && <div className="absolute top-4 right-4 z-10">{keyCard}</div>}
            {!flat && (
              <>
                <div className="absolute bottom-4 left-4 max-md:hidden">
                  <MapKey
                    colour={
                      lens === "holder" && personName !== null
                        ? `held by ${person === you ? "you" : personName}`
                        : COLOUR_WORDS[lens]
                    }
                    marks={def.rows
                      .filter((_, k) => (counts[k] ?? 0) > 0)
                      .slice(0, 3)
                      .map((r) => r.colour)}
                    hint={hint}
                  />
                </div>
                {api && (
                  <div
                    data-atlas-cover
                    className="absolute right-4 bottom-4 flex h-9 items-center rounded-lg border border-rule-strong bg-canvas px-0.5 shadow-xs"
                  >
                    <Button
                      variant="ghost"
                      icon={Minus}
                      label="Zoom out"
                      onClick={() => api.zoom(1.3)}
                    />
                    <span aria-hidden className="h-4 w-px bg-rule" />
                    <Button
                      variant="ghost"
                      icon={Plus}
                      label="Zoom in"
                      onClick={() => api.zoom(1 / 1.3)}
                    />
                    <span aria-hidden className="h-4 w-px bg-rule" />
                    <Button
                      variant="ghost"
                      icon={RotateCw}
                      label="Turn the map"
                      onClick={() => api.turn(-0.4)}
                    />
                    <span aria-hidden className="h-4 w-px bg-rule" />
                    <Button
                      variant="ghost"
                      icon={Maximize}
                      label="Fit the map"
                      onClick={() => api.home()}
                    />
                  </div>
                )}
              </>
            )}
            <HoverLayer
              feed={hoverFeed}
              client={client}
              clock={clock}
              summary={summary}
              box={stageBox}
              name={name}
              holderOf={holderOf}
              hotRank={hotRank}
              week={week}
            />
          </>
        }
        below={narrow ? keyCard : undefined}
        replay={
          <Replay
            starts={starts}
            life={life}
            at={at}
            newest={last}
            playing={playing}
            speed={speed}
            moments={moments}
            drop={focus ? null : drop}
            sub={
              focus
                ? `${grouped(alive)} files in ${focus.name}`
                : `${grouped(alive)} files${today ? ", today" : ""}`
            }
            onPlay={play}
            onSpeed={(s) => {
              setSpeed(s);
              clock.speed(SPEEDS.find((x) => x.value === s)?.seconds ?? SPEEDS[0].seconds);
            }}
            onScrub={(t) => clock.set(t)}
          />
        }
      />
    </section>
  );
}

function Trail({
  trail,
  pathOf,
  open,
  onOpen,
  onUp,
}: {
  trail: readonly number[];
  pathOf: (folder: number) => string | null;
  open: boolean;
  onOpen: (folder: number | null) => void;
  onUp: () => void;
}) {
  const crumb =
    "plain-button focus-ring h-7 max-w-44 truncate rounded-md px-2 font-mono t-small-m text-ink-2 hover:bg-hover hover:text-ink";
  return (
    <nav
      data-atlas-cover
      aria-label="Folders"
      className="absolute top-4 left-4 z-10 flex h-9 max-w-[calc(100%-22rem)] items-center gap-0.5 rounded-lg border border-rule bg-canvas/95 px-1 shadow-xs backdrop-blur-sm max-md:max-w-[calc(100%-2rem)]"
    >
      {open && (
        <>
          <Button variant="ghost" size="sm" icon={Undo2} label="Up a folder (Esc)" onClick={onUp} />
          <span aria-hidden className="mx-0.5 h-4 w-px bg-rule" />
        </>
      )}
      {!open ? (
        <span className="px-2 t-small-m text-ink">All folders</span>
      ) : (
        <button type="button" className={crumb} onClick={() => onOpen(null)}>
          All folders
        </button>
      )}
      {trail.map((d, i) => {
        const last = i === trail.length - 1;
        const path = pathOf(d);
        const above = i > 0 ? pathOf(trail[i - 1] as number) : null;
        const words =
          path === null
            ? "…"
            : above && path.startsWith(`${above}/`)
              ? path.slice(above.length + 1)
              : path;
        return (
          <span key={d} className="flex min-w-0 items-center gap-0.5">
            <ChevronRight size={14} aria-hidden className="shrink-0 text-ink-4" />
            {last ? (
              <span aria-current="page" className="truncate px-2 font-mono t-small-m text-ink">
                {words}
              </span>
            ) : (
              <button type="button" className={crumb} onClick={() => onOpen(d)}>
                {words}
              </button>
            )}
          </span>
        );
      })}
    </nav>
  );
}

function HoverLayer({
  feed,
  client,
  clock,
  summary,
  box,
  name,
  holderOf,
  hotRank,
  week,
}: {
  feed: Feed<Hover>;
  client: AtlasClient;
  clock: Clock;
  summary: Summary;
  box: RefObject<HTMLDivElement | null>;
  name: (kind: "file" | "folder", ref: number) => string | null;
  holderOf: (f: FileAnswer) => { name: string; login: string | null; you: boolean } | null;
  hotRank: Map<string, number>;
  week: number;
}) {
  const [hover, setHover] = useState<Hover>(feed.value);
  useEffect(
    () =>
      feed.listen((h) =>
        setHover((was) =>
          was.target?.kind === h.target?.kind &&
          (h.target?.kind === "file"
            ? was.target?.kind === "file" && was.target.rank === h.target.rank
            : h.target?.kind === "folder"
              ? was.target?.kind === "folder" && was.target.folder === h.target.folder
              : true)
            ? was
            : h,
        ),
      ),
    [feed],
  );
  const rank = hover.target?.kind === "file" ? hover.target.rank : null;
  const file = useAnswer<FileAnswer>(
    rank !== null ? `f${rank}@${Math.round(week)}` : null,
    () => client.ask("file", { rank: rank ?? 0, at: clock.at }),
    40,
    rank !== null ? `f${rank}` : undefined,
  );
  const t = hover.target;
  if (!t) return null;
  const w = box.current?.clientWidth ?? 800;
  const h = box.current?.clientHeight ?? 600;
  if (t.kind === "folder") {
    const f = summary.folders;
    const n = (f.to[t.folder] as number) - (f.from[t.folder] as number);
    const words = name("folder", t.folder);
    const left = Math.min(w - 220, hover.x + 16);
    return (
      <div
        className="pointer-events-none absolute z-20 flex flex-col rounded-lg border border-rule-strong bg-canvas px-3 py-2 shadow-md"
        style={{ left, top: Math.max(8, hover.y - 56) }}
      >
        <span className="font-mono t-small-m text-ink">{words ?? "…"}</span>
        <span className="t-micro text-ink-3">{grouped(n)} files ever · click to go in</span>
      </div>
    );
  }
  if (!file || file.rank !== t.rank) return null;
  const left = hover.x + 300 > w ? Math.max(8, hover.x - 304) : hover.x + 24;
  const top = Math.max(16, Math.min(hover.y - 150, h - 360));
  return (
    <div className="pointer-events-none absolute z-20" style={{ left, top }}>
      <FileCard
        file={file}
        at={clock.at}
        holder={holderOf(file)}
        hotspot={hotRank.get(file.path) ?? null}
      />
    </div>
  );
}
