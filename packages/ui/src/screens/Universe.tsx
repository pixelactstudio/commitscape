import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { ArrowLeft, FolderTree, RotateCcw } from "lucide-react";
import { OVERVIEW_TOP, type Overview, type Risk } from "@commitscape/data";
import { WEEK_SECONDS } from "@commitscape/data/universe";
import { codeLink } from "../code/address";
import { useLazyData, useSource } from "../data";
import { grouped } from "../format";
import { Nothing } from "../motion/Nothing";
import { riskAsked } from "../route";
import { Button, Meter } from "../sheet";
import { useIsYou, useRepo } from "../story/context";
import { pickMoments } from "../story/moments";
import { monthWords } from "../story/time";
import { useAnswer } from "../universe/answer";
import { useAtlas, type AtlasClient } from "../universe/client";
import { Clock, SPEEDS, type Speed } from "../universe/clock";
import { Feed } from "../universe/feed";
import { FileCard } from "../universe/FileCard";
import { FrameRequester } from "../universe/frames";
import { Islands, IslandsSkeleton, type Focus } from "../universe/Islands";
import { ColourBy, Figure, FolderSide, KeyBlock, KeySkeleton, OneHolder } from "../universe/Key";
import { LENSES, type LensName } from "../universe/lenses";
import {
  biggestDrop,
  countRows,
  keyOf,
  lifeByMonth,
  monthAt,
  monthsOf,
  rowOf,
  standing,
} from "../universe/model";
import { usePaint } from "../universe/palette";
import type { FileAnswer, FrameAnswer, Summary } from "../universe/protocol";
import { Replay, ReplaySkeleton } from "../universe/Replay";
import type { ScreenProps } from "./props";

const DAY = 86_400;

function Layout({ map, side, replay }: { map: ReactNode; side: ReactNode; replay: ReactNode }) {
  return (
    <div className="flex flex-col md:h-(--main-height) md:min-h-160">
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <div className="relative h-[60vh] min-h-80 bg-(--color-bg-panel) md:h-auto md:min-w-0 md:flex-1">
          {map}
        </div>
        <aside
          aria-label="Key"
          className="flex w-full shrink-0 flex-col gap-4.5 overflow-y-auto border-rule bg-canvas px-5 pt-5 pb-4.5 max-md:border-t md:w-74 md:border-s"
        >
          {side}
        </aside>
      </div>
      <div className="border-t border-rule bg-canvas">{replay}</div>
    </div>
  );
}

/** The Universe while its history loads: grey islands, the key and the replay where they will be, and how far the reading has got. */
export function UniverseSkeleton({ name, read = false }: { name?: string; read?: boolean }) {
  const words = read
    ? `Laying out every file ${name ?? "the repository"} ever had`
    : "Reading every commit on the default branch";
  return (
    <Layout
      map={
        <>
          <IslandsSkeleton />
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
      side={<KeySkeleton />}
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

/** The repository's history as an island map: every file the default branch ever had is one hex at a place it keeps for the whole history, each top-level folder an island, coloured by who holds it, its Role, how long since it changed or its language, and replayed month by month along a timeline of the repository's Moments. */
export function UniverseScreen(props: ScreenProps) {
  const source = useSource();
  const [attempt, setAttempt] = useState(0);
  if (!source.atlas)
    return (
      <Message
        title="No history to replay here"
        words="The Universe replays the commits the Site keeps for the repositories it builds. This Report does not carry them; Code shows its files at HEAD."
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
  return (
    <Loaded key={attempt} url={source.atlas} retry={() => setAttempt((a) => a + 1)} {...props} />
  );
}

function Loaded({ url, retry, ...props }: ScreenProps & { url: string; retry: () => void }) {
  const atlas = useAtlas(url);
  const repo = useRepo();
  if (atlas.phase === "loading") return <UniverseSkeleton name={repo?.name} read={atlas.read} />;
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
  return <Atlas {...props} summary={atlas.summary} client={atlas.client} />;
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

function listed(words: readonly string[]): string {
  return words.length <= 1
    ? (words[0] ?? "")
    : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

function Atlas({
  route,
  go,
  summary,
  client,
}: ScreenProps & { summary: Summary; client: AtlasClient }) {
  const first = summary.origin;
  const last = summary.newest;
  const reduced = useMedia("(prefers-reduced-motion: reduce)");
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
  useEffect(() => {
    let shown = 0;
    return clock.listen(() => {
      const c = clock.state.current;
      setPlaying(c.playing);
      const now = performance.now();
      if (!c.playing || now - shown > 80) {
        shown = now;
        setAt(c.at);
      }
    });
  }, [clock]);

  const isYou = useIsYou();
  const people = useMemo(
    () => Array.from(summary.people.id.keys()).filter((p) => summary.people.bot[p] !== 1),
    [summary],
  );
  const you = useMemo(() => {
    const i = people.find((p) =>
      isYou({ id: summary.people.id[p] as number, login: summary.people.logins[p] ?? null }),
    );
    return i ?? null;
  }, [people, summary, isYou]);
  const solo = people.length === 1 ? (people[0] as number) : null;

  const [frame, setFrame] = useState<FrameAnswer | null>(null);
  const [frames] = useState(
    () => new FrameRequester(client, clock, new Feed<FrameAnswer | null>(null), first, setFrame),
  );
  useEffect(() => frames.start(), [frames]);
  useEffect(
    () => frames.set({ from: first - 1, to: null, solo: null, presence: { you } }),
    [frames, first, you],
  );

  const lens: LensName =
    LENSES.find((l) => l.value === route.lens)?.value ?? (solo !== null ? "stale" : "holder");
  const def = useMemo(() => keyOf(lens, summary.languages), [lens, summary.languages]);
  const paint = usePaint(def.rows.map((r) => r.colour));
  const week = (at - first) / WEEK_SECONDS;
  const row = useCallback(
    (rank: number) => rowOf(lens, rank, summary, frame, week, summary.languages.length),
    [lens, summary, frame, week],
  );

  const folderIndex = useAnswer<number>(route.folder ? `folder:${route.folder}` : null, () =>
    client.ask("lookup", { kind: "folder", path: route.folder ?? "" }),
  );
  const focus = useMemo<Focus | null>(() => {
    if (!route.folder || folderIndex === null || folderIndex < 0) return null;
    const from = summary.folders.from[folderIndex] as number;
    const to = summary.folders.to[folderIndex] as number;
    if (from < 0 || to <= from) return null;
    const path = route.folder.replace(/^\/+|\/+$/g, "");
    return { folder: folderIndex, path, name: path.split("/").pop() ?? path, from, to };
  }, [route.folder, folderIndex, summary]);
  const from = focus?.from ?? 0;
  const to = focus?.to ?? summary.count;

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
  const monthWeeks: [number, number] | null = playing
    ? [
        ((starts[month] as number) - first) / WEEK_SECONDS,
        ((starts[month + 1] ?? last + 1) - first) / WEEK_SECONDS,
      ]
    : null;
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
  const litIn = useMemo(() => {
    if (only === null) return [];
    const found = summary.regions
      .filter((r) => r.island && r.to > from && r.from < to)
      .map((r) => {
        let n = 0;
        for (let i = Math.max(r.from, from); i < Math.min(r.to, to); i++)
          if (standing(summary, i, week) && row(i) === only) n++;
        return { name: r.name, n };
      })
      .filter((r) => r.n > 0)
      .sort((a, b) => b.n - a.n);
    return found.length > 3
      ? [...found.slice(0, 3).map((r) => r.name), `${found.length - 3} more`]
      : found.map((r) => r.name);
  }, [only, summary, from, to, week, row]);
  const litWhat =
    only === null
      ? ""
      : lens === "language"
        ? `in ${only < summary.languages.length && only < 4 ? summary.languages[only] : "the other languages"}`
        : (LIT[lens][only] ?? "");

  const [hover, setHover] = useState<{ rank: number; x: number; y: number } | null>(null);
  const file = useAnswer<FileAnswer>(
    hover ? `f${hover.rank}@${Math.round(week)}` : null,
    () => client.ask("file", { rank: hover?.rank ?? 0, at: clock.at }),
    40,
    hover ? `f${hover.rank}` : undefined,
  );
  const mapBox = useRef<HTMLDivElement>(null);
  const [mapSize, setMapSize] = useState({ w: 800, h: 600 });
  useEffect(() => {
    const el = mapBox.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setMapSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const risk = useLazyData<Risk>("/api/risk", riskAsked({}, { window: "all" }));
  const hotRank = useMemo(
    () => new Map((risk.data?.hotspots ?? []).map((h, i) => [h.path, i + 1])),
    [risk.data],
  );
  const history = useLazyData<Overview>("/api/overview", { window: "all", top: OVERVIEW_TOP });
  const moments = useMemo(() => {
    const name = you !== null ? summary.people.names[you] : null;
    return pickMoments(history.data?.timeline ?? [], 8)
      .filter((m) => m.time <= last)
      .sort((a, b) => a.time - b.time)
      .map((m) =>
        name && m.title === `${name} joins`
          ? { ...m, title: "You join" }
          : name && m.title === `${name} leaves`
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

  const openFolder = useCallback(
    (folder: number | null) => {
      setHover(null);
      if (folder === null) {
        go({ folder: undefined }, true);
        return;
      }
      void client
        .ask("path", { kind: "folder", ref: folder })
        .then((path) => go({ folder: path || undefined }, true));
    },
    [client, go],
  );
  const openFile = useCallback(
    (rank: number) => {
      void client
        .ask("path", { kind: "file", ref: rank })
        .then((path) => go(codeLink(route, path)));
    },
    [client, go, route],
  );

  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest("input, textarea, select, [role=radiogroup], [role=slider]")) return;
    if (e.key === " " && !target.closest("button, a")) {
      e.preventDefault();
      play();
    } else if (e.key === "Escape" && (only !== null || focus)) {
      e.preventDefault();
      if (only !== null) setPicked(null);
      else go({ folder: undefined }, true);
    }
  };

  const holderOf = (f: FileAnswer) => {
    const p = f.ever[0]?.person;
    if (p === undefined) return null;
    const name = summary.people.names[p] ?? "Someone";
    const login = summary.people.logins[p] ?? null;
    return { name, login, you: p === you };
  };
  const card = (() => {
    if (!hover || !file || file.rank !== hover.rank) return null;
    const { w, h } = mapSize;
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
  })();

  const riskKey = focus ? `${focus.path}/` : null;
  const owners = risk.data?.folders.find((f) => f.folder === riskKey) ?? null;
  const inside = (risk.data?.folders ?? [])
    .filter((f) => riskKey !== null && f.parent === riskKey)
    .sort((a, b) => b.commits - a.commits);
  const when = today ? "today" : `in ${monthWords(at)}`;

  const side = (
    <>
      <ColourBy
        lens={lens}
        onLens={(l) =>
          go({ lens: l === (solo !== null ? "stale" : "holder") ? undefined : l }, true)
        }
      />
      {focus ? (
        <FolderSide
          name={focus.name}
          alive={alive}
          ever={ever}
          when={when}
          lens={lens}
          def={def}
          counts={counts}
          owners={owners}
          hotspots={
            risk.data && riskKey !== null
              ? risk.data.hotspots.filter((h) => h.path.startsWith(riskKey)).length
              : null
          }
          inside={inside}
          islands={risk.data?.islands ?? []}
          isYou={isYou}
          onRisk={() => go({ screen: "risk", folder: undefined, lens: undefined, at: undefined })}
        />
      ) : (
        <>
          <Figure
            value={alive}
            unit={today && !playing ? "files today" : `files in ${monthWords(at)}`}
            sub={
              playing
                ? `${grouped(life.arrived[month] ?? 0)} arrived and ${grouped(life.deleted[month] ?? 0)} were deleted this month`
                : `${grouped(ever)} ever, ${grouped(ever - alive)} since deleted`
            }
          />
          {solo !== null && (
            <OneHolder
              name={summary.people.names[solo] ?? "Someone"}
              login={summary.people.logins[solo] ?? null}
              you={solo === you}
              files={alive}
            />
          )}
          <span aria-hidden className="h-px shrink-0 bg-rule" />
          <KeyBlock
            def={def}
            counts={counts}
            only={only}
            onOnly={(k) => setPicked(k === null ? null : { lens, row: k })}
            lit={`Lit: the ${grouped(counts[only ?? 0] ?? 0)} files ${litWhat}${litIn.length ? `, in ${listed(litIn)}` : ""}`}
          />
        </>
      )}
    </>
  );

  return (
    <section
      aria-label="The Universe: every file the default branch ever had, as islands, over time"
      onKeyDown={onKey}
    >
      <Layout
        map={
          <div ref={mapBox} className="absolute inset-0">
            {paint && (
              <Islands
                summary={summary}
                week={week}
                row={row}
                paint={paint}
                month={monthWeeks}
                focus={focus}
                only={only}
                hovered={hover?.rank ?? null}
                playing={playing}
                onHover={(rank, x, y) =>
                  setHover((h) => (rank === null ? null : h?.rank === rank ? h : { rank, x, y }))
                }
                onOpen={openFile}
                onFolder={openFolder}
              />
            )}
            {focus && (
              <div className="absolute top-4 left-4">
                <Button icon={ArrowLeft} size="sm" onClick={() => openFolder(null)}>
                  All folders
                </Button>
              </div>
            )}
            {card}
          </div>
        }
        side={side}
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
