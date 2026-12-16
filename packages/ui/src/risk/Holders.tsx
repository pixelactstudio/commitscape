import { useQueries } from "@tanstack/react-query";
import { MousePointerClick, UserRound } from "lucide-react";
import type {
  HeldArea,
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
import { leaveScale, pct, squarify, type Rect } from "./model";
import { LeaveTogether } from "./LeaveTogether";
import { AreaName, Who, type Open } from "./parts";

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
};

type Group = { area: HeldArea; cells: Cell[] | null };

const MAP_H = 460;
const HEAD = 22;

const nameOf = (path: string) => path.replace(/\/$/, "").split("/").at(-1) ?? path;

const heldOf = (risk: Risk): HeldArea[] | undefined => (risk as Partial<Pick<Risk, "areas">>).areas;

function useGroups(asked: Params, risk: Risk): Group[] | null | string {
  const source = useSource();
  const window = { window: asked.window, from: asked.from, to: asked.to };
  const held = heldOf(risk);
  const root = useLazyData<MapLevel>(held ? null : "/api/map", window);
  const areas: HeldArea[] | null = held
    ? held
    : root.data
      ? root.data.children
          .filter((b) => !b.file && b.lines > 0)
          .map((b) => ({
            folder: b.path,
            lines: b.lines,
            owner: b.owner,
            owner_lines: 0,
            state: b.owner_state,
          }))
      : null;
  const inside = useQueries({
    queries: (areas ?? []).map((a) =>
      dataQuery<MapLevel>(source, "/api/map", { ...window, path: a.folder }),
    ),
  });
  if (!held && root.error) return root.error;
  if (!areas) return null;
  return areas.map((area, i) => {
    const level = inside[i]?.data?.data;
    const cells = level
      ? level.children
          .filter((b) => !b.file && b.lines > 0)
          .map((b) => ({
            path: b.path,
            name: b.name,
            lines: b.lines,
            files: b.files,
            hotspots: b.hotspots,
            owner: b.owner,
            state: b.owner_state,
          }))
      : inside[i]?.data
        ? []
        : null;
    return { area, cells };
  });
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
      hint={`Click to select ${nameOf(group)}`}
    />,
  );
  const roomy = rect.w >= 46 && rect.h >= 34;
  const long = cell.name.length * 6.6 > rect.w - 12;
  return (
    <div
      onClick={onPick}
      onMouseMove={tip.onMouseMove}
      onMouseLeave={tip.onMouseLeave}
      className={cx(
        "absolute flex cursor-pointer flex-col overflow-hidden rounded-[5px] px-1.5 pt-1 pb-1 transition-[filter] hover:brightness-[0.96]",
        !cell.state && "border border-dashed border-rule-strong",
      )}
      style={{
        left: rect.x + 1,
        top: rect.y + 1,
        width: Math.max(0, rect.w - 2),
        height: Math.max(0, rect.h - 2),
        background: cell.state ? tint(cell.state) : "var(--color-bg-page)",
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
  picked,
  dim,
  onPick,
}: {
  group: Group;
  rect: Rect;
  risk: Risk;
  picked: boolean;
  dim: boolean;
  onPick: () => void;
}) {
  const { area } = group;
  const bus = risk.folders.find((f) => f.folder === area.folder)?.bus_factor;
  const island = risk.islands.some((i) => i.folder === area.folder);
  const inner: Rect = { x: 3, y: HEAD, w: rect.w - 6, h: rect.h - HEAD - 3 };
  const whole: Cell = {
    path: area.folder,
    name: nameOf(area.folder),
    lines: area.lines,
    files: 0,
    hotspots: 0,
    owner: area.owner,
    state: area.state,
  };
  const cells = group.cells && group.cells.length > 0 ? group.cells : [whole];
  const laid = squarify(cells, (c) => c.lines, inner);
  const name = nameOf(area.folder);
  const wide = rect.w >= 150;
  return (
    <div
      className={cx(
        "absolute rounded-lg bg-sunken transition-opacity duration-(--duration-instant)",
        picked && "ring-2 ring-ink",
        dim && "opacity-45",
      )}
      style={{ left: rect.x + 3, top: rect.y + 3, width: rect.w - 6, height: rect.h - 6 }}
    >
      <button
        type="button"
        onClick={onPick}
        aria-pressed={picked}
        aria-label={`${area.folder}: ${grouped(area.lines)} code lines${bus ? `, Bus Factor ${bus}` : ""}`}
        className="plain-button focus-ring absolute inset-x-0 top-0 flex h-[22px] items-center gap-1.5 rounded-t-lg px-1.5 text-start"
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
          onPick={onPick}
        />
      ))}
    </div>
  );
}

function HeldMap({
  groups,
  risk,
  held,
  onHeld,
}: {
  groups: Group[];
  risk: Risk;
  held: string | undefined;
  onHeld: (folder: string | undefined) => void;
}) {
  const [ref, width] = useChartWidth<HTMLDivElement>(640);
  const height = width < 480 ? 340 : MAP_H;
  const laid = squarify(groups, (g) => g.area.lines, { x: 0, y: 0, w: width, h: height });
  return (
    <div
      ref={ref}
      role="group"
      aria-label="Folders and their Areas by code lines, coloured by the Presence of their main owner. Pick a folder to see who holds it."
      className="relative -m-[3px] w-[calc(100%+6px)]"
      style={{ height: height + 6 }}
    >
      {laid.map((g) => (
        <GroupBox
          key={g.item.area.folder}
          group={g.item}
          rect={g}
          risk={risk}
          picked={held === g.item.area.folder}
          dim={held !== undefined && held !== g.item.area.folder}
          onPick={() => onHeld(held === g.item.area.folder ? undefined : g.item.area.folder)}
        />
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
                  onClick={() => onHeld(group)}
                  className="plain-button row-hover flex h-[30px] items-center gap-2 rounded-md px-1 text-start"
                >
                  <Swatch tone={c.state ?? "nobody"} shape={c.state ? "square" : "dashed"} />
                  <span className="min-w-0 flex-1">
                    <AreaName folder={c.path} />
                  </span>
                  <span
                    className="truncate t-small"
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
      <Hint>Select a folder to see who holds it</Hint>
    </>
  );
}

function FolderPanel({
  name,
  group,
  risk,
  opens,
}: {
  name: string;
  group: Group;
  risk: Risk;
  opens: Open;
}) {
  const isYou = useIsYou();
  const { area } = group;
  const folder = risk.folders.find((f) => f.folder === area.folder);
  const cells = [...(group.cells ?? [])].sort((a, b) => b.lines - a.lines);
  const files = cells.reduce((n, c) => n + c.files, 0);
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
          cells.length > 0 ? `, ${many(cells.length, "folder", "folders")}` : "",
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
            <span className="t-small-m text-ink-2">Its folders, by who changed each most</span>
            <div className="flex flex-col">
              {cells.slice(0, 6).map((c) => (
                <div key={c.path} className="flex h-[30px] items-center gap-2 px-1">
                  <Swatch tone={c.state ?? "nobody"} shape={c.state ? "square" : "dashed"} />
                  <span className="min-w-0 flex-1">
                    <AreaName folder={c.path} onOpen={opens.folder} />
                  </span>
                  <span className="truncate t-small text-ink-3">
                    {c.owner ? (isYou(c.owner) ? "You" : c.owner.name) : "nobody"}
                    {risk.islands.some((i) => i.folder === c.path) ? ", an Island" : ""}
                  </span>
                  <span className="w-10 text-end t-body-m text-ink tabular-nums">
                    {compact(c.lines)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )
      )}
      <Hint>{`Select another folder, or press Esc for all of ${name}`}</Hint>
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
  const groups = useGroups(asked, risk);
  const k = risk.summary.knowledge;
  const picked = Array.isArray(groups) ? groups.find((g) => g.area.folder === held) : undefined;
  return (
    <Section label="Who holds the code">
      <Col className="lg:flex-[640_1_0%]">
        <SecHead
          title="Who holds the code"
          sub="Folders and their Areas, sized by code lines and coloured by the Presence of their main owner."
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
          <Skel h={MAP_H} className="rounded-lg" />
        ) : groups.length === 0 ? (
          <SectionState
            title="No folder at HEAD"
            text="Every file sits at the top of the repository."
            minHeight={160}
          />
        ) : (
          <HeldMap groups={groups} risk={risk} held={picked ? held : undefined} onHeld={onHeld} />
        )}
      </Col>
      <RuleV />
      <Col className="lg:flex-[399_1_0%]">
        {picked ? (
          <FolderPanel name={name} group={picked} risk={risk} opens={opens} />
        ) : Array.isArray(groups) && k.lines > 0 ? (
          <AllPanel name={name} risk={risk} groups={groups} solo={solo} onHeld={(f) => onHeld(f)} />
        ) : (
          <SkelRows n={6} avatar={false} />
        )}
      </Col>
    </Section>
  );
}

type Leaver = { p: RiskPerson; held: number; hot: number; after: number };

function Dumbbell({ now, after, scale }: { now: number; after: number; scale: [number, number] }) {
  const W = 118;
  const x = (v: number) =>
    5 +
    ((Math.min(scale[1], Math.max(scale[0], v)) - scale[0]) / (scale[1] - scale[0] || 1)) *
      (W - 10);
  return (
    <svg width={W} height={16} aria-hidden className="block shrink-0">
      <line
        x1={0}
        x2={W}
        y1={8}
        y2={8}
        stroke="var(--track)"
        strokeWidth={2}
        strokeLinecap="round"
      />
      <line
        x1={x(now)}
        x2={x(after)}
        y1={8}
        y2={8}
        stroke={fill("gone")}
        strokeWidth={2.5}
        strokeLinecap="round"
      />
      <circle
        cx={x(now)}
        cy={8}
        r={3.5}
        fill="var(--color-bg-page)"
        stroke="var(--color-text-tertiary)"
        strokeWidth={1.5}
      />
      <circle cx={x(after)} cy={8} r={4.5} fill={fill("gone")} />
    </svg>
  );
}

function LeftBehind({ l }: { l: Leaver }) {
  const k = l.p.knowledge;
  const lose = Math.max(0, k.without_active_after - k.without_active_now);
  const only = l.p.lists.files?.total ?? l.p.files.length;
  const led = l.p.folders
    .filter((f) => f.alone || f.share >= 0.5)
    .sort((a, b) => b.lines - a.lines);
  const shown = led.slice(0, 3);
  const rest = led.slice(3);
  return (
    <div className="mb-3 flex flex-col gap-1 rounded-lg bg-sunken px-3 pt-2.5 pb-1.5">
      <span className="t-small text-ink-2 text-pretty">
        {compact(lose)} lines would lose their Active owner.{" "}
        {only > 0
          ? `${many(only, "file has", "files have")} no other author.`
          : "Every file they changed has another author."}
      </span>
      {shown.length > 0 && (
        <div className="flex flex-col [&>*+*]:border-t [&>*+*]:border-rule-strong">
          {shown.map((f) => (
            <div key={f.folder} className="flex h-[30px] items-center justify-between gap-3">
              <AreaName folder={f.folder} />
              <span className="t-body font-medium text-ink tabular-nums">{compact(f.lines)}</span>
            </div>
          ))}
          {rest.length > 0 && (
            <Kv
              label={many(rest.length, "smaller Area", "smaller Areas")}
              value={compact(rest.reduce((n, f) => n + f.lines, 0))}
            />
          )}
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
}: {
  asked: Params;
  people: People;
  open: number | undefined;
  onOpen: (id: number | undefined) => void;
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
      held: p.folders.filter((f) => f.alone || f.share >= 0.5).length,
      hot: p.hotspots.filter((h) => h.share >= 0.5).length,
      after: p.knowledge.without_active_after_share,
    }))
    .sort((a, b) => b.after - a.after);
  const now = rows[0]?.p.knowledge.without_active_now_share ?? 0;
  const scale = leaveScale(
    now,
    rows.map((r) => r.after),
  );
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
        <span className="flex w-[118px] justify-between tabular-nums">
          <span>{pct(scale[0])}</span>
          <span>{pct(scale[1])}</span>
        </span>
        <span className="w-9 text-end">After</span>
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
                    {r.held === 0 ? "No Areas" : many(r.held, "Area", "Areas")},{" "}
                    {r.hot === 0 ? "no Hotspots" : many(r.hot, "Hotspot", "Hotspots")}
                  </span>
                </span>
                <Dumbbell now={now} after={r.after} scale={scale} />
                <span className="w-9 text-end t-body-m text-ink tabular-nums">{pct(r.after)}</span>
              </button>
              {here && <LeftBehind l={r} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** If this person left: the code lines that would have no Active owner without each of the busiest Active people, today's share marked on the same scale. */
export function IfLeftColumn({
  asked,
  risk,
  open,
  onOpen,
}: {
  asked: Params;
  risk: Risk;
  open: number | undefined;
  onOpen: (id: number | undefined) => void;
}) {
  const k = risk.summary.knowledge;
  const today = k.lines > 0 ? `: ${pct((k.quiet + k.gone + k.nobody) / k.lines)} today` : " today";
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
        sub={`Code lines with no Active owner${today}, and what it would be without each person.`}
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
          <IfLeft asked={asked} people={now} open={open} onOpen={onOpen} />
          <LeaveTogether asked={asked} people={now.people} />
        </>
      )}
    </Col>
  );
}
