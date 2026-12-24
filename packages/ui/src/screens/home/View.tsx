import { useLayoutEffect, useRef, useState } from "react";
import {
  GitMerge,
  GitPullRequest,
  MessageTextSquare01,
  ShieldOff,
  UserX01,
  XCircle,
  ChevronRight,
} from "@untitledui/icons";
import type { LatelyFeed, MyRepositories, NeedItem, Needs, PersonDays } from "@commitscape/data";
import {
  cx,
  FeedRow,
  NeedRow,
  Notice,
  PaneHeader,
  PhoneRow,
  Pressable,
  RepositoryTile,
  ringInside,
  Shortcut,
  SkeletonRow,
  useNotify,
  type Icon,
} from "../../ds";
import { NotThere, Shoreline, SmallHill, smallScale, type YearRepository } from "../../drawings";
import { useShortcuts } from "../../keys";
import { Bar } from "../overview/Skeleton";
import { useRows } from "../overview/View";
import { isoDay } from "../overview/series";
import { grouped, plural, word } from "../overview/words";
import {
  age,
  ago,
  clock,
  dayLabel,
  feedHref,
  feedText,
  mostWords,
  needWords,
  repoName,
  sinceTitle,
  waitNote,
  waitTitle,
  when,
  yearTotals,
  yourRepositories,
  type YourRepository,
} from "./words";

const ICON: Record<NeedItem["kind"], Icon> = {
  review: GitPullRequest,
  changes: MessageTextSquare01,
  checks: XCircle,
  approved: GitMerge,
  vulnerable: ShieldOff,
  hotspot: UserX01,
};

const FEED_SHOWN = 10;
const FOOT = 52;

export type HomeViewProps = {
  login: string | null;
  /** The reader's moment in seconds; null until the page is theirs, so no time is drawn on the server. */
  now: number | null;
  needs: Needs | null;
  needsFailed: boolean;
  lately: LatelyFeed | null;
  latelyFailed: boolean;
  repositories: MyRepositories | null;
  repositoriesFailed: boolean;
  days: PersonDays | null;
  daysFailed: boolean;
  offline: boolean;
  onDone: (key: string, done: boolean) => Promise<unknown>;
  onRetry: () => void;
};

function Waits({
  needs,
  failed,
  now,
  offline,
  onDone,
  onRetry,
}: Pick<HomeViewProps, "needs" | "now" | "offline" | "onDone" | "onRetry"> & { failed: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const next = useRef<number | null>(null);
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const notify = useNotify();
  const all = needs?.items ?? [];
  const items = all.filter((i) => !gone.has(i.key));
  const drop = (key: string, on: boolean) =>
    setGone((before) => {
      const after = new Set(before);
      if (on) after.add(key);
      else after.delete(key);
      return after;
    });
  const mark = (key: string, done: boolean) => {
    const after = done ? items : all.filter((i) => !gone.has(i.key) || i.key === key);
    next.current = after.findIndex((i) => i.key === key);
    drop(key, done);
    if (done)
      notify({
        text: "Marked done",
        action: { label: "Undo", onClick: () => latest.current(key, false) },
      });
    onDone(key, done).catch(() => {
      drop(key, !done);
      notify({ kind: "failed", text: "That could not be saved" });
    });
  };
  const latest = useRef(mark);
  useLayoutEffect(() => {
    latest.current = mark;
  });
  useLayoutEffect(() => {
    if (next.current === null) return;
    const rows = [
      ...(root.current?.querySelectorAll<HTMLElement>("[data-need] [data-stretch]") ?? []),
    ].filter((r) => r.offsetParent !== null);
    const row = rows[Math.min(next.current, rows.length - 1)];
    (row ?? root.current?.querySelector<HTMLElement>("#waits-title"))?.focus();
    next.current = null;
  });
  useShortcuts({
    e: () => {
      const key = document.activeElement?.closest("[data-need]")?.getAttribute("data-need");
      if (key && !offline) mark(key, true);
    },
  });
  const title = !needs
    ? "What waits for you"
    : offline && items.length > 0
      ? waitTitle(items.length).replace(/wait(s?) for you$/, "waited for you")
      : waitTitle(items.length);
  const from = needs
    ? needs.repos.length === 0 && items.length === 0
      ? "Nothing is followed yet. Add a repository, and what waits for you shows here."
      : waitNote(
          needs.repos.length,
          needs.checkedAt !== null && now !== null ? ago(needs.checkedAt, now) : null,
        )
    : failed
      ? "It could not be read."
      : "Reading your repositories.";
  return (
    <section ref={root} aria-labelledby="waits-title" className="flex min-w-0 flex-1 flex-col">
      <div className="flex items-end gap-4 px-6 pt-7 pb-5 max-sm:px-4 max-sm:pt-5 max-sm:pb-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1 max-sm:gap-1.5">
          <h2 id="waits-title" tabIndex={-1} className="type-title-28 text-primary outline-none">
            {title}
          </h2>
          <p className="type-body-14 text-secondary">{from}</p>
        </div>
        {items.length > 0 && !offline && (
          <p className="flex shrink-0 items-center gap-1.5 type-small-13 text-tertiary max-sm:hidden">
            <Shortcut>J</Shortcut>
            <Shortcut>K</Shortcut> move
            <Shortcut className="ml-1">E</Shortcut> done
          </p>
        )}
      </div>
      <div className="min-h-85 max-sm:min-h-0">
        {!offline && needs?.github === "kept" && needs.checkedAt !== null && now !== null && (
          <Notice kind="old" action={{ label: "Try again", onClick: onRetry }}>
            GitHub has not answered since {clock(needs.checkedAt)}. This is the list as it was then.
          </Notice>
        )}
        {!offline && needs?.github === "failed" && (
          <Notice kind="failed" action={{ label: "Try again", onClick: onRetry }}>
            GitHub did not answer, so review requests are missing here.
          </Notice>
        )}
        {!offline && needs?.github === "not_asked" && (
          <Notice
            kind="private"
            action={{ label: "Sign in again", href: "/sign-in?next=%2Fdashboard" }}
          >
            Sign in again to see the reviews that wait for you.
          </Notice>
        )}
        {!needs ? (
          failed ? (
            <Notice kind="failed" action={{ label: "Try again", onClick: onRetry }}>
              What waits for you could not be read.
            </Notice>
          ) : (
            <div role="status" aria-busy="true" aria-label="Loading">
              {[0, 1, 2, 3, 4].map((i) => (
                <SkeletonRow key={i} shape="two" />
              ))}
            </div>
          )
        ) : items.length === 0 ? (
          needs.done > 0 && (
            <p className="px-6 pb-6 type-body-14 text-secondary max-sm:px-4">
              {plural(needs.done, "thing is", "things are")} marked done, and{" "}
              {needs.done === 1 ? "comes" : "come"} back when asked again.
            </p>
          )
        ) : (
          <>
            <ul
              data-list
              aria-label="What waits for you"
              className="flex flex-col divide-y divide-line-subtle border-t border-line-default max-sm:hidden"
            >
              {items.map((item, i) => {
                const words = needWords(item);
                return (
                  <li key={item.key} data-need={item.key}>
                    <NeedRow
                      title={words.title}
                      reason={words.reason}
                      where={item.repo}
                      age={now === null ? "" : age(item.at, now)}
                      act={item.kind === "vulnerable"}
                      icon={ICON[item.kind]}
                      href={words.href}
                      action={
                        offline
                          ? undefined
                          : { label: words.action, href: words.href, primary: i === 0 }
                      }
                      onDone={offline ? undefined : () => mark(item.key, true)}
                    />
                  </li>
                );
              })}
            </ul>
            <ul
              data-list
              aria-label="What waits for you"
              className="flex flex-col divide-y divide-line-subtle border-t border-line-default sm:hidden"
            >
              {items.map((item) => {
                const words = needWords(item);
                return (
                  <li key={item.key} data-need={item.key}>
                    <PhoneRow
                      title={words.title}
                      reason={words.reason}
                      where={repoName(item.repo)}
                      age={now === null ? "" : age(item.at, now)}
                      level={item.kind === "vulnerable" ? "act" : "normal"}
                      icon={ICON[item.kind]}
                      href={words.href}
                      onDone={offline ? undefined : () => mark(item.key, true)}
                    />
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}

function Since({
  lately,
  failed,
  now,
}: {
  lately: LatelyFeed | null;
  failed: boolean;
  now: number | null;
}) {
  const [all, setAll] = useState(false);
  const shown = lately?.events.slice(0, all ? undefined : FEED_SHOWN) ?? [];
  const room = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(FEED_SHOWN);
  useLayoutEffect(() => {
    const box = room.current;
    if (!box) return;
    const measure = () => {
      if (all || !window.matchMedia("(min-width: 1280px)").matches) return setFit(shown.length);
      const end = box.getBoundingClientRect().bottom - FOOT;
      let n = 0;
      for (const row of box.querySelectorAll<HTMLElement>("[data-feed]")) {
        if (row.getBoundingClientRect().bottom > end) break;
        n++;
      }
      setFit(Math.max(1, n));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    return () => watch.disconnect();
  }, [shown.length, now, all]);
  const groups: { label: string; events: typeof shown }[] = [];
  if (now !== null)
    for (const event of shown) {
      const label = dayLabel(event.at, now);
      const last = groups.at(-1);
      if (last?.label === label) last.events.push(event);
      else groups.push({ label, events: [event] });
    }
  const shownNow = Math.min(fit, shown.length);
  const hidden = lately ? lately.events.length - shownNow : 0;
  let at = 0;
  return (
    <section
      aria-labelledby="since-title"
      className="relative min-w-0 border-line-default max-xl:border-t max-sm:order-1 xl:w-[clamp(21rem,27vw,30rem)] xl:border-l"
    >
      <div
        ref={room}
        className={cx(
          "flex min-w-0 flex-col gap-3 px-6 pt-7 pb-5 max-sm:gap-1 max-sm:px-4 max-sm:pt-6 max-sm:pb-6 xl:absolute xl:inset-0",
          all ? "xl:overflow-y-auto" : "xl:overflow-hidden",
        )}
      >
        <h2
          id="since-title"
          className="type-heading-16 text-primary max-sm:min-h-8 max-sm:type-heading-20"
        >
          {lately && now !== null
            ? sinceTitle(lately.since, lately.first, now)
            : "Since you were here"}
        </h2>
        {failed && !lately ? (
          <p className="type-body-14 text-secondary">What happened since could not be read.</p>
        ) : !lately || now === null ? (
          <div role="status" aria-busy="true" aria-label="Loading" className="flex flex-col gap-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex gap-3">
                <Bar className="size-6 rounded-full!" />
                <span className="flex min-w-0 flex-1 flex-col gap-2 pt-1">
                  <Bar className="h-3 w-full" />
                  <Bar className="h-2.5 w-30" />
                </span>
              </div>
            ))}
          </div>
        ) : shown.length === 0 ? (
          <p className="type-body-14 text-secondary">Nothing happened in your repositories.</p>
        ) : (
          <>
            {groups.map((group) => (
              <div
                key={group.label}
                className={cx("flex flex-col gap-3 max-sm:gap-0", at >= fit && "invisible")}
              >
                <h3 className="type-small-13 text-tertiary max-sm:hidden">{group.label}</h3>
                <ul className="flex flex-col gap-3 max-sm:gap-1">
                  {group.events.map((event) => {
                    const href = feedHref(event);
                    const text = feedText(event);
                    const index = at++;
                    return (
                      <li
                        key={`${event.kind}:${event.repo}:${event.at}:${event.number ?? event.title}`}
                        data-feed=""
                        data-row={href ? "" : undefined}
                        className={cx("max-sm:py-3.5", index >= fit && "invisible")}
                      >
                        <FeedRow
                          person={
                            event.who && event.kind !== "release"
                              ? { name: event.who, login: event.who }
                              : undefined
                          }
                          text={
                            href ? (
                              <Pressable
                                href={href}
                                className={cx(
                                  "rounded-sm text-primary no-underline hov:underline",
                                  ringInside,
                                )}
                              >
                                {text}
                              </Pressable>
                            ) : (
                              text
                            )
                          }
                          when={
                            <>
                              {group.label !== "Today" && (
                                <span className="sm:hidden">{group.label}, </span>
                              )}
                              {when(event, now)}
                            </>
                          }
                        />
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            {(hidden > 0 || all) && (
              <button
                type="button"
                aria-expanded={all}
                onClick={() => setAll(!all)}
                className={cx(
                  "w-max cursor-pointer rounded-sm type-small-13 text-primary underline underline-offset-4 max-sm:min-h-11",
                  !all && "xl:absolute xl:bottom-5",
                  ringInside,
                )}
              >
                {all ? "Show fewer" : `Show ${grouped(hidden)} more`}
              </button>
            )}
            {(all || hidden <= 0) && lately.more > 0 && (
              <p className="type-small-13 text-tertiary">
                {grouped(lately.more)} older {lately.more === 1 ? "one is" : "ones are"} not listed
                here.
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function Year({
  days,
  failed,
  login,
  onRetry,
}: {
  days: PersonDays | null;
  failed: boolean;
  login: string | null;
  onRetry: () => void;
}) {
  const totals = days ? yearTotals(days) : null;
  const repositories: YearRepository[] = days
    ? [
        ...days.repositories.map((r) => ({
          id: `${r.owner}/${r.name}`,
          name: r.name,
          made: r.made,
          reviewed: r.reviewed,
        })),
        ...(days.others.repositories
          ? [
              {
                id: "others",
                name: `${grouped(days.others.repositories)} more`,
                made: days.made.map(
                  (n, i) => n - days.repositories.reduce((a, r) => a + (r.made[i] ?? 0), 0),
                ),
                reviewed: days.reviewed.map(
                  (n, i) => n - days.repositories.reduce((a, r) => a + (r.reviewed[i] ?? 0), 0),
                ),
              },
            ]
          : []),
      ]
    : [];
  const only = days?.source === "stored" ? " Only repositories read here are counted." : "";
  const note = `What you made stands above the line, one layer a repository. What you reviewed lies below it, on the same scale.${only}`;
  const phoneNote = `What you made stands above the line, what you reviewed lies below it.${only}`;
  return (
    <section
      aria-labelledby="year-title"
      className="flex flex-col gap-4 border-b border-line-default p-6 max-sm:border-t max-sm:border-b-0 max-sm:px-4"
    >
      <PaneHeader
        lead
        id="year-title"
        title={
          totals ? (
            <>
              <span className="max-sm:hidden">{totals.title}</span>
              <span className="sm:hidden">{totals.count}</span>
            </>
          ) : (
            "Your year"
          )
        }
        note={
          <>
            <span className="max-sm:hidden">{note}</span>
            <span className="sm:hidden">{phoneNote}</span>
          </>
        }
        link={login ? { label: "Your profile", href: `/u/${login}` } : undefined}
        className="max-sm:[&>a]:hidden"
      />
      {!days || !totals ? (
        failed ? (
          <Notice kind="failed" action={{ label: "Try again", onClick: onRetry }}>
            Your year could not be read.
          </Notice>
        ) : (
          <div className="h-85 overflow-hidden max-sm:h-50">
            <NotThere shape="hills" height={340} label="Loading your year" />
          </div>
        )
      ) : (
        <div className="flex min-h-85 items-center gap-6 max-sm:min-h-50">
          <div className="min-w-0 flex-1">
            {[
              { className: "max-sm:hidden", amp: 230, width: 810, head: 30, peak: true },
              { className: "sm:hidden", amp: 146, width: 358, head: 8, peak: false },
            ].map((size) => (
              <div key={size.width} className={size.className}>
                <Shoreline
                  repositories={repositories}
                  start={isoDay(days.firstDay)}
                  ramp="you"
                  amp={size.amp}
                  width={size.width}
                  head={size.head}
                  peak={size.peak}
                  label={`${totals.title}. ${note}`}
                  emptyNote="Commits, pull requests and reviews show here."
                />
              </div>
            ))}
          </div>
          <dl className="flex w-26 shrink-0 flex-col gap-4 max-sm:hidden">
            {[
              [grouped(totals.made), "commits, pull requests and issues"],
              [
                grouped(totals.reviewed),
                totals.reviewed === 1 ? "review for others" : "reviews for others",
              ],
            ].map(([value, label]) => (
              <div key={label} className="flex flex-col-reverse">
                <dt className="type-small-13 text-secondary">{label}</dt>
                <dd className="type-heading-20 text-primary">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {login && (
        <Pressable
          href={`/u/${login}`}
          className={cx(
            "flex min-h-12 items-center gap-1.5 self-start rounded-sm type-body-16-medium text-primary no-underline sm:hidden",
            ringInside,
          )}
        >
          Your profile
          <ChevronRight size={18} className="text-tertiary" aria-hidden />
        </Pressable>
      )}
    </section>
  );
}

const count = (n: number | null) => (n === null || n === 0 ? "–" : grouped(n));

function Row({ repo, max }: { repo: YourRepository; max: number }) {
  const number = "py-0 pr-0 pl-4 text-right type-small-13 text-secondary";
  return (
    <tr className="h-13 border-t border-line-subtle hov:bg-surface-hover">
      <th scope="row" className="p-0 text-left font-normal">
        <Pressable
          data-stretch=""
          href={`/gh/${repo.owner}/${repo.name}`}
          className={cx("flex min-h-11 items-center gap-3 rounded-sm no-underline", ringInside)}
        >
          <RepositoryTile weeks={repo.weeks} />
          <span className="flex min-w-0 flex-col">
            <span className="truncate type-body-14-medium text-primary">{repo.name}</span>
            <span className="truncate type-small-13 text-tertiary">{repo.owner}</span>
          </span>
        </Pressable>
      </th>
      <td className="truncate py-0 pl-4 type-small-13 text-secondary max-lg:hidden">
        {repo.lastWeek}
      </td>
      <td aria-hidden className="py-0 pl-4 max-[1700px]:hidden">
        {repo.days && (
          <SmallHill
            days={repo.days}
            you
            max={max}
            height={38}
            width={420}
            label={`${repo.name}: what you did each day`}
            empty="Nothing in 12 months"
          />
        )}
      </td>
      <td className={cx(number, "max-sm:hidden")}>{count(repo.commits)}</td>
      <td className={cx(number, "max-lg:hidden")}>{count(repo.pulls)}</td>
      <td className={cx(number, "max-md:hidden")}>{count(repo.reviews)}</td>
      <td className="py-0 pl-4 text-right type-body-14-medium text-primary">{count(repo.year)}</td>
      <td className={cx(number, "max-lg:hidden")}>
        {repo.week === null ? "–" : grouped(repo.week)}
      </td>
      <td className={cx(number, "whitespace-nowrap")}>
        {repo.waiting > 0 && (
          <span className="mr-2 type-small-13 text-you">{grouped(repo.waiting)} for you</span>
        )}
        {repo.open === null ? "–" : grouped(repo.open)}
      </td>
    </tr>
  );
}

function Repositories({
  repositories,
  days,
  failed,
  onRetry,
}: {
  repositories: MyRepositories | null;
  days: PersonDays | null;
  failed: boolean;
  onRetry: () => void;
}) {
  if (!repositories)
    return (
      <section aria-label="Your repositories" className="p-6 max-sm:hidden">
        {failed ? (
          <Notice kind="failed" action={{ label: "Try again", onClick: onRetry }}>
            Your repositories could not be listed.
          </Notice>
        ) : (
          <div role="status" aria-busy="true" aria-label="Loading">
            {[0, 1, 2, 3].map((i) => (
              <SkeletonRow key={i} shape="two" />
            ))}
          </div>
        )}
      </section>
    );
  const { rows, rest, restContributions } = yourRepositories(repositories.repositories, days);
  const total = days ? yearTotals(days).made + yearTotals(days).reviewed : 0;
  const all = repositories.repositories.filter((r) => !r.left).length;
  const note =
    rows.length === 0
      ? all > 0
        ? "A repository you commit to or review in shows here."
        : "Add one, or install the GitHub App, and it shows here."
      : `The ${rows.length === 1 ? "repository" : `${word(rows.length)} repositories`} you worked in most, in 12 months.${
          rest > 0 && restContributions !== null
            ? ` The other ${grouped(rest)} had ${plural(restContributions, "contribution")}.`
            : ""
        }`;
  const head = "pb-2 pl-4 text-right font-normal type-small-13 text-tertiary";
  const max = smallScale(rows.map((r) => r.days ?? []));
  return (
    <section aria-labelledby="repositories-title" className="flex flex-col gap-3 p-6 max-sm:hidden">
      <PaneHeader
        id="repositories-title"
        title={
          rows.length > 0
            ? mostWords(rows, total)
            : all > 0
              ? "None of yours to show yet"
              : "No repositories yet"
        }
        note={note}
        link={{
          label:
            all > 0 && all >= rows.length
              ? `All ${plural(all, "repository", "repositories")}`
              : "Repositories",
          href: "/repositories",
        }}
        className="max-sm:flex-col"
      />
      {rows.length > 0 && (
        <table className="w-full table-fixed border-collapse">
          <thead>
            <tr>
              <th
                scope="col"
                className="w-64 pb-2 text-left font-normal type-small-13 text-tertiary max-sm:w-auto"
              >
                Repository
              </th>
              <th
                scope="col"
                className="pb-2 pl-4 text-left font-normal type-small-13 text-tertiary max-lg:hidden min-[1700px]:w-72"
              >
                Last week in it
              </th>
              <th
                scope="col"
                className="pb-2 pl-4 text-left font-normal type-small-13 text-tertiary max-[1700px]:hidden"
              >
                Each day of 12 months
              </th>
              <th scope="col" className={cx(head, "w-22 max-sm:hidden")}>
                Commits
              </th>
              <th scope="col" className={cx(head, "w-28 max-lg:hidden")}>
                Pull requests
              </th>
              <th scope="col" className={cx(head, "w-22 max-md:hidden")}>
                Reviews
              </th>
              <th scope="col" className={cx(head, "w-24 max-sm:w-20")}>
                12 months
              </th>
              <th scope="col" className={cx(head, "w-24 max-lg:hidden")}>
                This week
              </th>
              <th scope="col" className={cx(head, "w-36 max-sm:w-20")}>
                <span className="max-sm:hidden">Open pull requests</span>
                <span className="sm:hidden">Open</span>
              </th>
            </tr>
          </thead>
          <tbody data-list>
            {rows.map((repo) => (
              <Row key={repo.id} repo={repo} max={max} />
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

/** The first page of the signed-in person: what waits for them, what happened, their year and where it went. */
export function HomeView({
  login,
  now,
  needs,
  needsFailed,
  lately,
  latelyFailed,
  repositories,
  repositoriesFailed,
  days,
  daysFailed,
  offline,
  onDone,
  onRetry,
}: HomeViewProps) {
  const root = useRows();
  return (
    <div ref={root} className="flex flex-col">
      {offline && (
        <Notice kind="offline">You are offline. This is Home as it was last read.</Notice>
      )}
      <div className="flex flex-col border-line-default max-sm:contents sm:border-b xl:flex-row">
        <Waits
          needs={needs}
          failed={needsFailed}
          now={now}
          offline={offline}
          onDone={onDone}
          onRetry={onRetry}
        />
        <Since lately={lately} failed={latelyFailed} now={now} />
      </div>
      <Year days={days} failed={daysFailed} login={login} onRetry={onRetry} />
      <Repositories
        repositories={repositories}
        days={days}
        failed={repositoriesFailed}
        onRetry={onRetry}
      />
    </div>
  );
}
