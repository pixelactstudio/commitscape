import { useQueries } from "@tanstack/react-query";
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
  Col,
  cx,
  fill,
  ink,
  Kv,
  RuleV,
  Section,
  SecHead,
  SectionState,
  ShareBar,
  Skel,
  SkelRows,
  Swatch,
  Th,
  tint,
  useChartWidth,
} from "../sheet";
import { areasOf, leaveScale, pct, rowHeights, rowsOf } from "./model";
import { LeaveTogether } from "./LeaveTogether";
import { AreaName, Who, type Open } from "./parts";

const WORDS: Record<PresenceWord, string> = { active: "Active", quiet: "Quiet", gone: "Gone" };

const LEAVERS = 6;

function Figure({
  tone,
  label,
  lines,
  share,
}: {
  tone: "active" | "quiet" | "gone" | "nobody";
  label: string;
  lines: number;
  share: number;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="flex items-center gap-1.5 t-small text-ink-2">
        <Swatch tone={tone} shape={tone === "nobody" ? "dashed" : "square"} />
        {label}
      </span>
      <span className="flex items-baseline gap-1.5">
        <span
          className="t-figure-m tabular-nums"
          style={{
            color: tone === "quiet" || tone === "gone" ? ink(tone) : "var(--color-text-primary)",
          }}
        >
          {compact(lines)}
        </span>
        <span className="t-small text-ink-3">{pct(share)}</span>
      </span>
    </div>
  );
}

const MIN_CELL = 112;

type AreaView = {
  folder: string;
  lines: number;
  owner: PersonRef | null;
  state: PresenceWord | null;
};

function AreaCellView({
  area,
  risk,
  opens,
  width,
}: {
  area: AreaView;
  risk: Risk;
  opens: Open;
  width: number;
}) {
  const island = risk.islands.find((i) => i.folder === area.folder);
  const { state, owner } = area;
  const folder = risk.folders.find((f) => f.folder === area.folder);
  const name = area.folder.replace(/\/$/, "").split("/");
  const label = (name.length > 1 ? `${name.at(-2)} / ` : "") + (name.at(-1) ?? "");
  const roomy = 26 + label.length * 7.6 + 10 + compact(area.lines).length * 7.5 + 12 <= width;
  const tight = width < 150;
  const desc = island
    ? `${island.owner.person.name}${tight ? "" : " alone"}`
    : !state || !owner
      ? tight
        ? "Nobody"
        : "No main owner"
      : state !== "active"
        ? tight
          ? owner.name
          : `${owner.name}, ${WORDS[state]}`
        : folder && folder.bus_factor > 1
          ? `Bus Factor ${folder.bus_factor}`
          : owner.name;
  const lines = (
    <span className="shrink-0 t-small-m text-ink tabular-nums">{compact(area.lines)}</span>
  );
  return (
    <button
      type="button"
      onClick={() => opens.folder(area.folder)}
      title={`${area.folder}: ${grouped(area.lines)} lines${owner ? `, main owner ${owner.name}` : ""}`}
      style={{
        background: state ? tint(state) : undefined,
        flexGrow: area.lines,
        flexBasis: 0,
        minWidth: MIN_CELL,
      }}
      className={cx(
        "plain-button flex min-w-0 flex-col overflow-hidden rounded-lg p-3 text-start transition-[filter] hover:brightness-[0.97]",
        !state && "border border-dashed border-rule-strong",
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        <Swatch tone={state ?? "nobody"} shape="dot" size={7} />
        <span className="min-w-0 flex-1 truncate">
          <AreaName folder={area.folder} />
        </span>
        {roomy && lines}
      </span>
      <span className="truncate ps-[15px] t-small text-ink-2">{desc}</span>
      {!roomy && <span className="flex justify-end pt-1">{lines}</span>}
      {island && (
        <span className="mt-auto pt-2">
          <span className="inline-flex h-5 items-center rounded-full bg-canvas px-2 t-th text-presence-active-ink">
            Island
          </span>
        </span>
      )}
    </button>
  );
}

const MAP_HEIGHT = [0, 180, 300, 428];

function AreaRows({
  areas,
  risk,
  opens,
  width,
}: {
  areas: AreaView[];
  risk: Risk;
  opens: Open;
  width: number;
}) {
  const sizes = rowsOf(areas.length);
  const starts = sizes.map((_, i) => sizes.slice(0, i).reduce((a, b) => a + b, 0));
  const rows = sizes.map((n, i) => areas.slice(starts[i], (starts[i] ?? 0) + n));
  const height = (MAP_HEIGHT[sizes.length] ?? 428) - (width < 480 ? 60 : 0);
  const heights = rowHeights(
    rows.map((r) => r.reduce((n, a) => n + a.lines, 0)),
    height,
    sizes.length > 2 ? 64 : 88,
  );
  return (
    <div className="flex w-full flex-col gap-1">
      {rows.map((row, i) => {
        const sum = row.reduce((n, a) => n + a.lines, 0) || 1;
        const room = width - 4 * (row.length - 1);
        return (
          <div
            key={row[0]?.folder ?? i}
            className="flex w-full gap-1"
            style={{ height: heights[i] }}
          >
            {row.map((a) => (
              <AreaCellView
                key={a.folder}
                area={a}
                risk={risk}
                opens={opens}
                width={Math.max(MIN_CELL, (room * a.lines) / sum)}
              />
            ))}
          </div>
        );
      })}
    </div>
  );
}

const heldOf = (risk: Risk): HeldArea[] | undefined => (risk as Partial<Pick<Risk, "areas">>).areas;

function AreaMap({ asked, risk, opens }: { asked: Params; risk: Risk; opens: Open }) {
  const held = heldOf(risk);
  const map = useLazyData<MapLevel>(held ? null : "/api/map", {
    window: asked.window,
    from: asked.from,
    to: asked.to,
  });
  const [ref, width] = useChartWidth<HTMLDivElement>(640);
  const areas: AreaView[] | null = held
    ? held.map((a) => ({ folder: a.folder, lines: a.lines, owner: a.owner, state: a.state }))
    : map.data
      ? areasOf(map.data.children).map((b) => ({
          folder: b.path,
          lines: b.lines,
          owner: b.owner,
          state: b.owner_state,
        }))
      : null;
  const islands = areas?.some((a) => risk.islands.some((i) => i.folder === a.folder)) ?? false;
  return (
    <>
      <div
        ref={ref}
        className="w-full"
        aria-label="Areas by code lines, coloured by the Presence of their main owner"
      >
        {!held && map.error ? (
          <SectionState
            kind="error"
            title="The Areas could not be read"
            text={map.error}
            minHeight={300}
          />
        ) : !areas ? (
          <Skel h={300} className="rounded-lg" />
        ) : areas.length === 0 ? (
          <SectionState
            title="No folder at HEAD"
            text="Every file sits at the top of the repository."
            minHeight={160}
          />
        ) : (
          <AreaRows areas={areas} risk={risk} opens={opens} width={width} />
        )}
      </div>
      {areas && areas.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <span className="t-small text-ink-3">
            {held
              ? "Sized by code lines, coloured by the main owner's Presence."
              : "Sized by lines, coloured by the Presence of who changed it most."}
          </span>
          {islands && (
            <span className="flex items-center gap-1.5">
              <span
                className="inline-flex h-5 items-center rounded-full px-2 t-th"
                style={{ background: tint("active"), color: ink("active") }}
              >
                Island
              </span>
              <span className="t-small text-ink-3">one Active person holds it</span>
            </span>
          )}
        </div>
      )}
    </>
  );
}

function WhoHolds({ asked, risk, opens }: { asked: Params; risk: Risk; opens: Open }) {
  const k = risk.summary.knowledge;
  return (
    <Col className="lg:flex-[640_1_0%]">
      <SecHead
        title="Who holds the code"
        sub="Code lines by the Presence of their main owner, and the Areas they sit in."
      />
      {k.lines === 0 ? (
        <SectionState title="No code at HEAD" text="There are no code lines to hold." />
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-4">
            <Figure tone="active" label="Active" lines={k.active} share={k.active_share} />
            <Figure tone="quiet" label="Quiet" lines={k.quiet} share={k.quiet_share} />
            <Figure tone="gone" label="Gone" lines={k.gone} share={k.gone_share} />
            <Figure tone="nobody" label="Nobody" lines={k.nobody} share={k.nobody_share} />
          </div>
          <ShareBar
            height={10}
            parts={[
              { value: k.active, tone: "active", label: `Active: ${grouped(k.active)} lines` },
              { value: k.quiet, tone: "quiet", label: `Quiet: ${grouped(k.quiet)} lines` },
              { value: k.gone, tone: "gone", label: `Gone: ${grouped(k.gone)} lines` },
              { value: k.nobody, tone: "mist", label: `Nobody: ${grouped(k.nobody)} lines` },
            ]}
          />
        </div>
      )}
      {k.lines > 0 && <AreaMap asked={asked} risk={risk} opens={opens} />}
    </Col>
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

function IfLeftColumn({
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

/** Who holds the code: its lines by the Presence of their main owner and the Areas they sit in, beside what would be left without an Active owner if each of the busiest people left. */
export function Holders({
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
  return (
    <Section label="Who holds the code">
      <WhoHolds asked={asked} risk={risk} opens={opens} />
      <RuleV />
      <IfLeftColumn asked={asked} risk={risk} open={open} onOpen={onOpen} />
    </Section>
  );
}
