import { useMemo, useState, type ReactNode } from "react";
import { atlasOf, DAY_SECONDS } from "@commitscape/data/universe";
import { reportSource } from "@commitscape/data";
import type { Gallery } from "../../gallery/story";
import { terrainRows } from "../../gallery/atlas";
import { SourceContext } from "../data";
import { PageBar } from "../ds/frame/PageBar";
import { PageBarContext } from "../pageBar";
import { TERRAIN } from "../words";
import { TerrainPage, type TerrainView } from "./Page";
import { LocalTerrain } from "./source";

const sample = (copies: number, aspect: number) => {
  const { atlas, names } = atlasOf(terrainRows(copies));
  return new LocalTerrain(atlas, names.names, aspect);
};

const report = reportSource(
  {
    meta: {
      name: "northwind/northwind",
      windows: ["30d", "90d", "1y", "all"],
      window: "1y",
      anchor: 0,
      history: "full",
      lines: "full",
      avatars: false,
    },
    data: {},
  },
  "terrain-sample",
);

function Framed({ children }: { children: ReactNode }) {
  const [tabs, setTabs] = useState<HTMLElement | null>(null);
  const [actions, setActions] = useState<HTMLElement | null>(null);
  const slots = useMemo(() => ({ tabs, actions }), [tabs, actions]);
  return (
    <SourceContext value={report}>
      <div className="flex h-full flex-col overflow-hidden">
        <PageBar
          title={TERRAIN}
          tabs={<div ref={setTabs} className="contents" />}
          actions={<span ref={setActions} className="contents" />}
        />
        <PageBarContext value={slots}>{children}</PageBarContext>
      </div>
    </SourceContext>
  );
}

function Sample({
  copies = 1,
  aspect = 1.05,
  start = {},
}: {
  copies?: number;
  aspect?: number;
  start?: Partial<TerrainView>;
}) {
  const source = useMemo(() => sample(copies, aspect), [copies, aspect]);
  const newest = source.ground.newest;
  const [view, setView] = useState<TerrainView>({
    by: "changes",
    from: newest - 365 * DAY_SECONDS,
    to: newest,
    folder: null,
    path: null,
    ...start,
  });
  return (
    <Framed>
      <TerrainPage
        source={source}
        name="northwind"
        view={view}
        you={0}
        readerId={1}
        asked={{ window: "1y" }}
        onView={(next) => setView((v) => ({ ...v, ...next }))}
        onWindow={(from, to) => setView((v) => ({ ...v, from, to }))}
        onOpenFile={() => undefined}
        onOpenFolder={() => undefined}
        onHistory={() => undefined}
        onStage={(api) => {
          window.__STATS__ = api.stats;
        }}
      />
    </Framed>
  );
}

const DESK = { width: 1200, height: 984 };
const PHONE = { width: 390, height: 844 };

export default {
  title: "Terrain",
  stories: [
    { name: "From afar, by changes", ...DESK, node: <Sample /> },
    { name: "From afar, by main owner", ...DESK, node: <Sample start={{ by: "owner" }} /> },
    { name: "From afar, by age", ...DESK, node: <Sample start={{ by: "age" }} /> },
    { name: "From afar, by language", ...DESK, node: <Sample start={{ by: "language" }} /> },
    { name: "Inside an island", ...DESK, node: <Sample start={{ folder: "src/router" }} /> },
    {
      name: "A file chosen",
      ...DESK,
      node: <Sample start={{ folder: "src/router", path: "src/router/loaders/loaders.ts" }} />,
    },
    {
      name: "A folder its owner left",
      ...DESK,
      node: <Sample start={{ by: "owner", folder: "src/server/auth" }} />,
    },
    {
      name: "Inside an island, by main owner",
      ...DESK,
      node: <Sample start={{ by: "owner", folder: "src/server" }} />,
    },
    { name: "Phone", ...PHONE, node: <Sample aspect={0.62} /> },
    {
      name: "Phone, a file chosen",
      ...PHONE,
      node: (
        <Sample
          aspect={0.62}
          start={{ folder: "src/router", path: "src/router/loaders/loaders.ts" }}
        />
      ),
    },
    { name: "Replaying the history", ...DESK, press: ["Replay"], node: <Sample /> },
    { name: "Twenty thousand files", ...DESK, node: <Sample copies={8} /> },
  ],
} satisfies Gallery;
