import { useQueries } from "@tanstack/react-query";
import { MousePointerClick, UserRound } from "lucide-react";
import type {
  HeldArea,
  MapBlock,
  MapLevel,
  Params,
  People,
  PersonRef,
  Presence as PresenceWord,
  Risk,
  RiskPerson,
} from "@commitscape/data";
import { dataQuery, useLazyData, useSource } from "../data";
import { compact, grouped, many } from "../format";
import {
  Badge,
  Col,
  cx,
  fill,
  ink,
  Kv,
  Legend,
  Meter,
  MoreLink,
  RuleV,
  Section,
  SecHead,
  SectionState,
  Skel,
  SkelRows,
  Swatch,
  Th,
  tint,
  useChartWidth,
} from "../sheet";
import { Donut } from "../charts/Donut";
import { Tooltip } from "../charts/Tip";
import { useTip } from "../charts/tip";
import { useIsYou } from "../story/context";
import { pct, squarify, type Rect } from "./model";
import { LeaveTogether } from "./LeaveTogether";
import { AreaName, FileName, Who, type Open } from "./parts";

const WORDS: Record<PresenceWord, string> = { active: "Active", quiet: "Quiet", gone: "Gone" };

const LEAVERS = 6;

type Cell = {
  path: string;
  name: string;
  lines: number;
  files: number;
  hotspots: number;
  owner: PersonRef | null;
  state: PresenceWord | null;
  file: boolean;
};

type Group = { area: HeldArea; cells: Cell[] | null; file: boolean };

const MAP_H = 460;
const HEAD = 22;

const nameOf = (path: string) => path.replace(/\/$/, "").split("/").at(-1) ?? path;

const heldOf = (risk: Risk): HeldArea[] | undefined => (risk as Partial<Pick<Risk, "areas">>).areas;

const parentOf = (path: string) => {
  const p = path.replace(/\/$/, "");
  const i = p.lastIndexOf("/");
  return i < 0 ? "" : p.slice(0, i + 1);
};

const cellOf = (b: MapBlock): Cell => ({
  path: b.path,
  name: b.name,
  lines: b.lines,
  files: b.files,
  hotspots: b.hotspots,
  owner: b.owner,
  state: b.owner_state,
  file: b.file,
});

const areaOf = (b: {
  path: string;
  lines: number;
  owner: PersonRef | null;
  owner_state: PresenceWord | null;
}): HeldArea => ({
  folder: b.path,
  lines: b.lines,
  owner: b.owner,
  owner_lines: 0,
  state: b.owner_state,
});

const insideOf = (level: MapLevel): MapBlock[] => {
  const blocks = level.children.filter((b) => b.lines > 0);
  const folders = blocks.filter((b) => !b.file);
  return folders.length > 0 ? folders : blocks;
};

type Groups = { groups: Group[] | null | string; self: Group | null; moving: boolean };

function useGroups(asked: Params, risk: Risk, at: string | undefined): Groups {
  const source = useSource();
  const window = { window: asked.window, from: asked.from, to: asked.to };
  const held = at === undefined ? heldOf(risk) : undefined;
  const level = useLazyData<MapLevel>(
    held ? null : "/api/map",
    at === undefined ? window : { ...window, path: at },
  );
  const up = at === undefined ? "" : parentOf(at);
  const parent = useLazyData<MapLevel>(
    at === undefined ? null : "/api/map",
    up ? { ...window, path: up } : window,
  );
  const blocks = level.data ? insideOf(level.data) : null;
  const shown: Group[] | null = held
    ? held.map((area) => ({ area, cells: null, file: false }))
    : blocks
      ? blocks.map((b) => ({ area: areaOf(b), cells: null, file: b.file }))
      : null;
  const inside = useQueries({
    queries: (shown ?? [])
      .filter((g) => !g.file)
      .map((g) => dataQuery<MapLevel>(source, "/api/map", { ...window, path: g.area.folder })),
  });
  if (!held && level.error) return { groups: level.error, self: null, moving: false };
  if (!shown) return { groups: null, self: null, moving: level.stale };
  const folders = shown.filter((g) => !g.file);
  const groups = shown.map((g) => {
    if (g.file) return { ...g, cells: [] };
    const answer = inside[folders.indexOf(g)]?.data;
    return {
      ...g,
      cells: answer?.data ? insideOf(answer.data).map(cellOf) : answer ? [] : null,
    };
  });
  const block = parent.data?.children.find((b) => b.path === at);
  const self: Group | null =
    at === undefined || !blocks
      ? null
      : {
          area:
            heldOf(risk)?.find((a) => a.folder === at) ??
            (block
              ? areaOf(block)
              : {
                  folder: at,
                  lines: blocks.reduce((t, b) => t + b.lines, 0),
                  owner: null,
                  owner_lines: 0,
                  state: null,
                }),
          cells: blocks.map(cellOf),
          file: false,
        };
  return { groups, self: level.stale ? null : self, moving: level.stale };
}

function IslandTag() {
  return (
    <span
      className="inline-flex h-[18px] shrink-0 items-center rounded-full px-1.5 text-[10.5px] leading-none font-medium"
      style={{ background: "var(--color-bg-page)", color: ink("active") }}
    >
      Island
    </span>
  );
}

function CellBox({
  cell,
  rect,
  island,
  onPick,
  group,
}: {
  cell: Cell;
  rect: Rect;
  island: boolean;
  onPick: () => void;
  group: string;
}) {
  const isYou = useIsYou();
  const tip = useTip()(
    <Tooltip
      title={
        <span>
          <span className="text-ink-3">{nameOf(group)} / </span>
          {cell.name}
        </span>
      }
      rows={[
        { label: "Lines", value: grouped(cell.lines), shape: "none" },
        { label: "Files", value: grouped(cell.files), shape: "none" },
        ...(cell.owner
          ? [
              {
                label: "Changed most by",
                value: isYou(cell.owner) ? "You" : cell.owner.name,
                tone: cell.state ?? ("nobody" as const),
                shape: "dot" as const,
              },
            ]
          : []),
        ...(cell.hotspots > 0
          ? [{ label: "Hotspots", value: grouped(cell.hotspots), shape: "none" as const }]
          : []),
      ]}
      hint={cell.file ? `Click to open ${cell.name} in Code` : `Click to go into ${cell.name}`}
    />,
  );
  if (rect.w < 4 || rect.h < 4) return null;
  const roomy = rect.w >= 46 && rect.h >= 34;
  const long = cell.name.length * 6.6 > rect.w - 12;
  return (
    <div
      onClick={onPick}
      onMouseMove={tip.onMouseMove}
      onMouseLeave={tip.onMouseLeave}
      className={cx(
        "absolute flex cursor-pointer flex-col overflow-hidden px-1.5 pt-1 pb-1 transition-[filter] hover:brightness-[0.96]",
        rect.w >= 12 && rect.h >= 12 ? "rounded-[5px]" : "rounded-[2px]",
        !cell.state && roomy && "border border-dashed border-rule-strong",
      )}
      style={{
        left: rect.x + 1,
        top: rect.y + 1,
        width: Math.max(0, rect.w - 2),
        height: Math.max(0, rect.h - 2),
        background: cell.state ? tint(cell.state) : roomy ? "var(--color-bg-page)" : "var(--track)",
      }}
    >
      {roomy && (
        <>
          <span
            className={cx("truncate font-medium text-ink", long ? "text-[10.5px]" : "text-[12px]")}
          >
            {cell.name}
          </span>
          <span className="text-[11px] leading-[14px] text-ink-3 tabular-nums">
            {compact(cell.lines)}
          </span>
        </>
      )}
      {island && rect.w >= 64 && rect.h >= 48 && (
        <span className="mt-auto flex justify-end">
          <IslandTag />
        </span>
      )}
    </div>
  );
}

function GroupBox({
  group,
  rect,
  risk,
  onPick,
}: {
  group: Group;
  rect: Rect;
  risk: Risk;
  onPick: (path: string, file: boolean) => void;
}) {
  const { area } = group;
  const bus = risk.folders.find((f) => f.folder === area.folder)?.bus_factor;
  const island = risk.islands.some((i) => i.folder === area.folder);
  const inner: Rect = { x: 3, y: HEAD, w: rect.w - 12, h: rect.h - 9 - HEAD };
  const whole: Cell = {
    path: area.folder,
    name: nameOf(area.folder),
    lines: area.lines,
    files: 0,
    hotspots: 0,
    owner: area.owner,
    state: area.state,
    file: group.file,
  };
  const cells = group.cells && group.cells.length > 0 ? group.cells : [whole];
  const laid = squarify(cells, (c) => c.lines, inner);
  const name = nameOf(area.folder);
  const wide = rect.w >= 150;
  return (
    <div
      className="absolute overflow-hidden rounded-lg bg-sunken"
      style={{ left: rect.x + 3, top: rect.y + 3, width: rect.w - 6, height: rect.h - 6 }}
    >
      <button
        type="button"
        onClick={() => onPick(area.folder, group.file)}
        aria-label={`${group.file ? "Open" : "Go into"} ${area.folder}: ${grouped(area.lines)} code lines${bus ? `, Bus Factor ${bus}` : ""}`}
        className="plain-button focus-ring absolute inset-x-0 top-0 flex h-[22px] items-center gap-1.5 rounded-t-lg px-1.5 text-start hover:bg-hover"
      >
        <span className="min-w-0 truncate text-[12px] font-semibold text-ink">{name}</span>
        {island && wide && <IslandTag />}
        <span className="ms-auto shrink-0 text-[11px] text-ink-3 tabular-nums">
          {compact(area.lines)}
          {bus && wide ? ` · Bus Factor ${bus}` : ""}
        </span>
      </button>
      {laid.map((c) => (
        <CellBox
          key={c.item.path}
          cell={c.item}
          rect={c}
          group={area.folder}
          island={c.item.path !== area.folder && risk.islands.some((i) => i.folder === c.item.path)}
          onPick={() => onPick(c.item.path, c.item.file)}
        />
      ))}
    </div>
  );
}

function HeldMap({
  groups,
  risk,
  moving,
  onPick,
}: {
  groups: Group[];
  risk: Risk;
  moving: boolean;
  onPick: (path: string, file: boolean) => void;
}) {
  const [ref, width] = useChartWidth<HTMLDivElement>(640);
  const height = width < 480 ? 340 : MAP_H;
  const laid = squarify(groups, (g) => g.area.lines, { x: 0, y: 0, w: width, h: height });
  return (
    <div
      ref={ref}
      role="group"
      aria-label="Folders and their Areas by code lines, coloured by the Presence of their main owner. Pick a folder to go into it."
      aria-busy={moving || undefined}
      className={cx(
        "relative -m-[3px] w-[calc(100%+6px)] transition-opacity duration-(--duration-instant)",
        moving && "opacity-60",
      )}
      style={{ height: height + 6 }}
    >
      {laid.map((g) => (
        <GroupBox key={g.item.area.folder} group={g.item} rect={g} risk={risk} onPick={onPick} />
      ))}
    </div>
  );
}

const firstName = (p: PersonRef) => p.name.split(" ")[0] ?? p.name;

function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

function Hint({ children }: { children: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 t-small text-ink-3">
      <MousePointerClick size={14} aria-hidden />
      {children}
    </span>
  );
}

function AllPanel({
  name,
  risk,
  groups,
  solo,
  onHeld,
}: {
  name: string;
  risk: Risk;
  groups: Group[];
  solo: boolean;
  onHeld: (folder: string) => void;
}) {
  const isYou = useIsYou();
  const k = risk.summary.knowledge;
  const away = k.quiet + k.gone + k.nobody;
  const root = risk.folders.find((f) => f.folder === "");
  const bus = root?.bus_factor ?? null;
  const holders = root ? root.owners.slice(0, bus ?? 0).map((o) => o.person) : [];
  const busAux = solo ? "you" : joinNames(holders.map((p) => (isYou(p) ? "You" : firstName(p))));
  const shown = new Set(
    groups.flatMap((g) => [g.area.folder, ...(g.cells ?? []).map((c) => c.path)]),
  );
  const onMap = risk.islands.filter((i) => shown.has(i.folder)).length;
  const lone = groups.filter(
    (g) => risk.folders.find((f) => f.folder === g.area.folder)?.bus_factor === 1,
  );
  const cells = groups.flatMap((g) =>
    (g.cells && g.cells.length > 0
      ? g.cells
      : [
          {
            path: g.area.folder,
            name: nameOf(g.area.folder),
            lines: g.area.lines,
            files: 0,
            hotspots: 0,
            owner: g.area.owner,
            state: g.area.state,
            file: g.file,
          },
        ]
    ).map((c) => ({ c, group: g.area.folder })),
  );
  const without = cells
    .filter(({ c }) => c.state !== "active")
    .sort((a, b) => b.c.lines - a.c.lines)
    .slice(0, 5);
  return (
    <>
      <SecHead
        title={`All of ${name}`}
        sub={`${compact(k.lines)} code lines at HEAD, by the Presence of each line's main owner.`}
      />
      <Donut
        label={`${name}'s code lines by the Presence of their main owner`}
        size={136}
        thick={18}
        figure={solo ? pct(k.active_share) : pct(k.lines > 0 ? away / k.lines : 0)}
        unit={solo ? "yours" : "no Active owner"}
        parts={[
          { label: solo ? "Active, you" : "Active", value: k.active, colour: fill("active") },
          { label: "Quiet", value: k.quiet, colour: fill("quiet") },
          { label: "Gone", value: k.gone, colour: fill("gone") },
          { label: "Nobody", value: k.nobody, colour: fill("nobody") },
        ]}
      />
      <div className="flex flex-col [&>*+*]:border-t [&>*+*]:border-rule">
        <Kv
          label="Bus Factor"
          value={bus === null ? "–" : grouped(bus)}
          aux={busAux || undefined}
        />
        <Kv
          label="Knowledge Islands"
          value={risk.summary.islands === 0 ? "None" : grouped(risk.summary.islands)}
          aux={
            solo
              ? "one holder is not an Island"
              : onMap > 0
                ? `${grouped(onMap)} shown on the map`
                : undefined
          }
        />
        {!solo && (
          <Kv
            label="Folders with one holder"
            value={grouped(lone.length)}
            aux={lone
              .slice(0, 4)
              .map((g) => nameOf(g.area.folder))
              .join(", ")}
          />
        )}
      </div>
      {solo ? (
        <p className="m-0 flex gap-2 rounded-lg bg-sunken p-3 t-small text-ink-2 text-pretty">
          <UserRound size={14} aria-hidden className="mt-0.5 shrink-0 text-ink-3" />A repository of
          one: every folder is yours, so there is no one to compare with. The map still shows where
          the code is.
        </p>
      ) : (
        without.length > 0 && (
          <div className="flex flex-col gap-1">
            <span className="t-small-m text-ink-2">Without an Active owner, largest first</span>
            <div className="flex flex-col">
              {without.map(({ c, group }) => (
                <button
                  key={c.path}
                  type="button"
                  onClick={() => onHeld(c.file ? group : c.path)}
                  className="plain-button row-hover flex h-[30px] items-center gap-2 rounded-md px-1 text-start"
                >
                  <Swatch tone={c.state ?? "nobody"} shape={c.state ? "square" : "dashed"} />
                  <span className="flex min-w-0 flex-1">
                    <AreaName folder={c.path} />
                  </span>
                  <span
                    className="max-w-[45%] shrink-0 truncate t-small"
                    style={{ color: c.state ? ink(c.state) : "var(--color-text-tertiary)" }}
                  >
                    {c.owner ? c.owner.name : "no main owner"}
                  </span>
                  <span className="w-10 text-end t-body-m text-ink tabular-nums">
                    {compact(c.lines)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )
      )}
      <Hint>Click a folder to go into it and see who holds it</Hint>
    </>
  );
}

function FolderPanel({
  name,
  group,
  risk,
  opens,
  onHeld,
}: {
  name: string;
  group: Group;
  risk: Risk;
  opens: Open;
  onHeld: (folder: string) => void;
}) {
  const isYou = useIsYou();
  const { area } = group;
  const folder = risk.folders.find((f) => f.folder === area.folder);
  const cells = [...(group.cells ?? [])].sort((a, b) => b.lines - a.lines);
  const files = cells.reduce((n, c) => n + (c.file ? 1 : c.files), 0);
  const folders = cells.filter((c) => !c.file).length;
  const hot = risk.hotspots.filter((h) => h.path.startsWith(area.folder));
  const hotCount = cells.length > 0 ? cells.reduce((n, c) => n + c.hotspots, 0) : hot.length;
  const islands = risk.islands.filter((i) => i.folder.startsWith(area.folder));
  const owners = folder?.owners.slice(0, 4) ?? [];
  return (
    <>
      <SecHead
        title={
          <span className="flex items-center gap-2">
            {nameOf(area.folder)}
            {folder && <Badge>Bus Factor {folder.bus_factor}</Badge>}
          </span>
        }
        sub={[
          `${compact(area.lines)} code lines`,
          files > 0 ? ` in ${many(files, "file", "files")}` : "",
          folders > 0 ? `, ${many(folders, "folder", "folders")}` : "",
        ].join("")}
        right={<MoreLink onClick={() => opens.folder(area.folder)}>Open in Code</MoreLink>}
      />
      {owners.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="t-small-m text-ink-2">Its commits in the Window, by person</span>
          <div className="flex flex-col">
            {owners.map((o) => (
              <div key={o.person.id} className="flex h-[30px] items-center gap-3">
                <span className="min-w-0 flex-1">
                  <Who p={o.person} onOpen={opens.person} />
                </span>
                <Meter value={o.share} tone={o.state} width={48} />
                <span className="w-9 text-end t-body-m text-ink tabular-nums">{pct(o.share)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="flex flex-col [&>*+*]:border-t [&>*+*]:border-rule">
        <Kv
          label="Hotspots"
          value={grouped(hotCount)}
          aux={
            hot.length > 0
              ? hot
                  .slice(0, 2)
                  .map((h) => nameOf(h.path))
                  .join(", ")
              : undefined
          }
        />
        <Kv
          label="Knowledge Island"
          value={islands[0] ? nameOf(islands[0].folder) : "None"}
          aux={
            islands[0]
              ? `${isYou(islands[0].owner.person) ? "You" : islands[0].owner.person.name} ${pct(islands[0].owner.share)}`
              : undefined
          }
        />
        {area.owner && (
          <Kv
            label="Main owner of its lines"
            value={isYou(area.owner) ? "You" : area.owner.name}
            aux={
              area.owner_lines > 0
                ? `${pct(area.owner_lines / Math.max(1, area.lines))}${area.state && area.state !== "active" ? `, ${WORDS[area.state]}` : ""}`
                : undefined
            }
          />
        )}
      </div>
      {group.cells === null ? (
        <SkelRows n={4} avatar={false} />
      ) : (
        cells.length > 0 && (
          <div className="flex flex-col gap-1">
            <span className="t-small-m text-ink-2">
              Its {folders > 0 ? "folders" : "files"}, by who changed each most
            </span>
            <div className="flex flex-col">
              {cells.slice(0, 6).map((c) => (
                <button
                  key={c.path}
                  type="button"
                  onClick={() => (c.file ? opens.path?.(c.path) : onHeld(c.path))}
                  className="plain-button row-hover flex h-[30px] items-center gap-2 rounded-md px-1 text-start"
                >
                  <Swatch tone={c.state ?? "nobody"} shape={c.state ? "square" : "dashed"} />
                  <span className="flex min-w-0 flex-1">
                    <AreaName folder={c.path} />
                  </span>
                  <span className="max-w-[45%] shrink-0 truncate t-small text-ink-3">
                    {c.owner ? (isYou(c.owner) ? "You" : c.owner.name) : "nobody"}
                    {risk.islands.some((i) => i.folder === c.path) ? ", an Island" : ""}
                  </span>
                  <span className="w-10 text-end t-body-m text-ink tabular-nums">
                    {compact(c.lines)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )
      )}
      <Hint>{`Click a folder to go deeper, or press Esc for all of ${name}`}</Hint>
    </>
  );
}

/** Who holds the code: the folders and the Areas inside them as a treemap sized by code lines and coloured by the Presence of their main owner, beside all of the code's owners or, once a folder is picked, that folder's. */
export function Holders({
  name,
  asked,
  risk,
  opens,
  solo,
  held,
  onHeld,
}: {
  name: string;
  asked: Params;
  risk: Risk;
  opens: Open;
  solo: boolean;
  held: string | undefined;
  onHeld: (folder: string | undefined) => void;
}) {
  const { groups, self, moving } = useGroups(asked, risk, held);
  const k = risk.summary.knowledge;
  const pick = (path: string, file: boolean) =>
    file ? opens.path?.(path) : onHeld(path === held ? undefined : path);
  const steps = (held ?? "").replace(/\/$/, "").split("/").filter(Boolean);
  return (
    <Section label="Who holds the code">
      <Col className="lg:flex-[640_1_0%]">
        <SecHead
          title="Who holds the code"
          sub={
            held === undefined ? (
              "Folders and their Areas, sized by code lines and coloured by the Presence of their main owner."
            ) : (
              <span
                role="navigation"
                aria-label="Folder"
                className="flex min-w-0 flex-wrap items-baseline gap-x-1.5"
              >
                <button
                  type="button"
                  onClick={() => onHeld(undefined)}
                  className="plain-button text-ink-3 hover:text-ink hover:underline"
                >
                  All of {name}
                </button>
                {steps.map((step, i) => {
                  const path = `${steps.slice(0, i + 1).join("/")}/`;
                  const last = i === steps.length - 1;
                  return (
                    <span key={path} className="flex items-baseline gap-x-1.5">
                      <span aria-hidden className="text-ink-4">
                        /
                      </span>
                      {last ? (
                        <span aria-current="location" className="font-medium text-ink">
                          {step}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onHeld(path)}
                          className="plain-button text-ink-3 hover:text-ink hover:underline"
                        >
                          {step}
                        </button>
                      )}
                    </span>
                  );
                })}
              </span>
            )
          }
          right={
            <Legend
              items={
                solo
                  ? [{ label: "Yours", tone: "active" }]
                  : [
                      { label: "Active", tone: "active" },
                      { label: "Quiet", tone: "quiet" },
                      { label: "Gone", tone: "gone" },
                      { label: "Nobody", tone: "nobody", shape: "dashed" },
                    ]
              }
            />
          }
        />
        {k.lines === 0 ? (
          <SectionState title="No code at HEAD" text="There are no code lines to hold." />
        ) : typeof groups === "string" ? (
          <SectionState kind="error" title="The Areas could not be read" text={groups} />
        ) : !groups ? (
          <Skel h={MAP_H + 6} className="rounded-lg" />
        ) : groups.length === 0 ? (
          <SectionState
            title="No folder at HEAD"
            text="Every file sits at the top of the repository."
            minHeight={160}
          />
        ) : (
          <HeldMap groups={groups} risk={risk} moving={moving} onPick={pick} />
        )}
      </Col>
      <RuleV />
      <Col className="lg:flex-[399_1_0%]">
        {held !== undefined ? (
          self ? (
            <FolderPanel
              name={name}
              group={self}
              risk={risk}
              opens={opens}
              onHeld={(f) => onHeld(f)}
            />
          ) : (
            <SkelRows n={6} avatar={false} />
          )
        ) : Array.isArray(groups) && k.lines > 0 ? (
          <AllPanel name={name} risk={risk} groups={groups} solo={solo} onHeld={(f) => onHeld(f)} />
        ) : (
          <SkelRows n={6} avatar={false} />
        )}
      </Col>
    </Section>
  );
}

type Leaver = { p: RiskPerson; lose: number; only: number; led: number };

function LeftBehind({ l, opens }: { l: Leaver; opens: Open }) {
  const isYou = useIsYou();
  const k = l.p.knowledge;
  const who = isYou(l.p.person) ? "you" : firstName(l.p.person);
  const files = [...l.p.files].sort((a, b) => b.lines - a.lines);
  const shown = files.slice(0, 5);
  const fileLines = files.reduce((n, f) => n + f.lines, 0);
  const areas = l.p.folders
    .filter((f) => f.alone || f.share >= 0.5)
    .sort((a, b) => b.lines - a.lines)
    .slice(0, 3);
  return (
    <div className="mb-3 flex flex-col gap-3 rounded-lg bg-sunken px-3 py-2.5">
      <p className="m-0 t-small text-ink-2 text-pretty">
        Without {who}, <span className="font-medium text-ink">{compact(l.lose)} code lines</span>{" "}
        would have no Active owner: {pct(k.without_active_after_share)} of the code, up from{" "}
        {pct(k.without_active_now_share)}.
      </p>
      {shown.length > 0 ? (
        <div className="flex flex-col gap-0.5">
          <span className="t-small-m text-ink-2">
            {many(l.only, "file", "files")} only {who === "you" ? "you" : "they"} changed,{" "}
            {compact(fileLines)} lines
          </span>
          <div className="flex flex-col [&>*+*]:border-t [&>*+*]:border-rule-strong">
            {shown.map((f) => (
              <div key={f.path} className="flex h-[28px] items-center justify-between gap-3">
                <FileName path={f.path} onOpen={opens.path} />
                <span className="shrink-0 t-body text-ink tabular-nums">{compact(f.lines)}</span>
              </div>
            ))}
            {l.only > shown.length && (
              <span className="flex h-[28px] items-center t-small text-ink-3">
                {many(l.only - shown.length, "more file", "more files")}
              </span>
            )}
          </div>
        </div>
      ) : (
        <span className="t-small text-ink-3">Every file they changed has another author.</span>
      )}
      {areas.length > 0 && (
        <div className="flex flex-col gap-0.5">
          <span className="t-small-m text-ink-2">Areas {who === "you" ? "you" : "they"} lead</span>
          <div className="flex flex-col [&>*+*]:border-t [&>*+*]:border-rule-strong">
            {areas.map((f) => (
              <div key={f.folder} className="flex h-[28px] items-center justify-between gap-3">
                <AreaName folder={f.folder} onOpen={opens.folder} />
                <span className="shrink-0 t-small text-ink-3 tabular-nums">
                  {pct(f.share)} of commits
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function IfLeft({
  asked,
  people,
  open,
  onOpen,
  opens,
}: {
  asked: Params;
  people: People;
  open: number | undefined;
  onOpen: (id: number | undefined) => void;
  opens: Open;
}) {
  const source = useSource();
  const window = { window: asked.window, from: asked.from, to: asked.to };
  const ids = people.people
    .filter((r) => r.state === "active")
    .sort((a, b) => b.commits - a.commits)
    .slice(0, LEAVERS)
    .map((r) => r.person.id);
  const answers = useQueries({
    queries: ids.map((id) => dataQuery<RiskPerson>(source, "/api/risk/person", { ...window, id })),
  });
  const loading = answers.some((a) => a.isPending);
  const failed = answers.find((a) => a.data?.error);
  const rows: Leaver[] = answers
    .flatMap((a) => (a.data?.data ? [a.data.data] : []))
    .map((p) => ({
      p,
      lose: Math.max(0, p.knowledge.without_active_after - p.knowledge.without_active_now),
      only: p.lists.files?.total ?? p.files.length,
      led: p.folders.filter((f) => f.alone || f.share >= 0.5).length,
    }))
    .sort((a, b) => b.lose - a.lose || b.only - a.only);
  const most = Math.max(1, ...rows.map((r) => r.lose));
  const chosen = open ?? rows[0]?.p.person.id;
  if (ids.length === 0)
    return (
      <SectionState
        title="Nobody is Active"
        text="No one made a commit in the last half year, so no one can leave."
      />
    );
  if (loading) return <SkelRows n={Math.min(LEAVERS, ids.length)} />;
  if (rows.length === 0)
    return (
      <SectionState
        kind="error"
        title="This could not be read"
        text={failed?.data?.error ?? undefined}
      />
    );
  return (
    <div className="flex flex-col">
      <Th className="gap-4 px-0">
        <span className="flex-1">Person</span>
        <span className="w-[132px] text-end">Orphaned lines</span>
      </Th>
      <div className="flex flex-col [&>*+*]:border-t [&>*+*]:border-rule">
        {rows.map((r) => {
          const here = r.p.person.id === chosen;
          return (
            <div key={r.p.person.id} className="flex flex-col">
              <button
                type="button"
                onClick={() => onOpen(here ? -1 : r.p.person.id)}
                aria-expanded={here}
                className="plain-button row-hover flex h-[58px] w-full items-center gap-4 rounded-md text-start"
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <Who p={r.p.person} size={32} />
                  <span className="truncate ps-10 t-small text-ink-3">
                    {r.only === 0
                      ? "No file only theirs"
                      : `${many(r.only, "file", "files")} only theirs`}
                    {r.led > 0 ? `, leads ${many(r.led, "Area", "Areas")}` : ""}
                  </span>
                </span>
                <span className="flex w-[132px] shrink-0 items-center justify-end gap-2.5">
                  <Meter value={r.lose} max={most} tone="gone" width={56} />
                  <span className="w-11 text-end t-body-m text-ink tabular-nums">
                    {compact(r.lose)}
                  </span>
                </span>
              </button>
              {here && <LeftBehind l={r} opens={opens} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** If this person left: for each of the busiest Active people, the code lines that would be left with no Active owner and the files only they changed. */
export function IfLeftColumn({
  asked,
  risk,
  opens,
  open,
  onOpen,
}: {
  asked: Params;
  risk: Risk;
  opens: Open;
  open: number | undefined;
  onOpen: (id: number | undefined) => void;
}) {
  const k = risk.summary.knowledge;
  const today =
    k.lines > 0
      ? ` Today ${pct((k.quiet + k.gone + k.nobody) / k.lines)} of the code has none.`
      : "";
  const people = useLazyData<People>("/api/people", {
    window: asked.window,
    from: asked.from,
    to: asked.to,
  });
  const now = people.data;
  const solo = now !== null && now.people.length <= 1;
  return (
    <Col className="lg:flex-[399_1_0%]">
      <SecHead
        title="If this person left"
        sub={`The code lines that would be left with no Active owner, and the files only they changed.${today}`}
      />
      {people.error ? (
        <SectionState kind="error" title="The people could not be read" text={people.error} />
      ) : !now ? (
        <SkelRows n={LEAVERS} />
      ) : solo ? (
        <p className="m-0 t-body text-ink-2 text-pretty">
          A repository of one person has no one else to hand the code to: everything here is theirs.
        </p>
      ) : (
        <>
          <IfLeft asked={asked} people={now} open={open} onOpen={onOpen} opens={opens} />
          <LeaveTogether asked={asked} people={now.people} />
        </>
      )}
    </Col>
  );
}
