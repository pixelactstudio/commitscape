import { useContext, useState, type ReactNode } from "react";
import { ArrowLeftRight, UserPlus, Users } from "lucide-react";
import type { Archetype, SharedRepo, VersusFull, VersusPerson } from "@commitscape/data";
import { Face } from "../components/Face";
import { compact, grouped } from "../format";
import { Avatar, Badge, RepoCell, cx } from "../sheet/atoms";
import { MoreLink } from "../sheet/controls";
import { useChartWidth } from "../sheet/chart";
import { RuleH, Rows, SecHead, Section, Th, Tr, Cell } from "../sheet/layout";
import { Meter } from "../sheet/marks";
import { Skel, SectionState } from "../sheet/states";
import { SIDE, type Side } from "./tone";
import { Tooltip } from "../charts/Tip";
import { TipContext } from "../charts/tip";
import { daysWord, first, shownDays, streakOf, type VersusSpan } from "./model";

export type { VersusSpan } from "./model";

const DAY = 86_400;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function Block({
  label,
  last = false,
  gap,
  children,
}: {
  label?: string;
  last?: boolean;
  gap: 4 | 5;
  children: ReactNode;
}) {
  return (
    <Section label={label} last={last}>
      <div className={cx("flex w-full min-w-0 flex-col", gap === 4 ? "gap-4" : "gap-5")}>
        {children}
      </div>
    </Section>
  );
}

const nameOf = (p: VersusPerson) => p.identity.name ?? p.identity.login;
export type VersusWho = {
  login: string;
  name: string;
  archetype?: Pick<Archetype, "title" | "rule"> | null;
  you?: boolean;
};

function Corner({ who, side }: { who: VersusWho; side: Side }) {
  const end = side === "b";
  return (
    <div
      className={cx("flex min-w-0 items-center gap-4", end && "md:flex-row-reverse md:text-end")}
    >
      <a
        href={`/u/${who.login}`}
        aria-label={`${who.name}’s Profile`}
        className="grid size-[68px] shrink-0 place-items-center rounded-full border-[2.5px] no-underline"
        style={{ borderColor: SIDE[side].fill }}
      >
        <Face login={who.login} name={who.name} size={56} decorative />
      </a>
      <div className={cx("flex min-w-0 flex-col gap-1", end && "md:items-end")}>
        <a
          href={`/u/${who.login}`}
          className="truncate t-display text-ink no-underline hover:underline"
        >
          {who.name}
        </a>
        <span className={cx("flex flex-wrap items-center gap-2", end && "md:flex-row-reverse")}>
          <span className="t-body text-ink-2">@{who.login}</span>
          {who.you && <Badge tone="brand">You</Badge>}
          {who.archetype && (
            <Badge tone={SIDE[side].badge} title={who.archetype.rule}>
              {who.archetype.title}
            </Badge>
          )}
        </span>
      </div>
    </div>
  );
}

function Empty() {
  return (
    <div className="flex min-w-0 items-center gap-4 md:flex-row-reverse md:text-end">
      <span
        aria-hidden
        className="grid size-[68px] shrink-0 place-items-center rounded-full border-[1.5px] border-dashed border-rule-strong bg-sunken text-ink-3"
      >
        <UserPlus size={20} />
      </span>
      <div className="flex min-w-0 flex-col gap-1 md:items-end">
        <span className="t-display text-ink-3">Pick someone</span>
        <span className="t-body text-ink-3">A GitHub login, or one of your partners</span>
      </div>
    </div>
  );
}

/** The two people facing each other, purple against teal, from what is known before their numbers arrive; with nobody on the right yet, a place to pick someone. */
export function VersusHead({
  a,
  b,
  middle,
}: {
  a: VersusWho;
  b: VersusWho | null;
  middle?: ReactNode;
}) {
  return (
    <Section
      label="The two"
      className="items-stretch md:grid md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:items-center"
    >
      <Corner who={a} side="a" />
      <div className="flex flex-col items-center gap-1 text-center">
        {middle ?? <span className="t-figure-l text-ink-4">VS</span>}
      </div>
      {b ? <Corner who={b} side="b" /> : <Empty />}
    </Section>
  );
}

const whoOf = (p: VersusPerson, you: string | null): VersusWho => ({
  login: p.identity.login,
  name: nameOf(p),
  archetype: p.archetypes[0] ?? null,
  you: !!you && p.identity.login.toLowerCase() === you.toLowerCase(),
});

/** The two people facing each other, purple against teal, with how often each reviewed the other between them. */
export function VersusPeople({ v, you }: { v: VersusFull; you: string | null }) {
  const { a, b } = v.people;
  return (
    <VersusHead
      a={whoOf(a, you)}
      b={whoOf(b, you)}
      middle={
        v.between ? (
          <>
            <span className="t-small-m text-ink-3">reviewed each other</span>
            <span className="flex items-center gap-2.5">
              <span
                className="t-figure-l tabular-nums"
                style={{ color: SIDE.a.ink }}
                title={`${first(a)} reviewed ${first(b)} ${grouped(v.between.aReviewedB)} times`}
              >
                {grouped(v.between.aReviewedB)}
              </span>
              <ArrowLeftRight size={16} aria-hidden className="text-ink-3" />
              <span
                className="t-figure-l tabular-nums"
                style={{ color: SIDE.b.ink }}
                title={`${first(b)} reviewed ${first(a)} ${grouped(v.between.bReviewedA)} times`}
              >
                {grouped(v.between.bReviewedA)}
              </span>
            </span>
            <span className="t-small text-ink-3">times, as far as GitHub shows</span>
          </>
        ) : (
          <span className="flex max-w-[180px] flex-col items-center gap-1 t-small text-ink-3">
            <ArrowLeftRight size={16} aria-hidden />
            Neither has reviewed the other’s pull requests
          </span>
        )
      }
    />
  );
}

function YearCells({
  days,
  firstDay,
  side,
  max,
  labels,
}: {
  days: readonly number[];
  firstDay: number;
  side: Side;
  max: number;
  labels: boolean;
}) {
  const [ref, width] = useChartWidth<HTMLDivElement>(807);
  const lead = (firstDay + 3) % 7;
  const cols = Math.max(1, Math.ceil((days.length + lead) / 7));
  const step = Math.min(18, Math.max(5, width / cols));
  const cell = Math.max(3, step - (step > 10 ? 2.6 : 1.5));
  const top = labels ? 20 : 0;
  const level = (n: number) => (n <= 0 ? 0 : Math.min(5, Math.max(1, Math.ceil((n / max) * 5))));
  const tip = useContext(TipContext);
  const ticks: { x: number; text: string }[] = [];
  if (labels)
    days.forEach((_, i) => {
      const d = new Date((firstDay + i) * DAY * 1000);
      if (d.getUTCDate() !== 1 && i !== 0) return;
      const col = Math.floor((i + lead) / 7);
      const m = d.getUTCMonth();
      const text =
        m === 0 || (i === 0 && days.length > 200)
          ? `${MONTHS[m]} ${d.getUTCFullYear()}`
          : (MONTHS[m] ?? "");
      const prev = ticks.at(-1);
      if (prev && col * step - prev.x < prev.text.length * 6 + 8) return;
      if (col * step + text.length * 6 > cols * step) return;
      ticks.push({ x: col * step, text });
    });
  return (
    <div ref={ref} className="min-w-0 flex-1">
      <svg
        width={cols * step}
        height={top + 7 * step}
        viewBox={`0 0 ${cols * step} ${top + 7 * step}`}
        role="img"
        aria-label={`A square a day, ${grouped(days.reduce((s, n) => s + n, 0))} contributions`}
        className="block max-w-full"
      >
        {ticks.map((t) => (
          <text key={t.x} x={t.x} y={11} className="t-tick" fill="var(--chart-tick)">
            {t.text}
          </text>
        ))}
        {days.map((n, i) => {
          const at = i + lead;
          return (
            <rect
              key={i}
              x={Math.floor(at / 7) * step}
              y={top + (at % 7) * step}
              width={cell}
              height={cell}
              rx={Math.min(3, cell / 4)}
              fill={SIDE[side].heat(level(n))}
              onMouseMove={(e) =>
                tip.show(
                  e,
                  <Tooltip
                    title={new Date((firstDay + i) * DAY * 1000).toUTCString().slice(0, 16)}
                    rows={[
                      {
                        label: "Contributions",
                        value: grouped(n),
                        colour: SIDE[side].heat(Math.max(1, level(n))),
                      },
                    ]}
                  />,
                )
              }
              onMouseLeave={tip.hide}
            />
          );
        })}
      </svg>
    </div>
  );
}

function YearRow({
  p,
  side,
  span,
  max,
  labels,
  you,
}: {
  p: VersusPerson;
  side: Side;
  span: VersusSpan;
  max: number;
  labels: boolean;
  you: boolean;
}) {
  const { firstDay, days } = shownDays(p, span);
  const total = days.reduce((s, n) => s + n, 0);
  const active = days.filter((n) => n > 0).length;
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:gap-10">
      <div className="flex w-full shrink-0 flex-col gap-2 lg:w-ledger">
        <span className="flex items-center gap-2">
          <Avatar login={p.identity.login} name={nameOf(p)} size={20} />
          <span className="t-body-m text-ink">{first(p)}</span>
          {you && <Badge tone="brand">You</Badge>}
        </span>
        <span className="flex items-baseline gap-1.5">
          <span className="t-figure-l tabular-nums" style={{ color: SIDE[side].ink }}>
            {grouped(total)}
          </span>
          <span className="t-small text-ink-3">contributions</span>
        </span>
        <span className="t-small text-ink-2">
          {grouped(active)} active {active === 1 ? "day" : "days"}, longest streak{" "}
          {daysWord(streakOf(days))}
        </span>
      </div>
      <YearCells days={days} firstDay={firstDay} side={side} max={max} labels={labels} />
    </div>
  );
}

function busy(lists: readonly (readonly number[])[]): number {
  const all = lists
    .flat()
    .filter((n) => n > 0)
    .sort((x, y) => x - y);
  return all[Math.floor(all.length * 0.95)] ?? all.at(-1) ?? 1;
}

/** Both people's days, a square each, one calendar above the other in their own colours, on one scale. */
export function YearSideBySide({
  v,
  span,
  you,
}: {
  v: VersusFull;
  span: VersusSpan;
  you: string | null;
}) {
  const { a, b } = v.people;
  const max = busy([shownDays(a, span).days, shownDays(b, span).days]);
  const me = (p: VersusPerson) => !!you && p.identity.login.toLowerCase() === you.toLowerCase();
  const title =
    span === "30d"
      ? "The month, side by side"
      : span === "90d"
        ? "The quarter, side by side"
        : "The year, side by side";
  const sub =
    span === "all"
      ? "The last 12 months, a square a day for each of them, in their own colour. All time is in the views above."
      : "A square a day for each of them, in their own colour.";
  return (
    <Block label={title} gap={5}>
      <SecHead title={title} sub={sub} />
      <div className="flex w-full flex-col gap-5">
        <YearRow p={a} side="a" span={span} max={max} labels you={me(a)} />
        <RuleH />
        <YearRow p={b} side="b" span={span} max={max} labels={false} you={me(b)} />
      </div>
    </Block>
  );
}

function Pair({ a, b }: { a: number; b: number }) {
  const max = Math.max(1, a, b);
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {(
        [
          ["a", a, a >= b && a > 0],
          ["b", b, b > a],
        ] as const
      ).map(([side, n, lead]) => (
        <span key={side} className="flex items-center gap-2.5">
          <span
            className={cx(
              "w-9 shrink-0 text-end tabular-nums",
              lead ? "t-body-m text-ink" : "t-body text-ink-2",
            )}
          >
            {compact(n)}
          </span>
          <Meter value={n} max={max} tone={SIDE[side].tone} className="max-w-[150px] flex-1" />
        </span>
      ))}
    </div>
  );
}

const SHOWN = 6;

/** The public repositories where both have work, each measure as two meters, purple over teal. */
export function BothWork({
  v,
  last = true,
}: {
  v: VersusFull;
  you?: string | null;
  last?: boolean;
}) {
  const [all, setAll] = useState(false);
  const list: readonly SharedRepo[] = all ? v.shared : v.shared.slice(0, SHOWN);
  const n = v.shared.length;
  return (
    <Block label="Where they both work" last={last} gap={4}>
      <SecHead
        title="Where they both work"
        count={n > 0 ? n : undefined}
        sub={
          n === 0
            ? "Public repositories where both of them have work."
            : "Their numbers in each, all time."
        }
      />
      {n === 0 ? (
        <SectionState
          icon={Users}
          title="No repository in common"
          text="Neither has public work in a repository the other worked in."
        />
      ) : (
        <div className="flex w-full flex-col">
          <Th className="hidden sm:flex">
            <Cell grow>Repository</Cell>
            <Cell w={216}>Pull requests merged</Cell>
            <Cell w={216}>Commits</Cell>
            <Cell w={216}>Reviews given</Cell>
          </Th>
          <RuleH className="hidden sm:block" />
          <Rows label="Repositories in common">
            {list.map((r) => (
              <Tr
                key={`${r.owner}/${r.name}`}
                className="flex-col items-stretch gap-3 py-3 sm:flex-row sm:items-center sm:py-0"
              >
                <Cell grow>
                  <RepoCell
                    owner={r.owner}
                    name={r.name}
                    href={`/gh/${r.owner}/${r.name}`}
                    language={r.language}
                    meta={r.stars > 0 ? <span>· {grouped(r.stars)} stars</span> : undefined}
                  />
                </Cell>
                <div className="grid grid-cols-3 gap-3 sm:contents">
                  {(["prsMerged", "commits", "reviews"] as const).map((k) => (
                    <span
                      key={k}
                      className="flex min-w-0 flex-col gap-1 sm:w-[216px] sm:shrink-0 sm:py-3"
                    >
                      <span className="t-micro text-ink-3 sm:hidden">
                        {k === "prsMerged" ? "Merged" : k === "commits" ? "Commits" : "Reviews"}
                      </span>
                      <Pair a={r.a[k]} b={r.b[k]} />
                    </span>
                  ))}
                </div>
              </Tr>
            ))}
          </Rows>
          {n > SHOWN && (
            <>
              <RuleH />
              <div className="flex h-10 items-center justify-between px-2">
                <span className="t-small text-ink-3">
                  {all
                    ? `All ${grouped(n)}`
                    : `${grouped(n - SHOWN)} more ${n - SHOWN === 1 ? "repository" : "repositories"}`}
                </span>
                <MoreLink onClick={() => setAll((x) => !x)}>
                  {all ? "Fewer" : `All ${grouped(n)}`}
                </MoreLink>
              </div>
            </>
          )}
        </div>
      )}
    </Block>
  );
}

/** A loading Versus below its head, in the shape of the sheet: an optional note on what is being read, then each section with its title and grey shapes where its marks will be. */
export function VersusSkeleton({ note }: { note?: ReactNode }) {
  return (
    <div aria-busy className="flex w-full flex-col">
      {note && (
        <Block gap={4}>
          <div
            role="status"
            className="flex w-full items-center gap-3 rounded-[10px] bg-sunken px-4 py-3"
          >
            <span
              aria-hidden
              className="size-4 shrink-0 animate-spin rounded-full border-2 border-ink-4 border-t-transparent"
            />
            {note}
          </div>
        </Block>
      )}
      <Block gap={4}>
        <SecHead
          title="Month by month"
          sub="Contributions a month: commits, pull requests, reviews and issues."
        />
        <Skel h={180} />
      </Block>
      <Block gap={5}>
        <SecHead title="View by view" sub="Each view has its own winner." />
        <div className="grid w-full grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="flex flex-col gap-3">
              <Skel w={120} h={12} />
              <div className="flex justify-between">
                <Skel w={56} h={16} />
                <Skel w={56} h={16} />
              </div>
              <Skel h={90} />
            </div>
          ))}
        </div>
      </Block>
      <Block gap={5}>
        <SecHead title="The year, side by side" sub="A square a day for each of them." />
        {[0, 1].map((i) => (
          <div key={i} className="flex flex-col gap-4 lg:flex-row lg:gap-10">
            <div className="flex w-full flex-col gap-2 lg:w-ledger">
              <Skel w={90} />
              <Skel w={120} h={24} />
              <Skel w={180} />
            </div>
            <Skel h={110} className="flex-1" />
          </div>
        ))}
      </Block>
      <Block last gap={4}>
        <SecHead title="Where they both work" sub="Their numbers in each, all time." />
        {[0, 1].map((i) => (
          <div key={i} className="flex items-center gap-6 py-3">
            <Skel w={160} h={12} />
            <Skel h={8} className="flex-1" />
            <Skel h={8} className="flex-1" />
            <Skel h={8} className="flex-1" />
          </div>
        ))}
      </Block>
    </div>
  );
}

/** One side of a Versus while the other is not there yet: the person in their colour and a dashed place for the other. */
export function Facing({
  login,
  name,
  side,
  other,
}: {
  login: string;
  name: string;
  side: Side;
  other?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-4">
      <span
        className="grid size-[68px] shrink-0 place-items-center rounded-full border-[2.5px]"
        style={{ borderColor: SIDE[side].fill }}
      >
        <Face login={login} name={name} size={56} decorative />
      </span>
      <span className="t-small-m text-ink-3">versus</span>
      {other ?? (
        <span
          aria-hidden
          className="grid size-[68px] shrink-0 place-items-center rounded-full border-[2.5px] border-dashed border-rule-strong t-figure-l text-ink-3"
        >
          ?
        </span>
      )}
    </div>
  );
}
