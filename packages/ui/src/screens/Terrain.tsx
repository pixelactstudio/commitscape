import { useCallback, useMemo, useState } from "react";
import type { Params } from "@commitscape/data";
import { DAY_SECONDS } from "@commitscape/data/universe";
import { useSource } from "../data";
import { Notice } from "../ds/Notice";
import { NotReadYet } from "../ds/NotReadYet";
import { useIsReader } from "../reader";
import { useTerrain } from "../terrain/client";
import type { Ground } from "../terrain/engine";
import { TerrainPage, type TerrainView } from "../terrain/Page";
import { COLOURINGS, type Colouring } from "../terrain/paint";
import type { TerrainSource } from "../terrain/source";
import * as to from "../to";
import { TERRAIN } from "../words";
import { openers, type ScreenProps } from "./props";

const OLD_LENSES: Record<string, Colouring> = { holder: "owner", stale: "age" };

const SPAN_DAYS: Record<string, number> = { "30d": 30, "90d": 90, "1y": 365 };

/** The Window a Terrain shows, in seconds: after `from`, up to and with `to`. */
export function rangeOf(
  params: Params,
  anchor: number,
  origin: number,
): { from: number; to: number } {
  const from = params.from;
  const until = params.to;
  if (typeof from === "number" && typeof until === "number") return { from: from - 1, to: until };
  const days = SPAN_DAYS[String(params.window ?? "all")];
  return days
    ? { from: anchor - days * DAY_SECONDS, to: anchor }
    : { from: origin - 1, to: anchor };
}

function Kept({ note }: { note?: string }) {
  return (
    <div
      aria-busy="true"
      aria-label={note ?? `${TERRAIN} is loading`}
      className="flex min-h-[560px] w-full"
      style={{ height: "calc(100dvh - 4.375rem)" }}
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="relative min-h-0 flex-1">
          <div className="absolute top-[22px] left-6 flex flex-col gap-2">
            <span className="h-6.5 w-80 rounded-sm bg-surface-sunken" />
            <span className="h-5 w-[26rem] max-w-[70vw] rounded-sm bg-surface-sunken" />
          </div>
          <div className="absolute inset-x-6 top-24 bottom-4 flex flex-col items-center justify-center gap-4">
            <NotReadYet shape="land" className="w-full max-w-[40rem]" />
            {note && (
              <p role="status" className="type-body-14 text-center text-secondary">
                {note}
              </p>
            )}
          </div>
        </div>
        <div className="flex h-10 items-center border-t border-line-subtle px-6">
          <span className="h-2.5 w-80 rounded-sm bg-surface-sunken" />
        </div>
        <div className="h-[102px] border-t border-line-default px-6 pt-[19px]">
          <span className="block h-[46px] w-full rounded-sm bg-surface-sunken" />
        </div>
      </div>
    </div>
  );
}

/** The Terrain while its history loads: the page in its final shape, the land not yet drawn. */
export function TerrainSkeleton() {
  return <Kept />;
}

/** Every file the repository ever had as land: an island a folder, a column a file, its height its lines, its colour what is chosen above. Address id `universe`. */
export function TerrainScreen(props: ScreenProps) {
  const source = useSource();
  if (!source.atlas)
    return (
      <Notice
        kind="partial"
        action={{
          label: "Open the code",
          onClick: () => props.go(to.routeTo(props.route, to.folder(""))),
        }}
      >
        {TERRAIN} draws the files of the history the Site keeps. This Report was written without it.
      </Notice>
    );
  return <Loaded url={source.atlas} {...props} />;
}

const aspectNow = () =>
  typeof window === "undefined"
    ? 1.45
    : window.innerWidth < 640
      ? Math.max(0.5, (window.innerWidth - 24) / Math.max(200, window.innerHeight - 300))
      : Math.max(
          0.8,
          (window.innerWidth - 232 - 16 - 340 - 48) /
            Math.max(300, window.innerHeight - 70 - 142 - 104),
        );

function Loaded({ url, ...props }: ScreenProps & { url: string }) {
  const [attempt, setAttempt] = useState(0);
  const state = useTerrain(url, aspectNow(), attempt);
  if (state.phase === "loading") return <TerrainSkeleton />;
  if (state.phase === "waiting") return <Kept note={state.message} />;
  if (state.phase === "failed")
    return (
      <Notice
        kind="failed"
        action={{ label: "Try again", onClick: () => setAttempt((a) => a + 1) }}
      >
        {TERRAIN} could not be drawn. {state.message}
      </Notice>
    );
  if (state.source.ground.count === 0)
    return (
      <Notice kind="old">
        The default branch has no commit that changes a file, so there is no land to draw.
      </Notice>
    );
  return <Ready {...props} source={state.source} />;
}

function youOf(ground: Ground, isYou: ReturnType<typeof useIsReader>): number {
  const p = ground.people;
  for (let i = 0; i < p.id.length; i++)
    if (isYou({ id: p.id[i] as number, login: p.logins[i] ?? null })) return i;
  return -1;
}

function Ready({ route, go, meta, params, source }: ScreenProps & { source: TerrainSource }) {
  const data = useSource();
  const ground = source.ground;
  const isYou = useIsReader();
  const you = useMemo(() => youOf(ground, isYou), [ground, isYou]);
  const range = rangeOf(params, Math.min(meta.anchor, ground.newest), ground.origin);
  const lens = route.lens ?? "";
  const by: Colouring = (COLOURINGS as readonly string[]).includes(lens)
    ? (lens as Colouring)
    : (OLD_LENSES[lens] ?? "changes");
  const view: TerrainView = {
    by,
    from: range.from,
    to: range.to,
    folder: route.folder ? route.folder.replace(/^\/+|\/+$/g, "") : null,
    path: route.path ?? null,
  };
  const open = useMemo(() => openers(go, route), [go, route]);
  const onView = useCallback(
    (next: Partial<TerrainView>) => {
      const change: Parameters<typeof go>[0] = {};
      if ("by" in next) change.lens = next.by === "changes" ? undefined : next.by;
      if ("folder" in next) change.folder = next.folder ? `${next.folder}/` : undefined;
      if ("path" in next) change.path = next.path ?? undefined;
      go(change, !("folder" in next) && !("path" in next));
    },
    [go],
  );
  const onWindow = useCallback(
    (from: number, until: number) => {
      const day = (t: number) => Math.floor(t / DAY_SECONDS) * DAY_SECONDS;
      if (
        from < ground.origin &&
        until >= ground.newest - DAY_SECONDS &&
        meta.windows.includes("all")
      ) {
        go({ window: "all", from: undefined, to: undefined }, true);
        return;
      }
      if (data.ranges) {
        go({ window: undefined, from: day(from + 1), to: day(until) + DAY_SECONDS - 1 }, true);
        return;
      }
      const days = (until - from) / DAY_SECONDS;
      const nearest = meta.windows
        .filter((w) => SPAN_DAYS[w])
        .sort((a, b) => Math.abs(SPAN_DAYS[a]! - days) - Math.abs(SPAN_DAYS[b]! - days))[0];
      go({ window: nearest ?? "all", from: undefined, to: undefined }, true);
    },
    [go, ground, meta.windows, data.ranges],
  );
  return (
    <TerrainPage
      source={source}
      name={meta.name.split("/").pop() ?? meta.name}
      view={view}
      you={you}
      onView={onView}
      onWindow={onWindow}
      onOpenFile={open.file}
      onOpenFolder={open.folder}
      onHistory={(path) => go(to.routeTo(route, to.under(path)))}
    />
  );
}
