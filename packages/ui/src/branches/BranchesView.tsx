import { useState, type MouseEvent, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Copy01, Check } from "@untitledui/icons";
import { copyText } from "../clipboard";
import { Drift } from "../drawings/Drift";
import type { DriftBranch } from "../drawings/drift-geometry";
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
import {
  capital,
  deleteCommand,
  headline,
  inWords,
  note,
  RANKED_FIRST,
  RANKED_OVER,
  RANKED_STEP,
  since,
  STATE_WORDS,
  type BranchRow,
  type Branches,
  type MergedRow,
  type OpenState,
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
  filter?: BranchFilter;
  more?: number;
  open?: "all" | "merged" | "silent" | null;
  onFind?: (find: string) => void;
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

function useOpenBranch(github: string) {
  const { go, href } = useTo();
  return (b: { name: string; pull: number | null }) => {
    const inside = b.pull === null ? undefined : href(to.pull(b.pull));
    return inside === undefined
      ? { href: treeOf(github, b.name) }
      : {
          href: inside,
          onClick: (e: MouseEvent) => {
            if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            go(to.pull(b.pull ?? 0));
          },
        };
  };
}

const person = (b: { author: string; login: string | null }) => ({
  name: b.author,
  login: b.login,
});

const words = (find: string) => find.trim().toLowerCase();

function matches(b: BranchRow, find: string): boolean {
  const wanted = words(find);
  return (
    b.name.toLowerCase().includes(wanted) ||
    b.author.toLowerCase().includes(wanted) ||
    (b.login ?? "").toLowerCase().includes(wanted)
  );
}

/** The Branches page: the finding, every open branch as land drifting off main, the list, what can be deleted and what nobody is on. */
export function BranchesView({
  data,
  github,
  repo,
  silent,
  changedBy,
  forks = null,
  find = "",
  filter = "all",
  more = 0,
  open = null,
  onFind,
  onFilter,
  onMore,
  onOpen,
}: BranchesViewProps) {
  const [active, setActive] = useState<string | null>(null);
  const opened = useOpenBranch(github);
  const { go, href } = useTo();
  const ranked = data.open.length > RANKED_OVER;
  const filtered = data.open.filter(
    (b) => (filter === "all" || b.state === filter) && matches(b, find),
  );
  const sorted = ranked ? [...filtered].sort((a, b) => b.ahead - a.ahead) : filtered;
  const rows = ranked ? sorted.slice(0, RANKED_FIRST + more * RANKED_STEP) : sorted;
  const left = sorted.length - rows.length;
  const searching = words(find) !== "";
  const alone = data.open.length === 1;
  const mine = !alone && data.open.some((b) => b.you);
  const drawn: DriftBranch[] = data.open.map((b) => ({
    name: b.name,
    ahead: b.ahead,
    days: b.days,
    state: b.state,
    mine: b.you,
  }));
  const byName = new Map(data.open.map((b) => [b.name, b]));
  const describe = (d: DriftBranch) => {
    const b = byName.get(d.name);
    return {
      title: d.name,
      detail: b
        ? `${b.author}, ${grouped(b.ahead)} ${b.ahead === 1 ? "commit" : "commits"} ahead, the last ${since(b.at, data.anchor)}`
        : undefined,
    };
  };
  const select = (name: string) => {
    const b = byName.get(name);
    if (!b) return;
    if (b.pull !== null && href(to.pull(b.pull)) !== undefined) go(to.pull(b.pull));
    else window.location.assign(treeOf(github, name));
  };
  const label = `Every open branch of ${repo} by its last commit: ${(
    ["flight", "waiting", "abandoned"] as const
  )
    .map((s) => `${grouped(data.open.filter((b) => b.state === s).length)} ${STATE_WORDS[s]}`)
    .join(", ")}.`;
  const drawing = (phone: boolean) => (
    <Drift
      label={label}
      branches={drawn}
      height={phone ? (alone ? 440 : 800) : alone ? 300 : 460}
      down={phone}
      width={phone ? 390 : 1198}
      zones
      trunk={data.trunk}
      active={active}
      onActive={setActive}
      onSelect={select}
      describe={describe}
    />
  );
  const listed = open === "all" || searching;
  return (
    <div className="flex w-full min-w-0 flex-col">
      <header className="flex items-end gap-6 px-6 pt-7 pb-5 max-sm:px-4 max-sm:pt-5">
        <div className="flex min-w-0 flex-1 flex-col gap-1 max-sm:gap-1.5">
          <h2 className="type-title-28 text-primary">{headline(data)}</h2>
          <p className="type-body-14 text-secondary">{note(data)}</p>
        </div>
        {mine && <Key className="max-sm:hidden" />}
      </header>
      <div className="border-y border-line-default max-sm:border-b-0">
        <div className="max-sm:hidden">{drawing(false)}</div>
        <div className="sm:hidden">{drawing(true)}</div>
      </div>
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
      {ranked && (
        <div className="flex min-h-14 flex-wrap items-center gap-x-6 gap-y-2 px-6 py-2 max-sm:px-4">
          <h3 className="min-w-0 flex-1 type-heading-16 text-primary">
            {listTitle(filtered.length, filter, searching ? find : "")}
          </h3>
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
            title={searching ? `No branch matches “${find}”` : "No branch is in this state"}
            reason="Nothing open has that in its name or its author."
            onClear={() => {
              onFind?.("");
              onFilter?.("all");
            }}
          />
        ) : (
          <>
            <Table
              rows={rows}
              anchor={data.anchor}
              active={active}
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
                    reason={`${STATE_WORDS[b.state]}. ${grouped(b.ahead)} ahead by ${b.you ? "you" : b.author}, the last ${since(b.at, data.anchor)}.`}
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

function listTitle(count: number, filter: BranchFilter, find: string): string {
  if (find)
    return `${grouped(count)} ${count === 1 ? "branch matches" : "branches match"} “${find}”`;
  const kind = filter === "all" ? "" : ` ${STATE_WORDS[filter]}`;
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
  anchor,
  active,
  onActive,
  opened,
}: {
  rows: readonly BranchRow[];
  anchor: number;
  active: string | null;
  onActive: (name: string | null) => void;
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
            data-active={active === b.name || undefined}
            onPointerEnter={() => onActive(b.name)}
            onPointerLeave={() => onActive(null)}
            onFocus={() => onActive(b.name)}
            onBlur={() => onActive(null)}
            className={cx(
              "relative flex h-11.5 items-center gap-4 border-b border-line-subtle px-6",
              active === b.name && "bg-surface-hover",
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
              {since(b.at, anchor)}
            </span>
            <span
              role="cell"
              className="w-32 shrink-0 type-small-13 whitespace-nowrap text-secondary @max-5xl:hidden"
            >
              {b.started === null ? "–" : since(b.started, anchor)}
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
  const nothing = data.merged.length === 0;
  const quiet = silent !== null && silent.length > 0;
  if (nothing && !quiet)
    return (
      <p className="px-6 py-3.5 type-small-13 text-tertiary max-sm:px-4">
        Nothing can go: {data.trunk} holds no merged branch.
      </p>
    );
  return (
    <div
      className={cx(
        "flex flex-col border-t border-line-default",
        quiet && "lg:grid lg:grid-cols-[minmax(0,732fr)_minmax(0,466fr)]",
      )}
    >
      {nothing ? (
        <p className="px-6 py-3.5 type-small-13 text-tertiary max-sm:order-2 max-sm:px-4">
          Nothing can go: {data.trunk} holds no merged branch.
        </p>
      ) : (
        <Merged data={data} repo={repo} all={open === "merged"} onOpen={onOpen} github={github} />
      )}
      {quiet && (
        <Silent
          rows={silent}
          changedBy={changedBy}
          opened={opened}
          all={open === "silent"}
          onOpen={onOpen}
        />
      )}
    </div>
  );
}

function CopyCommand({
  command,
  label,
  primary,
  full,
}: {
  command: string;
  label: string;
  primary?: boolean;
  full?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <>
      <Button
        variant={primary ? "primary" : "secondary"}
        size={full ? "lg" : "sm"}
        full={full}
        icon={copied ? Check : Copy01}
        onClick={() =>
          void copyText(command).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          })
        }
      >
        {copied ? "Copied" : label}
      </Button>
      <span role="status" className="sr-only">
        {copied ? "The command is on the clipboard" : ""}
      </span>
    </>
  );
}

function Merged({
  data,
  repo,
  github,
  all,
  onOpen,
}: {
  data: Branches;
  repo: string;
  github: string;
  all: boolean;
  onOpen?: BranchesViewProps["onOpen"];
}) {
  const rows = all ? data.merged : data.merged.slice(0, SHOWN_MERGED);
  const command = deleteCommand(data.merged.map((b) => b.name));
  const count = data.merged.length;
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
          <MergedLine key={b.name} row={b} anchor={data.anchor} github={github} />
        ))}
      </ul>
    </section>
  );
}

function MergedLine({
  row: b,
  anchor,
  github,
}: {
  row: MergedRow;
  anchor: number;
  github: string;
}) {
  return (
    <li data-row="" className="flex min-h-11 items-center gap-2.5 border-b border-line-subtle">
      <Avatar login={b.login} name={b.author} size={20} />
      <a
        href={treeOf(github, b.name)}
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
      <span className="w-20 shrink-0 text-right type-small-13 whitespace-nowrap text-tertiary max-sm:hidden">
        {since(b.at, anchor)}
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
  changedBy,
  opened,
  all,
  onOpen,
}: {
  rows: readonly SilentBranch[];
  changedBy?: (branch: SilentBranch) => ReactNode;
  opened: Opened;
  all: boolean;
  onOpen?: BranchesViewProps["onOpen"];
}) {
  const shown = all ? rows : rows.slice(0, SHOWN_SILENT);
  const count = rows.length;
  const commits = rows.reduce((n, b) => n + b.ahead, 0);
  const title = `${capital(inWords(count))} ${count === 1 ? "branch has" : "branches have"} no Active author`;
  const phone = `${capital(inWords(count))} ${count === 1 ? "has" : "have"} no Active author`;
  const sentence =
    count === 1
      ? `Nobody else has its ${grouped(commits)} ${commits === 1 ? "commit" : "commits"}. Hand it over, or delete it.`
      : `Nobody else has their ${grouped(commits)} commits. Hand each one over, or delete it.`;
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
