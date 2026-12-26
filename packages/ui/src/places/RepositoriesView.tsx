import { useState, type ReactNode } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  DotsVertical,
  EyeOff,
  Link01,
  Lock01,
  Pin01,
  Plus,
  RefreshCw01,
  ShieldOff,
  SwitchHorizontal01,
  SwitchVertical01,
} from "@untitledui/icons";
import type { MyRepository, NeedItem } from "@commitscape/data";
import { Button } from "../ds/Button";
import { Choice } from "../ds/Choice";
import { cx, rowRing } from "../ds/cx";
import { IconButton } from "../ds/IconButton";
import { Menu, type MenuChoice } from "../ds/Menu";
import { NoMatch } from "../ds/NoMatch";
import { PhoneField } from "../ds/PhoneField";
import { PhoneTab } from "../ds/PhoneTab";
import { RepositoryTile } from "../ds/RepositoryTile";
import { SearchField } from "../ds/SearchField";
import { Stretch } from "../ds/Stretch";
import { SmallHill } from "../drawings/SmallHill";
import { grouped } from "../format";
import {
  arrange,
  SORTS,
  thingsOf,
  waitingCount,
  weeksOfDays,
  whoseChips,
  type RepoSort,
} from "./repositories";
import { counted, inSentence, waitingWords, waitsIn, whenWords } from "./words";

export type RepositoryActs = {
  onPin: (repo: MyRepository) => void;
  onRead: (repo: MyRepository) => void;
  onLeave: (repo: MyRepository, left: boolean) => void;
  onCopy: (repo: MyRepository) => void;
};

export type RepositoriesViewProps = RepositoryActs & {
  repositories: readonly MyRepository[];
  needs: readonly NeedItem[] | null;
  login: string | null;
  now: number;
  sort: RepoSort;
  whose: string;
  query: string;
  onWhose: (whose: string) => void;
  onQuery: (query: string) => void;
  onAdd: () => void;
};

const GRID =
  "grid grid-cols-[minmax(0,260px)_minmax(0,1fr)_64px_64px_110px_minmax(180px,260px)] items-center gap-x-4 px-6 @max-4xl:grid-cols-[minmax(0,200px)_minmax(0,1fr)_64px_180px]";
const NARROW_OUT = "@max-4xl:hidden";

const pageOf = (r: MyRepository) => `/gh/${r.owner}/${r.name}`;

const yearLabel = (r: MyRepository) =>
  r.commits === null
    ? "Not read"
    : `${counted(r.commits, "commit")} in 12 months${
        r.yourCommits ? `, ${grouped(r.yourCommits)} of them yours` : ""
      }`;

const lastDayWords = (rest: readonly MyRepository[]) => {
  const dated = rest.filter((r) => r.lastCommit !== null).length;
  if (dated === 0) return "";
  return dated === rest.length
    ? " The day beside each is its last change."
    : " A day beside one is its last change.";
};

const isNew = (r: MyRepository) =>
  r.days !== null &&
  r.commits !== null &&
  r.commits > 0 &&
  r.commits <= 5 &&
  r.days.slice(0, -14).every((n) => n === 0);

/** The actions of the page bar: the order the list is in, and adding a repository. */
export function RepositoriesActions({
  sort,
  onSort,
  onAdd,
}: {
  sort: RepoSort;
  onSort: (sort: RepoSort) => void;
  onAdd: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <span className="max-sm:hidden">
        <Menu
          open={open}
          onOpenChange={setOpen}
          label="Order of the list"
          trigger={
            <Button icon={SwitchVertical01} trailing={ChevronDown}>
              {SORTS.find((s) => s.value === sort)!.label}
            </Button>
          }
          items={SORTS.map((s) => ({
            id: s.value,
            label: s.label,
            onSelect: () => onSort(s.value),
          }))}
        />
      </span>
      <Button variant="primary" icon={Plus} onClick={onAdd} className="max-sm:hidden">
        Add a repository
      </Button>
    </>
  );
}

/** Every repository you can open, each as its year, those that wait for you first. */
export function RepositoriesView(props: RepositoriesViewProps) {
  const { repositories, needs, login, now, sort, whose, query } = props;
  const [menu, setMenu] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [showLeft, setShowLeft] = useState(false);
  const kept = repositories.filter((r) => !r.left);
  const { waiting, shown, rest, left } = arrange(repositories, {
    needs,
    login,
    now,
    sort,
    whose,
    query,
  });
  const words = waitingWords(
    arrange(repositories, { needs, login, now, sort, whose: "all", query: "" }).waiting.map(
      (r) => ({
        name: r.name,
        things: waitingCount(r, needs),
      }),
    ),
    kept.length,
  );
  const chips = whoseChips(kept, login);
  const rows = sort === "visit" ? [...waiting, ...shown] : shown;
  const line = (r: MyRepository) => <PhoneLine key={r.id} repo={r} login={login} now={now} />;
  const phone = (r: MyRepository) =>
    waiting.includes(r) ? <PhoneWaiting key={r.id} repo={r} needs={needs} /> : line(r);
  const head = SORTS.find((s) => s.value === sort)!.head;
  const menuOf = (r: MyRepository): (MenuChoice | null)[] => [
    { id: "open", label: "Open", icon: ArrowRight, href: pageOf(r) },
    {
      id: "github",
      label: "Open on GitHub",
      icon: ArrowUpRight,
      href: `https://github.com/${r.owner}/${r.name}`,
      external: true,
    },
    { id: "copy", label: "Copy link", icon: Link01, letter: "y", onSelect: () => props.onCopy(r) },
    null,
    {
      id: "compare",
      label: "Compare with another",
      icon: SwitchHorizontal01,
      href: `/compare?repos=${encodeURIComponent(`${r.owner}/${r.name}`)}`,
    },
    {
      id: "pin",
      label: r.pinned ? "Unpin" : "Pin",
      icon: Pin01,
      letter: "p",
      onSelect: () => props.onPin(r),
    },
    ...(r.state === "gone"
      ? []
      : [
          {
            id: "read",
            label: "Read it again",
            icon: RefreshCw01,
            onSelect: () => props.onRead(r),
          },
        ]),
    null,
    r.left
      ? { id: "back", label: "Bring back", icon: EyeOff, onSelect: () => props.onLeave(r, false) }
      : {
          id: "leave",
          label: "Leave out of this list",
          icon: EyeOff,
          onSelect: () => props.onLeave(r, true),
        },
  ];
  const more = (r: MyRepository) => (
    <Menu
      open={menu === r.id}
      onOpenChange={(open) => setMenu(open ? r.id : null)}
      label={`What to do with ${r.name}`}
      items={menuOf(r)}
      trigger={
        <IconButton
          icon={DotsVertical}
          label={`More for ${r.name}`}
          size="xs"
          className={cx(
            "relative z-10 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100 [@media(hover:none)]:opacity-100",
          )}
        />
      }
    />
  );
  const nothing = rows.length === 0 && (query !== "" || whose !== "all");
  return (
    <div className="@container flex min-w-0 flex-col">
      <div className="flex flex-col gap-5 px-6 pt-7 pb-4 max-sm:gap-2.5 max-sm:px-4 max-sm:pt-4 max-sm:pb-3.5">
        <div className="flex flex-col gap-1">
          <h2 className="type-title-28 text-balance text-primary">{words.title}</h2>
          <p className="type-body-14 text-secondary">{words.line}</p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-4 max-sm:hidden">
          {chips.length > 1 ? (
            <Choice label="Whose" value={whose} options={chips} onChange={props.onWhose} />
          ) : (
            <span />
          )}
          <SearchField
            label="Find by name"
            value={query}
            onChange={props.onQuery}
            className="w-65"
          />
        </div>
        <PhoneField
          label="Find by name"
          value={query}
          onChange={props.onQuery}
          className="sm:hidden"
        />
      </div>
      {chips.length > 1 && (
        <nav
          aria-label="Whose"
          className="flex gap-5 overflow-x-auto border-b border-line-default px-4 sm:hidden"
        >
          {chips.map((chip) => {
            const [label, count] = chip.label.split(/ (?=\d+$)/);
            return (
              <PhoneTab
                key={chip.value}
                label={label!}
                count={Number(count)}
                current={whose === chip.value}
                onClick={() => props.onWhose(chip.value)}
              />
            );
          })}
        </nav>
      )}
      {nothing ? (
        <NoMatch
          className="border-t border-line-default"
          title={query ? `No repository is called “${query}”` : "No repository here"}
          reason="Names of the repositories you can open were searched."
          onClear={() => {
            props.onQuery("");
            props.onWhose("all");
          }}
        />
      ) : (
        <>
          <div className="flex flex-col max-sm:hidden">
            <div
              className={cx(GRID, "h-8.5 border-y border-line-default type-small-13 text-tertiary")}
            >
              <span>{head}</span>
              <span className="truncate" title="Every hill to its own height">
                12 months<span className={NARROW_OUT}> of commits</span>, yours in blue
              </span>
              <span className="text-right">Commits</span>
              <span className={cx("text-right", NARROW_OUT)}>Yours</span>
              <span className={cx("text-right", NARROW_OUT)}>Last change</span>
              <span />
            </div>
            <ul aria-label="Repositories" className="flex flex-col">
              {rows.map((r, i) => (
                <Row
                  key={r.id}
                  repo={r}
                  needs={needs}
                  now={now}
                  last={i === rows.length - 1}
                  waiting={waiting.includes(r)}
                  more={more(r)}
                  onRead={props.onRead}
                />
              ))}
            </ul>
          </div>
          <div className="flex flex-col sm:hidden">
            {sort === "visit" && waiting.map(phone)}
            <div className="flex h-9 items-center gap-3 border-y border-line-default bg-surface-sunken px-4 type-body-14 text-secondary">
              <span className="flex-1">{head}</span>
              <span>Commits in 12 months</span>
            </div>
            {shown.map(sort === "visit" ? line : phone)}
          </div>
        </>
      )}
      {rest.length > 0 && (
        <>
          <div className="flex flex-col gap-2 border-t border-line-default px-4 py-5 max-sm:hidden">
            <div className="flex flex-wrap items-baseline gap-x-2 px-2">
              <h3 className="type-heading-16 text-primary">The other {rest.length}</h3>
              <p className="type-body-14 text-secondary">
                You have not opened them for a month.{lastDayWords(rest)}
              </p>
            </div>
            <ul className="columns-4 gap-6 @max-4xl:columns-2">
              {rest.map((r) => (
                <li
                  key={r.id}
                  data-row=""
                  className={cx(
                    "relative flex h-11 break-inside-avoid items-center gap-3 rounded-md px-2 hover:bg-surface-hover",
                    rowRing,
                  )}
                >
                  <RepositoryTile weeks={r.days ? weeksOfDays(r.days) : null} />
                  <Stretch href={pageOf(r)} className="min-w-0 truncate type-body-14 text-primary">
                    {r.name}
                  </Stretch>
                  {r.private && (
                    <Lock01 size={14} className="shrink-0 text-tertiary" aria-label="Private" />
                  )}
                  <span className="flex-1" />
                  <span className="shrink-0 type-small-13 text-tertiary">
                    {r.lastCommit === null ? "Not read" : whenWords(r.lastCommit, now)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-col sm:hidden">
            {all ? (
              rest.map((r) => <PhoneLine key={r.id} repo={r} login={login} now={now} />)
            ) : (
              <button
                type="button"
                onClick={() => setAll(true)}
                className="flex h-13 items-center gap-1 pr-4 pl-16 type-body-16-medium text-primary"
              >
                The other {rest.length}
                <ChevronRight size={18} className="text-tertiary" aria-hidden />
              </button>
            )}
          </div>
        </>
      )}
      {left.length > 0 && (
        <div className="flex flex-col border-t border-line-default px-6 py-3 max-sm:px-4">
          <button
            type="button"
            aria-expanded={showLeft}
            onClick={() => setShowLeft(!showLeft)}
            className="w-max type-small-13 text-secondary hover:underline max-sm:min-h-11"
          >
            {counted(left.length, "repository", "repositories")} left out of this list
          </button>
          {showLeft && (
            <ul className="flex flex-col pt-1">
              {left.map((r) => (
                <li key={r.id} className="flex min-h-11 items-center gap-3">
                  <RepositoryTile weeks={r.days ? weeksOfDays(r.days) : null} />
                  <a
                    href={pageOf(r)}
                    className="min-w-0 flex-1 truncate type-body-14 text-primary no-underline hover:underline"
                  >
                    {r.owner}/{r.name}
                  </a>
                  <Button size="xs" variant="tertiary" onClick={() => props.onLeave(r, false)}>
                    Bring back
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="border-t border-line-default p-4 sm:hidden">
        <Button size="lg" full icon={Plus} onClick={props.onAdd}>
          Add a repository
        </Button>
      </div>
    </div>
  );
}

function Name({ repo, big }: { repo: MyRepository; big: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <RepositoryTile weeks={repo.days ? weeksOfDays(repo.days) : null} size={big ? 40 : 28} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-1.5">
          <Stretch
            href={pageOf(repo)}
            className={cx(
              "min-w-0 truncate text-primary",
              big ? "type-heading-16" : "type-body-14-medium",
            )}
          >
            {repo.name}
          </Stretch>
          {repo.private && (
            <Lock01 size={14} className="shrink-0 text-tertiary" aria-label="Private" />
          )}
          {repo.pinned && (
            <Pin01 size={14} className="shrink-0 text-tertiary" aria-label="Pinned" />
          )}
        </span>
        <span className="truncate type-small-13 text-tertiary">{repo.owner}</span>
      </span>
    </span>
  );
}

function Hill({ repo, height }: { repo: MyRepository; height: number }) {
  if (repo.state === "gone")
    return (
      <p className="type-small-13 text-secondary" style={{ minHeight: height }}>
        GitHub has nothing under this name any more.
        {repo.readAt === null ? "" : ` The Report of ${readDay(repo.readAt)} is still here.`}
      </p>
    );
  if (repo.days === null)
    return (
      <p className="flex items-center type-small-13 text-secondary" style={{ height }}>
        {repo.state === "failed"
          ? "The last read failed."
          : repo.state === "reading" || repo.state === "queued"
            ? "Being read for the first time."
            : "Not read yet."}
      </p>
    );
  return (
    <SmallHill
      days={repo.days}
      mine={repo.yours ?? undefined}
      you={repo.commits !== null && repo.commits > 0 && repo.yourCommits === repo.commits}
      height={height}
      label={yearLabel(repo)}
      width={560}
    />
  );
}

const MONTH_DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

const readDay = (at: number) => MONTH_DAY.format(at * 1000);

function Row({
  repo,
  needs,
  now,
  waiting,
  last,
  more,
  onRead,
}: {
  repo: MyRepository;
  needs: readonly NeedItem[] | null;
  now: number;
  waiting: boolean;
  last: boolean;
  more: ReactNode;
  onRead: (repo: MyRepository) => void;
}) {
  const count = waitingCount(repo, needs);
  const things = waitsIn(thingsOf(repo, needs), pageOf(repo)) ?? {
    reason: null,
    action: "See them",
    href: `${pageOf(repo)}?screen=pulls`,
  };
  const act = needs?.some((n) => n.repo.toLowerCase() === repo.id && n.kind === "vulnerable");
  const gone = repo.state === "gone";
  return (
    <li
      data-row=""
      className={cx(
        GRID,
        "group relative hover:bg-surface-hover",
        waiting ? "min-h-26 py-3.5" : "min-h-14",
        !last && "border-b border-line-subtle",
        rowRing,
      )}
    >
      <Name repo={repo} big={waiting} />
      <span className="min-w-0">
        <Hill repo={repo} height={waiting ? 76 : 44} />
      </span>
      <Figure value={gone ? null : repo.commits} />
      <Figure value={gone ? null : repo.yourCommits} tone="text-you" className={NARROW_OUT} />
      <span className={cx("text-right type-small-13 text-secondary", NARROW_OUT)}>
        {gone || repo.lastCommit === null ? "" : whenWords(repo.lastCommit, now)}
      </span>
      <span className="flex min-w-0 items-center justify-end gap-1">
        {waiting ? (
          <span className="flex min-w-0 flex-col items-end gap-1.5">
            <span className="flex items-center gap-1.5 type-body-14-medium text-primary">
              {act && <ShieldOff size={16} className="text-act" aria-hidden />}
              {count} {count === 1 ? "waits" : "wait"} for you
            </span>
            {things.reason && <span className="type-small-13 text-secondary">{things.reason}</span>}
            <Button size="xs" href={things.href} className="relative z-10">
              {things.action}
            </Button>
          </span>
        ) : repo.state === "reading" ? (
          <Reading progress={repo.progress} />
        ) : repo.state === "queued" ? (
          <span className="type-small-13 text-secondary">Waiting to be read</span>
        ) : repo.state === "failed" || repo.state === "unread" ? (
          <Button size="xs" onClick={() => onRead(repo)} className="relative z-10">
            {repo.state === "failed" ? "Try again" : "Read it"}
          </Button>
        ) : gone ? (
          <Button
            size="xs"
            variant="tertiary"
            href={`https://github.com/search?type=repositories&q=${encodeURIComponent(repo.name)}`}
            className="relative z-10"
          >
            Find its new name
          </Button>
        ) : isNew(repo) ? (
          <span className="type-small-13 text-secondary">
            New, {counted(repo.commits ?? 0, "commit")} so far
          </span>
        ) : null}
        {more}
      </span>
    </li>
  );
}

function Figure({
  value,
  tone = "text-primary",
  className,
}: {
  value: number | null;
  tone?: string;
  className?: string;
}) {
  return (
    <span
      className={cx(
        "text-right type-body-14 whitespace-nowrap",
        value ? tone : "text-tertiary",
        className,
      )}
    >
      {value === null ? "–" : value ? grouped(value) : "–"}
    </span>
  );
}

function Reading({ progress }: { progress: number | null }) {
  const at = Math.round(progress ?? 0);
  return (
    <span className="flex items-center gap-2 type-small-13 whitespace-nowrap text-secondary">
      <span
        role="progressbar"
        aria-label="Read so far"
        aria-valuenow={at}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-1 w-16 overflow-hidden rounded-full bg-data-track"
      >
        <span className="block h-full bg-data-amount-5" style={{ width: `${at}%` }} />
      </span>
      about {at}% read
    </span>
  );
}

function PhoneWaiting({ repo, needs }: { repo: MyRepository; needs: readonly NeedItem[] | null }) {
  const count = waitingCount(repo, needs);
  const things = waitsIn(thingsOf(repo, needs), pageOf(repo));
  const act = needs?.some((n) => n.repo.toLowerCase() === repo.id && n.kind === "vulnerable");
  return (
    <div
      data-row=""
      className={cx("relative flex gap-3 border-b border-line-subtle px-4 py-3.5", rowRing)}
    >
      <RepositoryTile weeks={repo.days ? weeksOfDays(repo.days) : null} size={36} />
      <span className="flex min-w-0 flex-1 flex-col">
        <Stretch
          href={things?.href ?? `${pageOf(repo)}?screen=pulls`}
          className="truncate type-body-16-medium text-primary"
        >
          {repo.name}
        </Stretch>
        <span className="type-body-16 text-primary">
          {counted(count, "thing")} {count === 1 ? "waits" : "wait"}
        </span>
        {things && (
          <span className={cx("type-small-13", act ? "text-act" : "text-secondary")}>
            {things.reason}
          </span>
        )}
      </span>
      <ChevronRight size={18} className="mt-2.5 shrink-0 text-tertiary" aria-hidden />
    </div>
  );
}

function PhoneLine({
  repo,
  login,
  now,
}: {
  repo: MyRepository;
  login: string | null;
  now: number;
}) {
  const yours = repo.account.toLowerCase() === login?.toLowerCase();
  const when = repo.lastCommit === null ? null : inSentence(whenWords(repo.lastCommit, now));
  const sub =
    repo.state === "gone"
      ? "Gone from GitHub"
      : repo.state === "reading"
        ? `Being read, about ${Math.round(repo.progress ?? 0)}%`
        : [yours ? "Yours" : repo.owner, when ?? (repo.state === "queued" ? "queued" : "not read")]
            .filter(Boolean)
            .join(", ");
  return (
    <div
      data-row=""
      className={cx(
        "relative flex min-h-17 items-center gap-3 border-b border-line-subtle px-4",
        rowRing,
      )}
    >
      <RepositoryTile weeks={repo.days ? weeksOfDays(repo.days) : null} size={36} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-center gap-1.5">
          <Stretch href={pageOf(repo)} className="truncate type-body-16-medium text-primary">
            {repo.name}
          </Stretch>
          {repo.private && (
            <Lock01 size={14} className="shrink-0 text-tertiary" aria-label="Private" />
          )}
        </span>
        <span className="truncate type-small-13 text-secondary">{sub}</span>
      </span>
      {repo.state === "gone" ? (
        <a
          href={`https://github.com/search?type=repositories&q=${encodeURIComponent(repo.name)}`}
          className="relative z-10 flex h-11 items-center type-body-16-medium text-primary no-underline"
        >
          Find it
        </a>
      ) : repo.state === "reading" ? (
        <span
          role="progressbar"
          aria-label="Read so far"
          aria-valuenow={Math.round(repo.progress ?? 0)}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-1.5 w-37 overflow-hidden rounded-full bg-data-track"
        >
          <span
            className="block h-full bg-data-amount-5"
            style={{ width: `${repo.progress ?? 0}%` }}
          />
        </span>
      ) : (
        <>
          <span className="w-23 shrink-0">{repo.days && <Hill repo={repo} height={36} />}</span>
          <span className="w-11 shrink-0 text-right type-body-16 text-primary">
            {repo.commits === null ? "–" : grouped(repo.commits)}
          </span>
        </>
      )}
    </div>
  );
}
