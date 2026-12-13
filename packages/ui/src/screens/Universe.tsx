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
} from "react";
import { Button, Segmented } from "../sheet/controls";
import { Skel } from "../sheet/states";
import { FolderTree, RotateCcw } from "lucide-react";
import {
  WEEK_SECONDS,
  type Described,
  type FolderFacts,
  type PersonFacts,
} from "@commitscape/data/universe";
import { codeLink } from "../code/address";
import { useLazyData, useSource } from "../data";
import { OVERVIEW_TOP, type Overview } from "@commitscape/data";
import { pickMoments, type Picked } from "../story/moments";
import { date, grouped, share } from "../format";
import { Nothing } from "../motion/Nothing";
import { NO_DRILL } from "../route";
import { camOf, camText, type Cam } from "../universe/camera";
import { useAnswer } from "../universe/answer";
import { useAtlas } from "../universe/client";
import { FrameRequester } from "../universe/frames";
import { Clock, SPEEDS } from "../universe/clock";
import { Feed } from "../universe/feed";
import { Flat } from "../universe/Flat";
import { LegendRow } from "../universe/Legend";
import { LENSES, type LensName } from "../universe/lenses";
import { byPresence, lookOf, type Look } from "../universe/look";
import {
  FilePanel,
  FolderHoverCard,
  FolderPanel,
  HoverCard,
  PersonPanel,
  type Who,
} from "../universe/Panels";
import type { FileAnswer, FolderAnswer, FrameAnswer, Summary } from "../universe/protocol";
import type { DetailChoice, StageApi, Target } from "../universe/Stage";
import { Timeline } from "../universe/Timeline";
import type { AtlasClient } from "../universe/client";
import { useIsYou } from "../story/context";
import type { ScreenProps } from "./props";

const Stage = lazy(() => import("../universe/Stage"));

const DAY = 86_400;
const STAGE = "relative h-(--main-height) min-h-120 overflow-hidden bg-sunken";

const DETAIL_KEY = "commitscape.universe.detail";
const DETAILS: { value: DetailChoice; label: string }[] = [
  { value: "auto", label: "Automatic" },
  { value: "high", label: "High" },
  { value: "balanced", label: "Balanced" },
  { value: "low", label: "Low" },
];

function storedDetail(): DetailChoice {
  try {
    const v = localStorage.getItem(DETAIL_KEY);
    return DETAILS.some((d) => d.value === v) ? (v as DetailChoice) : "auto";
  } catch {
    return "auto";
  }
}
const INTRO_SECONDS = 2.8;

function webgl2(): boolean {
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
}

/** The Universe's layout while its history loads: the stage, its tools, the legend and the timeline where they will be. */
export function UniverseSkeleton({ words }: { words?: string }) {
  return (
    <div className={STAGE} aria-busy aria-label={words ?? "Loading the Universe"}>
      <div className="absolute inset-x-0 top-0 flex h-[52px] items-center gap-3 border-b border-rule bg-canvas px-4 sm:px-sheet-pad">
        <Skel w={300} h={26} />
        <Skel w={240} h={14} />
      </div>
      <div className="absolute top-[64px] right-3 flex flex-col gap-2">
        <Skel w={26} h={26} />
        <Skel w={26} h={26} />
        <Skel w={26} h={26} />
      </div>
      <div className="absolute inset-x-0 bottom-0 border-t border-rule bg-canvas px-4 py-3 sm:px-sheet-pad">
        <Skel h={84} />
      </div>
      {words && (
        <p className="absolute inset-x-0 top-1/2 m-0 -translate-y-1/2 text-center t-small text-ink-3">
          {words}
        </p>
      )}
    </div>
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
    <div className={`${STAGE} flex items-center justify-center p-6`}>
      <Nothing title={title} words={words} action={action} />
    </div>
  );
}

const noop = () => () => undefined;

let canDraw: boolean | null = null;
function webgl(): boolean {
  canDraw ??= webgl2();
  return canDraw;
}

/** The repository's history as land: every file that was ever on the default branch is one hex of an archipelago laid out by folder, rising from the sea when born and sinking when deleted, coloured by who holds it, frosted where nobody has touched it, replayed commit by commit. */
export function UniverseScreen(props: ScreenProps) {
  const source = useSource();
  const gl = useSyncExternalStore(noop, webgl, () => null);
  const [attempt, setAttempt] = useState(0);
  const toMap = (
    <Button size="sm" icon={FolderTree} onClick={() => props.go({ screen: "code", code: "/" })}>
      Open the code
    </Button>
  );
  if (!source.atlas)
    return (
      <Message
        title="No history to replay here"
        words="The Universe replays the commits the Site keeps for the repositories it builds. This Report does not carry them; the Map shows its code at HEAD."
        action={toMap}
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
  if (atlas.phase === "loading")
    return <UniverseSkeleton words="Reading every commit on the default branch…" />;
  if (atlas.phase === "failed")
    return (
      <Message
        title="The Universe could not be drawn"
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
  return (
    <Atlas {...props} summary={atlas.summary} client={atlas.client} names={atlas.names} gl={gl} />
  );
}

const DARK = "(prefers-color-scheme: dark)";

function watchTheme(changed: () => void): () => void {
  const media = window.matchMedia(DARK);
  media.addEventListener("change", changed);
  const watch = new MutationObserver(changed);
  watch.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "class", "style"],
  });
  return () => {
    media.removeEventListener("change", changed);
    watch.disconnect();
  };
}

const themeKey = () =>
  `${document.documentElement.dataset.theme ?? ""}|${window.matchMedia(DARK).matches}`;

function useLook(): Look | null {
  const key = useSyncExternalStore(watchTheme, themeKey, () => "");
  return useMemo(() => (key ? lookOf(document.body) : null), [key]);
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

const LENS_INDEX: Record<LensName, number> = { holder: 0, role: 1, stale: 2, language: 3 };

type Inspect =
  | { kind: "file"; rank: number }
  | { kind: "folder"; folder: number }
  | { kind: "person"; person: number }
  | null;

type Shown = { slots: number[]; tallest: number };

function Atlas({
  route,
  go,
  summary,
  client,
  names,
  gl,
}: ScreenProps & { summary: Summary; client: AtlasClient; names: boolean; gl: boolean }) {
  const stageBox = useRef<HTMLDivElement>(null);
  const base = useLook();
  const reduced = useMedia("(prefers-reduced-motion: reduce)");
  const narrow = useMedia("(max-width: 767px)");
  const top = narrow;
  const [lost, setLost] = useState(false);
  const flat = !gl || lost;

  const first = summary.origin;
  const last = summary.newest;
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
  const [speed, setSpeed] = useState<number>(SPEEDS[1].value);
  const [at, setAt] = useState(() => clock.at);
  const range = useMemo<[number, number] | null>(
    () =>
      route.since !== undefined && route.until !== undefined && route.until >= route.since
        ? [route.since * DAY, Math.min(last, route.until * DAY + DAY - 1)]
        : null,
    [route.since, route.until, last],
  );
  const lens: LensName = (LENSES.find((l) => l.value === route.lens)?.value ??
    "holder") as LensName;
  const soloIndex = useMemo(() => {
    if (route.who === undefined) return null;
    const i = summary.people.id.indexOf(route.who);
    return i >= 0 ? i : null;
  }, [route.who, summary]);
  const isYou = useIsYou();
  const you = useMemo(() => {
    const i = summary.people.id.findIndex((id, k) =>
      isYou({ id, login: summary.people.logins[k] ?? null }),
    );
    return i >= 0 ? i : null;
  }, [summary, isYou]);
  const presence = lens === "holder" && soloIndex === null;
  const look = useMemo(() => (base && presence ? byPresence(base) : base), [base, presence]);
  const stripLook = useMemo(
    () =>
      base && presence
        ? {
            ...base,
            css: {
              ...base.css,
              slots: base.css.slots.map(() => base.css.presence[0] ?? base.css.other),
              other: base.css.presence[0] ?? base.css.other,
            },
          }
        : look,
    [base, presence, look],
  );
  const roleMask = 31;
  const hideBots = true;
  const [strip, setStrip] = useState(summary.strip);
  const [shown, setShown] = useState<Shown>({ slots: [], tallest: 0 });
  const slots = shown.slots;
  const [feed] = useState(() => new Feed<FrameAnswer | null>(null));
  const [hoverFeed] = useState(
    () => new Feed<{ target: Target | null; x: number; y: number }>({ target: null, x: 0, y: 0 }),
  );
  const [detail] = useState<DetailChoice>(storedDetail);
  const api = useRef<StageApi | null>(null);
  const dock = useRef<HTMLDivElement>(null);
  const tools = useRef<HTMLDivElement>(null);
  const [dockHeight, setDockHeight] = useState(150);
  const [toolsHeight, setToolsHeight] = useState(32);
  useEffect(() => {
    const el = dock.current;
    const bar = tools.current;
    if (!el || !bar) return;
    const ro = new ResizeObserver(() => {
      setDockHeight(el.offsetHeight);
      setToolsHeight(bar.offsetHeight);
    });
    ro.observe(el);
    ro.observe(bar);
    return () => ro.disconnect();
  }, [look]);
  const insets = useMemo(
    () =>
      narrow
        ? { top: toolsHeight + 20, right: 48, bottom: dockHeight + 16, left: 8 }
        : { top: toolsHeight + 24, right: 56, bottom: dockHeight + 24, left: 16 },
    [narrow, dockHeight, toolsHeight],
  );
  const introDone = useRef(
    route.at !== undefined ||
      route.since !== undefined ||
      route.cam !== undefined ||
      route.file !== undefined ||
      route.folder !== undefined ||
      route.who !== undefined,
  );

  const who = useCallback(
    (p: number): Who => {
      const k = slots.indexOf(p);
      return {
        name: summary.people.names[p] ?? "Someone",
        login: summary.people.logins[p] ?? null,
        colour: k >= 0 && look && !presence ? (look.css.slots[k] ?? null) : null,
      };
    },
    [summary, slots, look, presence],
  );

  const [frames] = useState(() => {
    let last = 0;
    return new FrameRequester(client, clock, feed, first, (f) => {
      const now = performance.now();
      if (!clock.playing || now - last > 250) {
        last = now;
        setShown({ slots: f.slots, tallest: f.tallest });
      }
    });
  });
  useEffect(() => frames.start(), [frames]);

  useEffect(() => {
    if (range) clock.set(range[1]);
    frames.set({
      from: range ? range[0] : null,
      to: range ? range[1] : null,
      solo: soloIndex,
      presence: presence ? { you } : null,
    });
  }, [range, soloIndex, frames, clock, presence, you]);

  useEffect(() => {
    let last = 0;
    return clock.listen(() => {
      const c = clock.state.current;
      setPlaying(c.playing);
      const now = performance.now();
      if (!c.playing || now - last > 250) {
        last = now;
        setAt(c.at);
      }
    });
  }, [clock]);

  useEffect(() => {
    if (playing) return;
    const f = feed.value;
    const id = setTimeout(() => {
      if (f) setShown({ slots: f.slots, tallest: f.tallest });
      if (!introDone.current) return;
      const day = at >= last - 3600 ? undefined : Math.floor(at / DAY);
      if (route.at !== day) go({ at: day }, true);
    }, 350);
    return () => clearTimeout(id);
  }, [playing, at, feed, last, route.at, go]);

  useEffect(() => {
    void client.ask("bots", { hide: hideBots }).then((s) => {
      setStrip(s);
      frames.refresh();
    });
  }, [hideBots, client, frames]);

  const play = useCallback(() => {
    introDone.current = true;
    if (clock.playing) clock.pause();
    else {
      if (range) go({ since: undefined, until: undefined }, true);
      clock.speed(speed);
      clock.play(reduced);
    }
    api.current?.wake();
  }, [clock, speed, reduced, range, go]);

  const startIntro = useCallback(() => {
    if (introDone.current || reduced || flat) {
      introDone.current = true;
      return;
    }
    introDone.current = true;
    clock.set(first);
    clock.speed(Math.max(WEEK_SECONDS, (last - first) / INTRO_SECONDS));
    clock.atEnd(() => clock.speed(speed));
    clock.play(false, true);
    api.current?.intro(INTRO_SECONDS + 0.3);
  }, [clock, first, last, reduced, flat, speed]);

  useEffect(() => {
    if (flat) startIntro();
  }, [flat, startIntro]);

  const scrub = useCallback(
    (t: number, done: boolean) => {
      if (clock.playing) clock.pause();
      introDone.current = true;
      if (range && done) go({ since: undefined, until: undefined }, true);
      clock.set(t);
      api.current?.wake();
    },
    [clock, range, go],
  );

  const setRange = (r: [number, number] | null) => {
    clock.pause();
    introDone.current = true;
    go(
      r
        ? { since: Math.floor(r[0] / DAY), until: Math.floor(r[1] / DAY) }
        : { since: undefined, until: undefined },
      true,
    );
  };

  const jumpRelease = (dir: 1 | -1) => {
    const times = summary.releases.time;
    const now = clock.at;
    let target: number | null = null;
    if (times.length === 0) target = now + dir * 365.25 * DAY;
    else if (dir > 0) target = Array.from(times).find((t) => t > now + 60) ?? null;
    else
      target =
        Array.from(times)
          .reverse()
          .find((t) => t < now - 60) ?? null;
    if (target !== null) scrub(target, true);
  };

  const focus = useAnswer<{ folder: number; from: number; to: number } | null>(
    route.folder ? `folder:${route.folder}` : null,
    async () => {
      const folder = await client.ask("lookup", { kind: "folder", path: route.folder ?? "" });
      if (folder < 0) return null;
      const facts = await client.ask("folder", { folder, at: clock.at });
      return { folder, from: facts.from, to: facts.to };
    },
  );
  const [picked, setPicked] = useState<{ path: string; rank: number } | null>(null);
  const looked = useAnswer<number>(route.file ? `file:${route.file}:${names}` : null, () =>
    client.ask("lookup", { kind: "file", path: route.file ?? "" }),
  );
  const selected = !route.file
    ? null
    : picked && picked.path === route.file
      ? picked.rank
      : looked !== null && looked >= 0
        ? looked
        : null;

  const flewTo = useRef(route.cam !== undefined);
  useEffect(() => {
    if (selected === null || flewTo.current || !api.current) return;
    flewTo.current = true;
    api.current.fly(summary.x[selected] as number, summary.z[selected] as number, 12);
  }, [selected, summary]);

  const inspect = useMemo<Inspect>(
    () =>
      selected !== null
        ? { kind: "file", rank: selected }
        : soloIndex !== null
          ? { kind: "person", person: soloIndex }
          : focus
            ? { kind: "folder", folder: focus.folder }
            : null,
    [selected, soloIndex, focus],
  );

  const flyToFolder = useCallback(
    async (folder: number) => {
      const facts = await client.ask("folder", { folder, at: clock.at });
      api.current?.fly(facts.x, facts.z, facts.radius);
      return facts;
    },
    [client, clock],
  );

  const chooseFolder = useCallback(
    async (folder: number) => {
      const path = await client.ask("path", { kind: "folder", ref: folder });
      go({ folder: path || undefined, file: undefined }, true);
      void flyToFolder(folder);
    },
    [client, go, flyToFolder],
  );

  const chooseFile = useCallback(
    async (rank: number | null, fly = false) => {
      if (rank === null) {
        go({ file: undefined }, true);
        return;
      }
      const path = await client.ask("path", { kind: "file", ref: rank });
      setPicked({ path, rank });
      go({ file: path }, true);
      if (fly) api.current?.fly(summary.x[rank] as number, summary.z[rank] as number, 6);
    },
    [client, go, summary],
  );

  const choosePerson = useCallback(
    (p: number | null) => {
      go({ who: p === null ? undefined : summary.people.id[p], file: undefined }, true);
    },
    [go, summary],
  );

  const onPick = useCallback(
    (target: Target | null, double: boolean) => {
      if (target === null) {
        if (!double) go({ file: undefined }, true);
        return;
      }
      if (target.kind === "folder") {
        void chooseFolder(target.folder);
        return;
      }
      const rank = target.rank;
      if (double) {
        void client.ask("home", { rank }).then((place) => {
          void chooseFolder(place.folder);
        });
        return;
      }
      void chooseFile(rank);
    },
    [client, go, chooseFile, chooseFolder],
  );

  const camTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCam = useCallback(
    (c: Cam) => {
      if (camTimer.current) clearTimeout(camTimer.current);
      camTimer.current = setTimeout(() => go({ cam: camText(c) }, true), 500);
    },
    [go],
  );

  const described = useAnswer<Described>(
    playing ? null : `at:${Math.round(at)}`,
    () => client.ask("describe", { at: clock.at }),
    200,
  );
  const describedFolder =
    useAnswer<string>(
      described && described.folder !== null ? `folder:${described.folder}` : null,
      () => client.ask("path", { kind: "folder", ref: described?.folder ?? 0 }),
    ) ?? "";

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest("input, textarea, select, [role=listbox]")) return;
    if (target.closest("[role=radiogroup]") && e.key.startsWith("Arrow")) return;
    const onStage = target === stageBox.current;
    const k = e.key;
    const handled = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (k === " " || k === "k") {
      if (target.closest("button") && k === " ") return;
      handled();
      play();
    } else if (
      onStage &&
      (k === "ArrowLeft" || k === "ArrowRight" || k === "ArrowUp" || k === "ArrowDown")
    ) {
      handled();
      const d = 60;
      api.current?.pan(
        k === "ArrowLeft" ? d : k === "ArrowRight" ? -d : 0,
        k === "ArrowUp" ? d : k === "ArrowDown" ? -d : 0,
      );
    } else if (k === "ArrowLeft" || k === "ArrowRight") {
      handled();
      scrub(
        clock.at + (k === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 30.44 * DAY : WEEK_SECONDS),
        true,
      );
    } else if (k === "[" || k === "]") {
      handled();
      jumpRelease(k === "]" ? 1 : -1);
    } else if (k === "Home" || k === "End") {
      handled();
      scrub(k === "Home" ? first : last, true);
    } else if (k === "q" || k === "e") {
      handled();
      api.current?.turn(k === "q" ? 0.2 : -0.2);
    } else if (k === "r" || k === "f") {
      handled();
      api.current?.tilt(k === "r" ? 0.12 : -0.12);
    } else if (k === "+" || k === "=" || k === "-") {
      handled();
      api.current?.zoom(k === "-" ? 1.3 : 1 / 1.3);
    } else if (k === "0") {
      handled();
      api.current?.home();
    } else if (k === "Escape") {
      if (inspect?.kind === "person") {
        handled();
        choosePerson(null);
      } else if (inspect?.kind === "folder") {
        handled();
        go({ folder: undefined }, true);
      }
    }
  };

  const avatars = useCallback(
    (p: number) => ({
      name: summary.people.names[p] ?? "Someone",
      login: summary.people.logins[p] ?? null,
    }),
    [summary],
  );
  const solo = soloIndex;
  const focusRange = useMemo<[number, number] | null>(
    () => (focus && focus.from >= 0 ? [focus.from, focus.to] : null),
    [focus],
  );
  const lensIndex = LENS_INDEX[lens];
  const history = useLazyData<Overview>("/api/overview", { window: "all", top: OVERVIEW_TOP });
  const moments = useMemo(() => pickMoments(history.data?.timeline ?? [], 7), [history.data]);

  return (
    <section
      className={STAGE}
      aria-label="The Universe: every file the default branch ever had, as land, over time"
      onKeyDown={onKey}
    >
      <Toolbar
        bar={tools}
        lens={lens}
        onLens={(l) => go({ lens: l === "holder" ? undefined : l }, true)}
        legend={
          look && (
            <LegendRow
              lens={lens}
              presence={presence}
              look={look}
              slots={slots}
              who={who}
              at={range ? range[1] : at}
              range={range}
              languages={summary.languages}
              solo={solo}
              onPerson={(p) => choosePerson(p === solo ? null : p)}
              narrow={narrow}
            />
          )
        }
        alive={described?.alive ?? null}
        ever={summary.count}
      />
      <div
        ref={stageBox}
        tabIndex={0}
        className="absolute inset-0 rounded-lg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--color-border-focus) focus-visible:outline-solid"
        aria-label="The map. Drag to move, right-drag to turn, scroll to zoom; arrow keys move, Q and E turn, R and F tilt, plus and minus zoom, 0 shows everything. Space plays."
        aria-describedby="atlas-moment"
      >
        {look &&
          (flat ? (
            <Flat
              summary={summary}
              feed={feed}
              look={look}
              lens={lensIndex}
              focus={focusRange}
              roleMask={roleMask}
              selected={selected}
              at={at}
              insets={insets}
              onHover={(rank, x, y) =>
                hoverFeed.set({ target: rank === null ? null : { kind: "file", rank }, x, y })
              }
              onPick={(rank, double) =>
                onPick(rank === null ? null : { kind: "file", rank }, double)
              }
            />
          ) : (
            <Suspense fallback={<Skel h={400} className="h-full" />}>
              <Stage
                summary={summary}
                feed={feed}
                clock={clock.state}
                look={look}
                lens={lensIndex}
                focus={focusRange}
                roleMask={roleMask}
                selected={selected}
                solo={solo !== null}
                soloSlot={solo !== null && slots.indexOf(solo) >= 0 ? slots.indexOf(solo) : null}
                detail={detail}
                top={top}
                reduced={reduced}
                initialCam={camOf(route.cam)}
                insets={insets}
                avatars={avatars}
                onHover={(target, x, y) => hoverFeed.set({ target, x, y })}
                onPick={onPick}
                onFolder={(f) => void chooseFolder(f)}
                onPerson={(p) => choosePerson(p === solo ? null : p)}
                onCam={onCam}
                onApi={(a) => {
                  const fresh = api.current === null;
                  api.current = a;
                  if (fresh) startIntro();
                }}
                onLost={() => setLost(true)}
              />
            </Suspense>
          ))}
      </div>
      <HoverLayer
        feed={hoverFeed}
        client={client}
        clock={clock}
        range={range}
        who={who}
        box={stageBox}
        hidden={inspect !== null && narrow}
        top={toolsHeight + 22}
      />
      {!inspect && !narrow && (
        <Moments
          moments={moments}
          top={toolsHeight + 12}
          at={at}
          newest={summary.newest}
          alive={described?.alive ?? null}
          onJump={(t) => scrub(t, true)}
        />
      )}
      {inspect && (
        <div
          data-atlas-cover
          className={
            narrow
              ? "absolute inset-x-2 z-20 flex max-h-[55%] min-h-0"
              : "absolute right-14 z-20 flex w-84 min-h-0 items-start"
          }
          style={{ top: narrow ? undefined : toolsHeight + 20, bottom: dockHeight + 16 }}
        >
          <Inspector
            inspect={inspect}
            client={client}
            at={range ? range[1] : at}
            range={range}
            who={who}
            solo={solo}
            focus={focus?.folder ?? null}
            look={base}
            slots={slots}
            route={route}
            go={go}
            onClose={() => {
              if (inspect.kind === "file") go({ file: undefined }, true);
              else if (inspect.kind === "person") choosePerson(null);
              else go({ folder: undefined }, true);
            }}
            onPerson={(p) => choosePerson(p)}
            onFolder={(f) => void chooseFolder(f)}
          />
        </div>
      )}
      {stripLook && (
        <div
          data-atlas-cover
          ref={dock}
          className="absolute inset-x-0 bottom-0 z-10 border-t border-rule bg-canvas px-4 py-3 sm:px-sheet-pad"
        >
          <Timeline
            summary={summary}
            strip={strip}
            look={stripLook}
            clock={clock}
            playing={playing}
            ready
            speed={speed}
            range={range}
            compact={narrow}
            name={(p) => summary.people.names[p] ?? "Someone"}
            onPlay={play}
            onSpeed={(s) => {
              setSpeed(s);
              clock.speed(s);
            }}
            onRange={setRange}
            onScrub={scrub}
            pins={moments.map((m) => m.time)}
          />
        </div>
      )}
      <p id="atlas-moment" className="sr-only" aria-live="polite">
        {described && !playing ? momentWords(described, describedFolder, who) : ""}
      </p>
    </section>
  );
}

function Moments({
  moments,
  top,
  at,
  newest,
  alive,
  onJump,
}: {
  moments: readonly Picked[];
  top: number;
  at: number;
  newest: number;
  alive: number | null;
  onJump: (t: number) => void;
}) {
  if (moments.length === 0) return null;
  const now = at >= newest - 3600;
  const current = now ? -1 : moments.reduce((k, m, i) => (m.time <= at ? i : k), -1);
  return (
    <nav
      data-atlas-cover
      aria-label="Moments"
      className="absolute right-3 z-10 flex w-60 flex-col rounded-xl bg-canvas p-2 shadow-overlay"
      style={{ top }}
    >
      <span className="flex items-center justify-between px-2 pt-1 pb-1.5">
        <span className="t-small-m text-ink">Moments</span>
        <span className="t-micro text-ink-3">jump the replay</span>
      </span>
      {moments.map((m, i) => (
        <button
          key={`${m.time}-${m.title}`}
          type="button"
          onClick={() => onJump(m.time)}
          className={`plain-button flex items-start gap-2.5 rounded-md px-2 py-1.5 text-start hover:bg-hover ${i === current ? "bg-sunken" : ""}`}
        >
          <span className="mt-0.5 inline-grid size-[18px] shrink-0 place-items-center rounded-full border-[1.25px] border-ink text-[10.5px] leading-none font-semibold text-ink">
            {i + 1}
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="truncate t-small-m text-ink">{m.title}</span>
            <span className="truncate t-micro text-ink-3">{m.when}</span>
          </span>
        </button>
      ))}
      <button
        type="button"
        onClick={() => onJump(newest)}
        className={`plain-button mt-1 flex items-start gap-2.5 rounded-md border-t border-rule px-2 py-1.5 text-start hover:bg-hover ${now ? "bg-brand-50" : ""}`}
      >
        <span className="mt-1.5 ms-1.5 me-1 size-2 shrink-0 rounded-full bg-data" />
        <span className="flex min-w-0 flex-col">
          <span className="truncate t-small-m text-ink">Today</span>
          <span className="truncate t-micro text-ink-3">
            {date(newest)}
            {alive !== null && now ? `, ${grouped(alive)} files` : ""}
          </span>
        </span>
      </button>
    </nav>
  );
}

function momentWords(d: Described, folder: string, who: (p: number) => Who): string {
  const parts = [
    `${date(d.at)}: ${grouped(d.alive)} files alive`,
    `${share(d.frozen, d.alive)} untouched for a year`,
  ];
  if (d.folder !== null && folder)
    parts.push(
      `most commits in the 30 days before in ${folder}/ (${grouped(d.folderCommits)}${d.person !== null ? `; most by ${who(d.person).name}, ${grouped(d.personCommits)}` : ""})`,
    );
  else parts.push(`${grouped(d.month)} commits in the 30 days before`);
  return parts.join("; ");
}

function HoverLayer({
  feed,
  client,
  clock,
  range,
  who,
  box,
  hidden,
  top,
}: {
  feed: Feed<{ target: Target | null; x: number; y: number }>;
  client: AtlasClient;
  clock: Clock;
  range: [number, number] | null;
  who: (p: number) => Who;
  box: React.RefObject<HTMLDivElement | null>;
  hidden: boolean;
  top: number;
}) {
  const [state, setState] = useState<{ target: Target | null; x: number; y: number }>({
    target: null,
    x: 0,
    y: 0,
  });
  useEffect(
    () =>
      feed.listen((v) =>
        setState((s) =>
          sameTarget(s.target, v.target) && Math.abs(s.x - v.x) < 1 && Math.abs(s.y - v.y) < 1
            ? s
            : v,
        ),
      ),
    [feed],
  );
  const atNow = range ? range[1] : clock.at;
  const t = state.target;
  const id = t === null ? null : t.kind === "file" ? `f${t.rank}` : `d${t.folder}`;
  const file = useAnswer<FileAnswer>(
    t?.kind === "file" ? `${id}@${Math.round(atNow)}` : null,
    () => client.ask("file", { rank: t?.kind === "file" ? t.rank : 0, at: atNow }),
    40,
    id ?? undefined,
  );
  const folder = useAnswer<FolderAnswer>(
    t?.kind === "folder" ? `${id}@${Math.round(atNow)}` : null,
    () => client.ask("folder", { folder: t?.kind === "folder" ? t.folder : 0, at: atNow }),
    40,
    id ?? undefined,
  );
  if (t === null || hidden) return null;
  const w = box.current?.clientWidth ?? 800;
  const h = box.current?.clientHeight ?? 600;
  if (t.kind === "folder")
    return (
      <FolderHoverCard
        facts={folder && folder.folder === t.folder ? folder : null}
        at={atNow}
        who={who}
        top={top}
        right={state.x < w / 2}
      />
    );
  return (
    <HoverCard
      facts={file}
      at={atNow}
      range={range}
      who={who}
      x={state.x}
      y={state.y}
      width={w}
      height={h}
    />
  );
}

function sameTarget(a: Target | null, b: Target | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind === "file") return b.kind === "file" && a.rank === b.rank;
  return b.kind === "folder" && a.folder === b.folder;
}

function Toolbar({
  bar,
  lens,
  onLens,
  legend,
  alive,
  ever,
}: {
  bar: React.RefObject<HTMLDivElement | null>;
  lens: LensName;
  onLens: (l: LensName) => void;
  legend: ReactNode;
  alive: number | null;
  ever: number;
}) {
  return (
    <div
      ref={bar}
      data-atlas-cover
      className="absolute inset-x-0 top-0 z-20 flex min-h-[52px] flex-wrap items-center gap-x-4 gap-y-2 border-b border-rule bg-canvas px-4 py-2.5 sm:px-sheet-pad"
    >
      <div className="max-w-full shrink-0 overflow-x-auto [scrollbar-width:none]">
        <Segmented
          label="Colour the land by"
          value={lens}
          onChange={onLens}
          options={LENSES.map((l) => ({ value: l.value, label: l.label }))}
        />
      </div>
      <div className="min-w-0 flex-1">{legend}</div>
      <span className="flex items-baseline gap-1.5 whitespace-nowrap">
        {alive !== null && (
          <span className="t-body font-semibold text-ink tabular-nums">{grouped(alive)}</span>
        )}
        <span className="t-small text-ink-3">
          {alive !== null ? `files alive of ${grouped(ever)} ever` : `${grouped(ever)} files ever`}
        </span>
      </span>
    </div>
  );
}

function Inspector({
  inspect,
  client,
  at,
  range,
  who,
  solo,
  focus,
  look,
  slots,
  route,
  go,
  onClose,
  onPerson,
  onFolder,
}: {
  inspect: NonNullable<Inspect>;
  client: AtlasClient;
  at: number;
  range: [number, number] | null;
  who: (p: number) => Who;
  solo: number | null;
  focus: number | null;
  look: Look | null;
  slots: number[];
  route: ScreenProps["route"];
  go: ScreenProps["go"];
  onClose: () => void;
  onPerson: (p: number) => void;
  onFolder: (f: number) => void;
}) {
  const ref =
    inspect.kind === "file"
      ? inspect.rank
      : inspect.kind === "folder"
        ? inspect.folder
        : inspect.person;
  const key = `${inspect.kind}:${ref}@${Math.round(at)}`;
  const keep = `${inspect.kind}:${ref}`;
  const file = useAnswer<FileAnswer>(
    inspect.kind === "file" ? key : null,
    () => client.ask("file", { rank: ref, at }),
    60,
    keep,
  );
  const folder = useAnswer<FolderAnswer>(
    inspect.kind === "folder" ? key : null,
    () => client.ask("folder", { folder: ref, at }),
    60,
    keep,
  );
  const person = useAnswer<PersonFacts>(
    inspect.kind === "person" ? key : null,
    () => client.ask("person", { person: ref, at }),
    60,
    keep,
  );
  const yearFrom = Math.floor((range ? range[0] : at - 365 * DAY) / DAY);
  const yearTo = Math.floor(at / DAY);
  if (inspect.kind === "file")
    return (
      <FilePanel
        facts={file}
        at={at}
        range={range}
        who={who}
        onClose={onClose}
        onPerson={onPerson}
        onCode={() => file && go(codeLink(route, file.path))}
        onCommits={() =>
          file &&
          go({ screen: "commits", ...NO_DRILL, window: "all", under: file.path, file: undefined })
        }
        onMap={() => file && go({ screen: "code", code: file.path })}
      />
    );
  if (inspect.kind === "folder")
    return (
      <FolderPanel
        facts={folder as FolderFacts | null}
        at={at}
        who={who}
        onClose={onClose}
        onPerson={onPerson}
        focused={focus === inspect.folder}
        onFocus={() =>
          focus === inspect.folder ? go({ folder: undefined }, true) : onFolder(inspect.folder)
        }
        onMap={() => folder && go({ screen: "code", code: folder.path ? `${folder.path}/` : "/" })}
        onCommits={() =>
          folder &&
          go({
            screen: "commits",
            ...NO_DRILL,
            window: "all",
            under: folder.path ? `${folder.path}/` : undefined,
            since: yearFrom,
            until: yearTo,
            file: undefined,
          })
        }
      />
    );
  const k = slots.indexOf(inspect.person);
  const w = who(inspect.person);
  return (
    <PersonPanel
      facts={person}
      at={at}
      who={w}
      colour={k >= 0 && look ? (look.css.slots[k] ?? null) : null}
      solo={solo === inspect.person}
      onClose={onClose}
      onSolo={onClose}
      onPeople={route.who === undefined ? null : () => go({ screen: "people", id: route.who })}
      onFolder={onFolder}
    />
  );
}
