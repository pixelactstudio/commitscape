import { useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { ChevronDown, ChevronRight, XClose } from "@untitledui/icons";
import { Avatar } from "../ds/Avatar";
import { Button } from "../ds/Button";
import { Choice } from "../ds/Choice";
import { Command } from "../ds/Command";
import { cx, ringInside, rowRing } from "../ds/cx";
import { NoMatch } from "../ds/NoMatch";
import { PaneHeader } from "../ds/PaneHeader";
import { PhoneRow } from "../ds/PhoneRow";
import { Presence } from "../ds/Presence";
import { Pressable } from "../ds/Pressable";
import { Stretch } from "../ds/Stretch";
import { grouped } from "../format";
import { EntityLink, PersonLink, useTo } from "../entityLink";
import * as to from "../to";
import { BranchesChart } from "./BranchesChart";
import { CopyCommand } from "./CopyCommand";
import {
  authorKey,
  capital,
  commitsHeld,
  deleteCommand,
  headline,
  inWords,
  keptWords,
  note,
  PIECES_MAX,
  piecesOf,
  RANKED_FIRST,
  RANKED_OVER,
  RANKED_STEP,
  since,
  STATE_WORDS,
  type BranchRow,
  type Branches,
  type MergedRow,
  type OpenState,
  type Piece,
  type PieceFilter,
  type SilentBranch,
} from "./model";

export type BranchFilter = "all" | OpenState;

export type BranchesViewProps = {
  data: Branches;
  github: string;
  repo: string;
  silent: readonly SilentBranch[] | null;
  changedBy?: (branch: SilentBranch) => ReactNode;
  forks?: string | null;
  find?: string;
  group?: string | null;
  filter?: BranchFilter;
  more?: number;
  open?: "all" | "merged" | "silent" | null;
  onFind?: (find: string) => void;
  onGroup?: (group: PieceFilter | null) => void;
  onFilter?: (filter: BranchFilter) => void;
  onMore?: () => void;
  onOpen?: (open: "all" | "merged" | "silent" | null) => void;
};

const SHOWN_MERGED = 4;
const SHOWN_SILENT = 3;

const TONE: Record<OpenState | "you", string> = {
  flight: "var(--data-amount-5)",
  waiting: "var(--data-quiet)",
  abandoned: "var(--data-held)",
  you: "var(--data-you)",
};

export function StateMark({ state }: { state: OpenState | "you" }) {
  const flat = state === "abandoned";
  const path = (y: number) =>
    `M2.6 ${y}q1.6 -3.4 5 -3.2q4.6 .2 4.8 3q.2 3 -4.4 3.2q-5.8 .2 -5.4 -3Z`;
  return (
    <svg width="15" height="12" viewBox="0 0 15 12" aria-hidden className="shrink-0">
      {!flat && (
        <>
          <path d={path(7.6)} fill={TONE[state]} />
          <path d={path(7.6)} fill="var(--data-shade-far)" />
        </>
      )}
      <path d={path(flat ? 6.6 : 5.2)} fill={TONE[state]} />
    </svg>
  );
}

const treeOf = (github: string, name: string) =>
  `${github}/tree/${name.split("/").map(encodeURIComponent).join("/")}`;

function useOpenBranch() {
  const { go, href } = useTo();
  return (b: { name: string }) => {
    const inside = href(to.branchPage(b.name));
    return inside === undefined
      ? {}
      : {
          href: inside,
          onClick: (e: MouseEvent) => {
            if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            go(to.branchPage(b.name));
          },
        };
  };
}

const person = (b: { author: string; login: string | null }) => ({
  name: b.author,
  login: b.login,
});

const words = (find: string) => find.trim().toLowerCase();

function matches(b: BranchRow, find: string, group: string | null): boolean {
  if (group !== null && authorKey(b) !== group.toLowerCase()) return false;
  const wanted = words(find);
  return (
    b.name.toLowerCase().includes(wanted) ||
    b.author.toLowerCase().includes(wanted) ||
    (b.login ?? "").toLowerCase().includes(wanted)
  );
}

/** The Branches page: the finding, every open branch as a line on a time axis, the list, what can be deleted and what nobody is on. */
export function BranchesView({
  data,
  github,
  repo,
  silent,
  changedBy,
  forks = null,
  find = "",
  group = null,
  filter = "all",
  more = 0,
  open = null,
  onFind,
  onGroup,
  onFilter,
  onMore,
  onOpen,
}: BranchesViewProps) {
  const [active, setActive] = useState<string | null>(null);
  const opened = useOpenBranch();
  const { go, href } = useTo();
  const ranked = data.open.length > RANKED_OVER;
  const filtered = data.open.filter(
    (b) => (filter === "all" || b.state === filter) && matches(b, find, group),
  );
  const sorted = ranked ? [...filtered].sort((a, b) => b.ahead - a.ahead) : filtered;
  const rows = ranked ? sorted.slice(0, RANKED_FIRST + more * RANKED_STEP) : sorted;
  const left = sorted.length - rows.length;
  const searching = words(find) !== "";
  const alone = data.open.length === 1;
  const mine = !alone && data.open.some((b) => b.you);
  const pieces = useMemo(
    () => piecesOf(data.open, PIECES_MAX, data.commitSets),
    [data.open, data.commitSets],
  );
  const pieceOf = useMemo(
    () => new Map(pieces.flatMap((p) => p.names.map((n) => [n, p.key] as const))),
    [pieces],
  );
  const keyOf = (name: string) => pieceOf.get(name) ?? null;
  const counts = {
    flight: data.open.filter((b) => b.state === "flight").length,
    waiting: data.open.filter((b) => b.state === "waiting").length,
    abandoned: data.open.filter((b) => b.state === "abandoned").length,
  };
  const ago = (days: number) => since(data.now - days * 86_400, data.now);
  const commits = (n: number) => `${grouped(n)} ${n === 1 ? "commit" : "commits"}`;
  const describe = (p: Piece): string => {
    const has = p.ahead === null ? "" : `${commits(p.ahead)} that ${data.trunk} does not have, `;
    if (p.kind === "branch")
      return `${p.title}, ${p.you ? "yours" : `by ${p.author}`}: ${has}the last ${ago(p.newest)}.`;
    const span = `the newest ${ago(p.newest)}, the oldest ${ago(p.oldest)}`;
    if (p.kind === "rest") return `${p.note}: ${has}${span}.`;
    return `${p.title}, ${p.count} ${STATE_WORDS[p.state].toLowerCase()} branches: ${has}${span}.${p.prefix ? ` Most start with ${p.prefix}` : ""} Press to list them.`;
  };
  const select = (p: Piece) => {
    if (p.open !== null) go(to.branchPage(p.open));
    else if (p.filter) onGroup?.(p.filter);
  };
  const label = `Every open branch of ${repo} on a time axis, from now to the oldest last commit: ${(
    ["flight", "waiting", "abandoned"] as const
  )
    .map((s) => `${grouped(counts[s])} ${STATE_WORDS[s]}`)
    .join(", ")}.`;
  const who = group === null ? null : data.open.find((b) => authorKey(b) === group.toLowerCase());
  const listed = open === "all" || searching || group !== null;
  return (
    <div className="flex w-full min-w-0 flex-col">
      <header className="flex items-end gap-6 px-6 pt-7 pb-5 max-sm:px-4 max-sm:pt-5">
        <div className="flex min-w-0 flex-1 flex-col gap-1 max-sm:gap-1.5">
          <h2 className="type-title-28 text-primary">{headline(data)}</h2>
          <p className="type-body-14 text-secondary">{note(data)}</p>
        </div>
        {mine && <Key className="max-sm:hidden" />}
      </header>
      {pieces.length > 0 && (
        <div className="border-y border-line-default max-sm:border-b-0">
          <BranchesChart
            pieces={pieces}
            label={label}
            counts={counts}
            mine={mine}
            active={active}
            onActive={setActive}
            onSelect={select}
            hrefOf={(p) => (p.open === null ? undefined : href(to.branchPage(p.open)))}
            describe={describe}
          />
        </div>
      )}
      {data.open.length > 0 && (
        <div className="flex min-h-19 items-center justify-between gap-3 border-b border-line-default px-4 sm:hidden">
          {mine ? <Key /> : <span />}
          {!listed && (
            <button
              type="button"
              onClick={() => onOpen?.("all")}
              className={cx(
                "flex min-h-12 cursor-pointer items-center gap-1.5 rounded-sm type-body-16-medium text-primary",
                ringInside,
              )}
            >
              {data.open.length === 1 ? "The one branch" : `All ${inWords(data.open.length)}`}
              <ChevronRight size={18} className="text-tertiary" aria-hidden />
            </button>
          )}
        </div>
      )}
      {(ranked || group !== null) && (
        <div className="flex min-h-14 flex-wrap items-center gap-x-6 gap-y-2 px-6 py-2 max-sm:px-4">
          <h3 className="min-w-48 flex-1 type-heading-16 text-primary">
            {listTitle(filtered.length, filter, searching ? find : "", who?.author ?? null)}
          </h3>
          {group !== null && (
            <span className="inline-flex h-7 items-center gap-1.5 rounded-md border border-secondary bg-surface-selected pr-1 pl-2.5 type-body-14">
              <span className="text-secondary">Person</span>
              <span className="truncate type-body-14-medium text-primary">
                {who ? (who.you ? "You" : who.author) : group}
              </span>
              <button
                type="button"
                aria-label="Take off the Person filter"
                onClick={() => onGroup?.(null)}
                className={cx(
                  "grid size-5 cursor-pointer place-items-center rounded-sm text-tertiary hov:text-primary",
                  ringInside,
                )}
              >
                <XClose size={14} aria-hidden />
              </button>
            </span>
          )}
          <Choice
            bare
            label="State"
            value={filter}
            options={[
              { value: "all", label: "All" },
              { value: "flight", label: STATE_WORDS.flight },
              { value: "waiting", label: STATE_WORDS.waiting },
              { value: "abandoned", label: STATE_WORDS.abandoned },
            ]}
            onChange={(v) => onFilter?.(v)}
          />
        </div>
      )}
      {data.open.length > 0 &&
        (rows.length === 0 ? (
          <NoMatch
            title={
              searching
                ? `No branch matches “${find}”`
                : filter === "all"
                  ? "No open branch by this person"
                  : `No branch is ${STATE_WORDS[filter].toLowerCase()}`
            }
            reason={
              searching
                ? "Nothing open has that in its name or its author."
                : "Take the filter off to see every open branch."
            }
            onClear={() => {
              onFind?.("");
              onGroup?.(null);
              onFilter?.("all");
            }}
          />
        ) : (
          <>
            <Table
              rows={rows}
              now={data.now}
              active={active}
              keyOf={keyOf}
              onActive={setActive}
              opened={opened}
            />
            {listed && (
              <div className="divide-y divide-line-subtle sm:hidden">
                {rows.map((b) => (
                  <PhoneRow
                    key={b.name}
                    title={b.name}
                    person={person(b)}
                    reason={`${STATE_WORDS[b.state]}. ${grouped(b.ahead)} ahead by ${b.you ? "you" : b.author}, the last ${since(b.at, data.now)}.`}
                    age={b.pull === null ? undefined : `#${b.pull}`}
                    {...opened(b)}
                  />
                ))}
              </div>
            )}
          </>
        ))}
      {left > 0 && (
        <button
          type="button"
          onClick={onMore}
          className={cx(
            "flex min-h-13 cursor-pointer items-center gap-1 px-6 type-body-14 text-primary max-sm:px-4",
            !listed && "max-sm:hidden",
            ringInside,
          )}
        >
          {left > RANKED_STEP
            ? `Show ${RANKED_STEP} of ${grouped(left)} more`
            : `Show the other ${grouped(left)}`}
          <ChevronDown size={16} className="text-tertiary" aria-hidden />
        </button>
      )}
      {(forks !== null || data.bots > 0) && (
        <p
          className={cx(
            "px-6 pt-3.5 pb-5 type-small-13 text-tertiary max-sm:px-4",
            !listed && "max-sm:hidden",
          )}
        >
          {[
            forks,
            data.bots > 0
              ? `${grouped(data.bots)} ${data.bots === 1 ? "branch a bot made is" : "branches bots made are"} counted apart.`
              : null,
          ]
            .filter(Boolean)
            .join(" ")}
        </p>
      )}
      <Bottom
        data={data}
        repo={repo}
        silent={silent}
        changedBy={changedBy}
        github={github}
        opened={opened}
        open={open}
        onOpen={onOpen}
      />
    </div>
  );
}

function listTitle(
  count: number,
  filter: BranchFilter,
  find: string,
  author: string | null,
): string {
  if (find)
    return count === 0
      ? `No branch matches “${find}”`
      : `${grouped(count)} ${count === 1 ? "branch matches" : "branches match"} “${find}”`;
  if (count === 0) {
    const by = author === null ? "" : ` by ${author}`;
    return filter === "all"
      ? `No open branch${by}`
      : `No branch${by} is ${STATE_WORDS[filter].toLowerCase()}`;
  }
  const kind = filter === "all" ? "" : ` ${STATE_WORDS[filter].toLowerCase()}`;
  if (author !== null)
    return `${grouped(count)}${kind} ${count === 1 ? "branch" : "branches"} by ${author}`;
  return count > RANKED_FIRST
    ? `The ${inWords(RANKED_FIRST)}${kind} with the most commits`
    : `All ${grouped(count)}${kind}`;
}

function Key({ className }: { className?: string }) {
  return (
    <span
      className={cx("flex shrink-0 items-center gap-2 type-small-13 text-secondary", className)}
    >
      <StateMark state="you" />
      Yours
    </span>
  );
}

type Opened = ReturnType<typeof useOpenBranch>;

function Table({
  rows,
  now,
  active,
  keyOf,
  onActive,
  opened,
}: {
  rows: readonly BranchRow[];
  now: number;
  active: string | null;
  keyOf: (name: string) => string | null;
  onActive: (key: string | null) => void;
  opened: Opened;
}) {
  return (
    <div className="@container max-sm:hidden">
      <div role="table" aria-label="Branches">
        <div
          role="row"
          className="flex h-10 items-center gap-4 border-b border-line-default px-6 type-small-13 text-tertiary"
        >
          <span role="columnheader" className="min-w-0 flex-1">
            Branch
          </span>
          <span role="columnheader" className="w-32 shrink-0 @max-3xl:w-24">
            State
          </span>
          <span role="columnheader" className="w-32 shrink-0 @max-2xl:hidden">
            Last commit
          </span>
          <span role="columnheader" className="w-32 shrink-0 @max-5xl:hidden">
            Started
          </span>
          <span role="columnheader" className="w-22 shrink-0 text-right">
            Ahead
          </span>
          <span role="columnheader" className="w-22 shrink-0 text-right @max-4xl:hidden">
            Behind
          </span>
          <span role="columnheader" className="w-28 shrink-0 text-right">
            Pull request
          </span>
        </div>
        {rows.map((b) => (
          <div
            key={b.name}
            role="row"
            data-active={(active !== null && active === keyOf(b.name)) || undefined}
            onPointerEnter={() => onActive(keyOf(b.name))}
            onPointerLeave={() => onActive(null)}
            onFocus={() => onActive(keyOf(b.name))}
            onBlur={() => onActive(null)}
            className={cx(
              "relative flex h-11.5 items-center gap-4 border-b border-line-subtle px-6",
              active !== null && active === keyOf(b.name) && "bg-surface-hover",
              rowRing,
            )}
          >
            <span role="cell" className="flex min-w-0 flex-1 items-center gap-2.5">
              <Avatar login={b.login} name={b.author} size={24} />
              <Stretch
                {...opened(b)}
                title={b.name}
                className="min-w-0 truncate type-body-14-medium text-primary"
              >
                {b.name}
              </Stretch>
              <span
                className={cx(
                  "relative z-10 min-w-0 shrink-[999] truncate type-small-13",
                  b.you ? "text-you" : "text-tertiary @max-3xl:hidden",
                )}
              >
                <PersonLink login={b.login}>{b.you ? "You" : b.author}</PersonLink>
              </span>
            </span>
            <span
              role="cell"
              className="flex w-32 shrink-0 items-center gap-2 type-small-13 text-secondary @max-3xl:w-24"
            >
              <StateMark state={b.state} />
              {STATE_WORDS[b.state]}
            </span>
            <span
              role="cell"
              className={cx(
                "w-32 shrink-0 type-small-13 whitespace-nowrap @max-2xl:hidden",
                b.days > 90 ? "text-primary" : "text-secondary",
              )}
            >
              {since(b.at, now)}
            </span>
            <span
              role="cell"
              className="w-32 shrink-0 type-small-13 whitespace-nowrap text-secondary @max-5xl:hidden"
            >
              {b.started === null ? "–" : since(b.started, now)}
            </span>
            <span role="cell" className="w-22 shrink-0 text-right type-body-14 text-primary">
              {grouped(b.ahead)}
            </span>
            <span
              role="cell"
              className="w-22 shrink-0 text-right type-small-13 text-secondary @max-4xl:hidden"
            >
              {grouped(b.behind)}
            </span>
            <span role="cell" className="w-28 shrink-0 text-right type-body-14">
              {b.pull === null ? (
                <span className="text-tertiary">None</span>
              ) : (
                <span className="relative z-10 text-primary">
                  <EntityLink to={to.pull(b.pull)}>#{b.pull}</EntityLink>
                </span>
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Bottom({
  data,
  repo,
  silent,
  changedBy,
  github,
  opened,
  open,
  onOpen,
}: {
  data: Branches;
  repo: string;
  silent: readonly SilentBranch[] | null;
  changedBy?: (branch: SilentBranch) => ReactNode;
  github: string;
  opened: Opened;
  open: BranchesViewProps["open"];
  onOpen?: BranchesViewProps["onOpen"];
}) {
  const gone = data.merged.filter((b) => b.kept === null);
  const kept = keptWords(data.merged);
  const nothing = gone.length === 0;
  const quiet = silent !== null && silent.length > 0;
  const none = kept ?? `Nothing can go: ${data.trunk} holds no merged branch.`;
  if (nothing && !quiet)
    return <p className="px-6 py-3.5 type-small-13 text-tertiary max-sm:px-4">{none}</p>;
  return (
    <div
      className={cx(
        "flex flex-col border-t border-line-default",
        quiet && "lg:grid lg:grid-cols-[minmax(0,732fr)_minmax(0,466fr)]",
      )}
    >
      {nothing ? (
        <p className="px-6 py-3.5 type-small-13 text-tertiary max-sm:order-2 max-sm:px-4">{none}</p>
      ) : (
        <Merged
          data={data}
          gone={gone}
          kept={kept}
          repo={repo}
          all={open === "merged"}
          onOpen={onOpen}
          github={github}
        />
      )}
      {quiet && (
        <Silent
          rows={silent}
          sets={data.commitSets}
          changedBy={changedBy}
          opened={opened}
          all={open === "silent"}
          onOpen={onOpen}
        />
      )}
    </div>
  );
}

function Merged({
  data,
  gone,
  kept,
  repo,
  github,
  all,
  onOpen,
}: {
  data: Branches;
  gone: readonly MergedRow[];
  kept: string | null;
  repo: string;
  github: string;
  all: boolean;
  onOpen?: BranchesViewProps["onOpen"];
}) {
  const rows = all ? gone : gone.slice(0, SHOWN_MERGED);
  const command = deleteCommand(gone.map((b) => b.name));
  const count = gone.length;
  const title = `${grouped(count)} merged ${count === 1 ? "branch" : "branches"} can go`;
  return (
    <section
      aria-label={title}
      className="flex min-w-0 flex-col gap-4 p-6 max-sm:order-2 max-sm:border-t max-sm:border-line-default max-sm:px-4"
    >
      <PaneHeader
        title={title}
        note={`${capital(data.trunk)} already holds everything in ${count === 1 ? "it" : "them"}: merged, squashed or rebased.`}
      />
      {kept !== null && <p className="type-small-13 text-tertiary">{kept}</p>}
      <Command text={command} oneLine className="max-sm:hidden" />
      <div className="flex flex-wrap gap-2 max-sm:hidden">
        <CopyCommand command={command} label="Copy the whole command" primary />
        {count > SHOWN_MERGED && (
          <Button onClick={() => onOpen?.(all ? null : "merged")}>
            {all ? `See ${inWords(SHOWN_MERGED)}` : `See all ${grouped(count)}`}
          </Button>
        )}
      </div>
      <div className="flex flex-col gap-4 sm:hidden">
        <CopyCommand command={command} label="Copy the command" full />
        <p className="type-body-14 text-secondary">
          It runs on a computer, in your copy of {repo}.
        </p>
        {count > SHOWN_MERGED && !all && (
          <button
            type="button"
            onClick={() => onOpen?.("merged")}
            className={cx(
              "flex min-h-12 cursor-pointer items-center gap-1.5 self-start rounded-sm type-body-16-medium text-primary",
              ringInside,
            )}
          >
            See all {grouped(count)}
            <ChevronRight size={18} className="text-tertiary" aria-hidden />
          </button>
        )}
      </div>
      <ul className={cx("flex flex-col", !all && "max-sm:hidden")}>
        {rows.map((b) => (
          <MergedLine key={b.name} row={b} now={data.now} github={github} />
        ))}
      </ul>
    </section>
  );
}

function MergedLine({
  row: b,
  now,
  github,
}: {
  row: MergedRow;
  now: number;
  github: string;
}) {
  const target = useOpenBranch()(b);
  return (
    <li data-row="" className="flex min-h-11 items-center gap-2.5 border-b border-line-subtle">
      <Avatar login={b.login} name={b.author} size={20} />
      <a
        href={target.href ?? treeOf(github, b.name)}
        onClick={target.onClick}
        title={b.name}
        className={cx(
          "min-w-0 flex-1 truncate rounded-sm type-body-14 text-primary no-underline hov:underline",
          ringInside,
        )}
      >
        {b.name}
      </a>
      <span className="w-32 shrink-0 type-small-13 whitespace-nowrap text-secondary max-sm:w-auto">
        {b.how}
        {b.pull !== null && (
          <>
            {" as "}
            <EntityLink to={to.pull(b.pull)}>#{b.pull}</EntityLink>
          </>
        )}
      </span>
      <span className="w-32 shrink-0 text-right type-small-13 whitespace-nowrap text-tertiary max-sm:hidden">
        {since(b.at, now)}
      </span>
    </li>
  );
}

function presenceLine(b: SilentBranch): string {
  const who = b.you ? "You are" : `${b.author} is`;
  if (b.presence === "quiet") return `${who} Quiet`;
  return b.you ? "You have gone" : `${b.author} has gone`;
}

function Silent({
  rows,
  sets,
  changedBy,
  opened,
  all,
  onOpen,
}: {
  rows: readonly SilentBranch[];
  sets: Branches["commitSets"];
  changedBy?: (branch: SilentBranch) => ReactNode;
  opened: Opened;
  all: boolean;
  onOpen?: BranchesViewProps["onOpen"];
}) {
  const shown = all ? rows : rows.slice(0, SHOWN_SILENT);
  const count = rows.length;
  const commits = commitsHeld(rows, sets);
  const theirs =
    commits === null ? "commits" : `${grouped(commits)} ${commits === 1 ? "commit" : "commits"}`;
  const may = rows.every((b) => b.kept === null);
  const title = `${capital(inWords(count))} ${count === 1 ? "branch has" : "branches have"} no Active author`;
  const phone = `${capital(inWords(count))} ${count === 1 ? "has" : "have"} no Active author`;
  const sentence =
    count === 1
      ? `Nobody else has its ${theirs}. ${may ? "Hand it over, or delete it." : "Hand it over."}`
      : `Nobody else has their ${theirs}. ${may ? "Hand each one over, or delete it." : "Hand each one over."}`;
  return (
    <section
      aria-label={title}
      className="flex min-w-0 flex-col gap-5 p-6 max-sm:order-1 max-sm:gap-1 max-sm:px-0 max-sm:pt-6 max-sm:pb-2 lg:border-l lg:border-line-default"
    >
      <PaneHeader title={title} note={sentence} className="max-sm:hidden" />
      <PaneHeader title={phone} note={sentence} className="px-4 pb-1 sm:hidden" />
      <div className="flex flex-col gap-5 max-sm:hidden">
        {shown.map((b) => (
          <div key={b.name} className={cx("relative flex items-start gap-3", rowRing)}>
            <Avatar login={b.login} name={b.author} size={24} />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <Stretch
                {...opened(b)}
                title={b.name}
                className="truncate type-body-14-medium text-primary"
              >
                {b.name}
              </Stretch>
              <span className="flex items-center gap-1.5 type-small-13 text-secondary">
                <Presence state={b.presence} word={false} />
                {presenceLine(b)}
              </span>
              <span className="type-small-13 text-secondary">
                {grouped(b.ahead)} {b.ahead === 1 ? "commit" : "commits"}. {changedBy?.(b)}
              </span>
            </div>
          </div>
        ))}
      </div>
      <div className="divide-y divide-line-subtle sm:hidden">
        {shown.map((b) => (
          <PhoneRow
            key={b.name}
            title={b.name}
            person={person(b)}
            reason={
              <>
                {grouped(b.ahead)} {b.ahead === 1 ? "commit" : "commits"} by{" "}
                {b.you ? "you" : b.author}. {changedBy?.(b)}
              </>
            }
            {...opened(b)}
          />
        ))}
      </div>
      {count > SHOWN_SILENT && (
        <Pressable
          onClick={() => onOpen?.(all ? null : "silent")}
          className={cx(
            "flex min-h-8 cursor-pointer items-center gap-1 self-start rounded-sm type-body-14 text-primary max-sm:min-h-12 max-sm:px-4",
            ringInside,
          )}
        >
          {all ? `Show ${inWords(SHOWN_SILENT)}` : `See all ${grouped(count)}`}
          <ChevronRight size={16} className="text-tertiary" aria-hidden />
        </Pressable>
      )}
    </section>
  );
}
