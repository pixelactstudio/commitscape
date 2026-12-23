import { useCallback, useMemo, useState } from "react";
import type { Params } from "@commitscape/data";
import { DAY_SECONDS } from "@commitscape/data/universe";
import { useSource } from "../data";
import { Notice } from "../ds/Notice";
import { useIsReader } from "../reader";
import { useTerrain } from "../terrain/client";
import type { Ground } from "../terrain/engine";
import { TerrainPage, type TerrainView } from "../terrain/Page";
import { COLOURINGS, type Colouring } from "../terrain/rows";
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

const NOWHERE = {
  onView: () => undefined,
  onWindow: () => undefined,
  onOpenFile: () => undefined,
  onOpenFolder: () => undefined,
  onHistory: () => undefined,
};

/** The Terrain before anything is known of it: the page in its final shape, the water without land. */
export function TerrainSkeleton() {
  return (
    <TerrainPage
      idle
      source={null}
      name=""
      view={{ by: "changes", from: 0, to: 0, folder: null, path: null }}
      you={-1}
      {...NOWHERE}
    />
  );
}

/** The files of a repository as land to walk into: an island a folder, a column a file, its height its lines, its colour what is chosen above. Address id `universe`. */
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

function youOf(ground: Ground, isYou: ReturnType<typeof useIsReader>): number {
  const p = ground.people;
  for (let i = 0; i < p.id.length; i++)
    if (isYou({ id: p.id[i] as number, login: p.logins[i] ?? null })) return i;
  return -1;
}

function Loaded({ url, route, go, meta, params }: ScreenProps & { url: string }) {
  const [attempt, setAttempt] = useState(0);
  const state = useTerrain(url, attempt);
  const data = useSource();
  const source = state.phase === "ready" ? state.source : null;
  const ground = source?.ground ?? null;
  const isYou = useIsReader();
  const you = useMemo(() => (ground ? youOf(ground, isYou) : -1), [ground, isYou]);
  const range = rangeOf(params, ground ? Math.min(meta.anchor, ground.newest) : meta.anchor, ground?.origin ?? 0);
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
      if (!ground) return;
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
  if (state.phase === "failed")
    return (
      <Notice
        kind="failed"
        action={{ label: "Try again", onClick: () => setAttempt((a) => a + 1) }}
      >
        {TERRAIN} could not be drawn. {state.message}
      </Notice>
    );
  if (ground?.files === 0)
    return (
      <Notice kind="old">The default branch holds no files, so there is no land to draw.</Notice>
    );
  return (
    <TerrainPage
      source={source}
      waiting={state.phase === "waiting" ? state.message : undefined}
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
