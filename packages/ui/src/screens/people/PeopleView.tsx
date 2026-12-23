import { useMemo, useRef, type ComponentType, type ReactNode } from "react";
import { ChevronDown, ChevronRight, ChevronUp } from "@untitledui/icons";
import type { Crowd, Life as CrowdLife, Outline } from "@commitscape/data";
import {
  Button,
  cx,
  NoMatch,
  PaneHeader,
  PhoneTab,
  Presence,
  Pressable,
  ringInside,
  SkeletonRow,
  useListKeys,
} from "../../ds";
import { lifeScale } from "../../drawings";
import { date, grouped } from "../../format";
import { LivesHead, LivesRows, PhoneLives, type Opens, type Sheet } from "./Lives";
import {
  firstRows,
  lifeOf,
  rowOfLife,
  rowOfListed,
  TWELVE,
  weekOf,
  type Listed,
  type Row,
  type RowContext,
} from "./lines";
import { JoinedPane } from "./JoinedPane";
import { ReviewsPane, type Reviewers, type Reviewing } from "./ReviewsPane";
import { chunks, matches, type PeopleState, type Presence as State } from "./state";
import {
  busFactorTitle,
  firstName,
  peopleTitle,
  presenceNote,
  restNote,
  windowName,
} from "./words";

/** Reads the Lives of some people and hands them to what draws them. */
export type ReadLives = ComponentType<{
  ids: number[];
  children: (lives: ReadonlyMap<number, CrowdLife>) => ReactNode;
}>;

export type PeopleViewProps = {
  repo: string;
  crowd: Crowd;
  window: string;
  since: number | null;
  anchor: number;
  reader: CrowdLife | null;
  context: RowContext;
  directory: readonly Listed[] | null;
  reviews: Reviewing;
  reviewers: Reviewers;
  left: Outline["left_behind"];
  view: PeopleState;
  onView: (change: Partial<PeopleState>) => void;
  links: Opens & { folder: (path: string) => string | undefined };
  Lives: ReadLives;
};

const CHUNK = 50;

const MARKS_SHOWN = 96;

const PHONE_SHOWN = 6;

const STATES: [State, string][] = [
  ["active", "Active"],
  ["quiet", "Quiet"],
  ["gone", "Gone"],
];

const BAR_TONE: Record<State, string> = {
  active: "bg-data-amount-5",
  quiet: "bg-data-amount-3",
  gone: "bg-data-track",
};

/** Who is still here: a mark a person, or a bar when they are too many to mark. */
export function Standing({
  crowd,
}: {
  crowd: Pick<Crowd, "active" | "quiet" | "gone" | "people">;
}) {
  const marks = crowd.people <= MARKS_SHOWN;
  return (
    <div className="flex shrink-0 flex-col gap-2.5">
      {!marks && (
        <div aria-hidden className="flex h-3.5 w-105 gap-0.5">
          {STATES.map(([state]) => (
            <span
              key={state}
              className={cx("h-full min-w-0.5 rounded-[2px]", BAR_TONE[state])}
              style={{ flexGrow: crowd[state], flexBasis: 0 }}
            />
          ))}
        </div>
      )}
      <ul className={cx("flex flex-wrap", marks ? "gap-3.5" : "w-105 justify-between gap-3")}>
        {STATES.filter(([state]) => crowd[state] > 0 || !marks).map(([state, word]) => (
          <li key={state} className="flex flex-col gap-1.5">
            <span className="flex items-baseline gap-2">
              <span
                className={cx(marks ? "type-figure-20" : "type-body-14-medium", "text-primary")}
              >
                {grouped(crowd[state])}
              </span>
              <span className={cx(marks ? "type-body-14" : "type-small-13", "text-secondary")}>
                {word}
              </span>
            </span>
            {marks && (
              <span aria-hidden className="flex max-w-60 flex-wrap gap-0.5">
                {Array.from({ length: crowd[state] }, (_, i) => (
                  <Presence key={i} state={state} word={false} />
                ))}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Lead({ crowd, repo }: { crowd: Crowd; repo: string }) {
  const note = presenceNote(crowd);
  return (
    <div className="flex items-end gap-8 px-6 pt-7 pb-5 max-lg:flex-col max-lg:items-start max-lg:gap-4 max-sm:hidden">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h2 className="type-title-28 text-balance text-primary">{peopleTitle(crowd, repo)}</h2>
        <p className="type-body-14 text-secondary">
          {note && (
            <>
              {note}
              <br />
            </>
          )}
          A line is one person’s commits, thicker where a week had more.
        </p>
      </div>
      <Standing crowd={crowd} />
    </div>
  );
}

export function listedOfLife(l: CrowdLife): Listed {
  return {
    person: l.person,
    first: l.first,
    last: l.last,
    commits: l.commits,
    inWindow: l.in_window,
    state: l.state,
  };
}

type PartProps = {
  listed: readonly Listed[];
  known: ReadonlyMap<number, CrowdLife>;
  context: RowContext;
  windowCommits: number;
  children: (rows: Row[]) => ReactNode;
};

function PartRows({
  listed,
  known,
  found,
  context,
  windowCommits,
  children,
}: PartProps & { found: ReadonlyMap<number, CrowdLife> }) {
  const rows = useMemo(
    () =>
      listed.map((l) => {
        const life = known.get(l.person.id) ?? found.get(l.person.id);
        return life ? rowOfLife(life, context) : rowOfListed(l, windowCommits, context);
      }),
    [listed, known, found, context, windowCommits],
  );
  return children(rows);
}

/** A part of a long list: its Lives are read when it is drawn, and it is laid out only near the screen. */
export function Part({ Lives, height, ...rest }: PartProps & { Lives: ReadLives; height: number }) {
  const wanted = rest.listed.filter((l) => !rest.known.has(l.person.id)).map((l) => l.person.id);
  return (
    <div
      style={{
        contentVisibility: "auto",
        containIntrinsicSize: `auto ${rest.listed.length * height}px`,
      }}
    >
      {wanted.length ? (
        <Lives ids={wanted}>{(found) => <PartRows {...rest} found={found} />}</Lives>
      ) : (
        <PartRows {...rest} found={rest.known} />
      )}
    </div>
  );
}

export const Coming = () => (
  <div aria-busy="true" aria-label="Loading the list">
    {Array.from({ length: 6 }, (_, i) => (
      <SkeletonRow key={i} shape="two" />
    ))}
  </div>
);

/** People of a repository of up to a thousand: the finding, a Life a person, who reviews whom and who came and went. */
export function PeopleView(props: PeopleViewProps) {
  const { crowd, repo, window, since, reader, context, directory, view, onView, links, Lives } =
    props;
  const list = useRef<HTMLDivElement>(null);
  useListKeys(list);
  const byId = useMemo(() => new Map(crowd.lives.map((l) => [l.person.id, l])), [crowd.lives]);
  const max = useMemo(
    () => lifeScale(crowd.lives.map((l) => lifeOf(rowOfLife(l, context), crowd.weeks))),
    [crowd.lives, crowd.weeks, context],
  );
  const sheet: Sheet = {
    weeksStart: crowd.weeks_start,
    weeks: crowd.weeks,
    max,
    window:
      since === null ? undefined : [weekOf(since, crowd.weeks_start, crowd.weeks), crowd.weeks],
    columns: {
      window: windowName(window) ?? "Share",
      reviews: props.reviews !== null && props.reviews !== "failed" && props.reviews.read,
      all: true,
    },
  };
  const first = useMemo(
    () => firstRows(byId, crowd.busiest, reader).map((l) => rowOfLife(l, context)),
    [byId, crowd.busiest, reader, context],
  );
  const holdsAll = crowd.people <= crowd.lives.length;
  const everyone = useMemo(
    () => (holdsAll ? crowd.lives.map(listedOfLife) : directory),
    [holdsAll, crowd.lives, directory],
  );
  const rest = useMemo(() => {
    const shown = new Set(first.map((r) => r.id));
    return (everyone ?? [])
      .filter((l) => !shown.has(l.person.id))
      .sort((a, b) => a.first - b.first);
  }, [everyone, first]);
  const others = crowd.people - first.length;
  const commits = everyone ? rest.map((l) => l.commits) : [];
  const least = commits.length ? Math.min(...commits) : (crowd.rest?.least ?? 0);
  const most = commits.length
    ? Math.max(...commits)
    : (byId.get(crowd.busiest[TWELVE] ?? -1)?.commits ?? crowd.rest?.most ?? 0);
  const note = restNote(others, least, most);
  const found = useMemo(
    () =>
      view.find
        ? (everyone ?? [])
            .filter((l) => matches(view.find, l.person.name, context.loginOf(l.person)))
            .sort((a, b) => a.first - b.first)
        : null,
    [view.find, everyone, context],
  );
  const restChunks = useMemo(() => chunks(found ?? rest, CHUNK), [found, rest]);

  const part = (label: string, beads: boolean) =>
    restChunks.map((some) => (
      <Part
        key={some[0]!.person.id}
        listed={some}
        known={byId}
        context={context}
        windowCommits={crowd.window_commits}
        Lives={Lives}
        height={52}
      >
        {(rows) => (
          <LivesRows
            rows={rows}
            sheet={sheet}
            label={label}
            beads={beads}
            href={links.href}
            onOpen={links.onOpen}
          />
        )}
      </Part>
    ));

  const phoneState =
    view.state === "active" && crowd.active === 0
      ? (STATES.find(([state]) => crowd[state] > 0)?.[0] ?? view.state)
      : view.state;
  const phoneAll = [...(everyone ?? crowd.lives.map(listedOfLife))]
    .filter((l) => l.state === phoneState)
    .sort((a, b) => b.inWindow - a.inWindow);
  const phoneShown = view.all ? phoneAll : phoneAll.slice(0, PHONE_SHOWN);
  const phoneRest = crowd[phoneState] - phoneShown.length;
  const bus = busFactorTitle(
    crowd.lives.map((l) => l.share),
    crowd.window_people,
  );
  const began = new Date(crowd.weeks_start * 1000).getUTCFullYear();

  return (
    <>
      <Lead crowd={crowd} repo={repo} />
      <div className="flex flex-col gap-1 px-4 pt-6 pb-3 sm:hidden">
        <h2 className="type-title-28 text-balance text-primary">
          {bus ?? peopleTitle(crowd, repo)}
        </h2>
        <p className="type-body-16 text-secondary">
          Commits {window === "all" ? "in all" : `in ${windowName(window)?.toLowerCase()}`}. The
          thread is every week since {began}, thicker where it was busy.
        </p>
      </div>
      <div className="flex gap-5 border-b border-line-default px-4 sm:hidden">
        {STATES.map(([state, word]) => (
          <PhoneTab
            key={state}
            label={word}
            count={crowd[state]}
            current={phoneState === state}
            onClick={() => onView({ state, all: false })}
          />
        ))}
      </div>

      <div ref={list} className="flex flex-col border-b border-line-default">
        <LivesHead first="Person, by first commit" sheet={sheet} />
        {found ? (
          everyone === null ? (
            <Coming />
          ) : found.length === 0 ? (
            <NoMatch
              title="Nobody by that name"
              reason={`Nobody who committed here is called anything like “${view.find}”.`}
              onClear={() => onView({ find: "" })}
            />
          ) : (
            part("People found", false)
          )
        ) : (
          <>
            <LivesRows
              rows={first}
              sheet={sheet}
              label="The people with the most commits"
              href={links.href}
              onOpen={links.onOpen}
            />
            <PhoneLives
              rows={phoneShown.slice(0, PHONE_SHOWN).map((l) => {
                const life = byId.get(l.person.id);
                return life
                  ? rowOfLife(life, context)
                  : rowOfListed(l, crowd.window_commits, context);
              })}
              sheet={sheet}
              label={`${phoneState} people`}
              href={links.href}
            />
            {view.all && phoneShown.length > PHONE_SHOWN && (
              <div className="sm:hidden">
                {chunks(phoneShown.slice(PHONE_SHOWN), CHUNK).map((some) => (
                  <Part
                    key={some[0]!.person.id}
                    listed={some}
                    known={byId}
                    context={context}
                    windowCommits={crowd.window_commits}
                    Lives={Lives}
                    height={96}
                  >
                    {(rows) => (
                      <PhoneLives rows={rows} sheet={sheet} label="More people" href={links.href} />
                    )}
                  </Part>
                ))}
              </div>
            )}
            {view.all && others > 0 && (
              <div className="max-sm:hidden">
                <div className="flex h-10 items-center gap-2 border-t border-line-default px-6 pt-2.5">
                  <h3 className="type-body-14-medium text-primary">
                    {grouped(others)} more {others === 1 ? "person" : "people"}, by first commit
                  </h3>
                  <span className="type-small-13 text-tertiary">
                    {note.commits}.{most <= 20 ? " A bead is a week with one or more." : ""}
                  </span>
                </div>
                {everyone === null ? <Coming /> : part("Everybody else", most <= 20)}
              </div>
            )}
          </>
        )}
        {!found && others > 0 && (
          <div className="flex min-h-18 items-center gap-3 border-t border-line-default px-6 max-sm:hidden">
            <Button
              icon={view.all ? ChevronUp : ChevronDown}
              onClick={() => onView({ all: !view.all })}
              aria-expanded={view.all}
            >
              {view.all
                ? `Show the first ${TWELVE} only`
                : `See all ${grouped(crowd.people)} people`}
            </Button>
            {!view.all && (
              <span className="type-body-14 text-secondary">
                {note.count}, with {note.commits}
              </span>
            )}
          </div>
        )}
        {!found && phoneRest > 0 && (
          <Pressable
            onClick={() => onView({ all: true })}
            className={cx(
              "flex h-13 cursor-pointer items-center gap-1 px-4 pl-17 type-body-16-medium text-primary sm:hidden",
              ringInside,
            )}
          >
            {view.all ? `${grouped(phoneRest)} more` : `The other ${grouped(phoneRest)}`}
            <ChevronRight size={16} className="text-tertiary" aria-hidden />
          </Pressable>
        )}
      </div>

      <div className="flex border-b border-line-default max-lg:flex-col max-sm:hidden">
        {props.reviews !== null && (
          <section className="flex min-w-0 flex-1 flex-col gap-5 p-6" aria-label="Who reviews whom">
            <ReviewsPane reviews={props.reviews} window={window} {...props.reviewers} />
          </section>
        )}
        <section
          aria-label="Joined and left"
          className={cx(
            "flex min-w-0 flex-col gap-5 p-6",
            props.reviews === null
              ? "flex-1"
              : "border-line-default max-lg:border-t lg:w-117 lg:shrink-0 lg:border-l",
          )}
        >
          <JoinedPane
            years={crowd.years}
            anchorYear={new Date(props.anchor * 1000).getUTCFullYear()}
          />
        </section>
      </div>

      {props.left && (
        <section className="flex flex-col gap-3 px-4 py-5 sm:hidden">
          <PaneHeader
            title={`Nobody is left for ${props.left.folder}`}
            note={`${props.left.owner.person.name} made ${Math.round(props.left.owner.share * 100)}% of it and has gone${props.left.owner_last ? `, last on ${date(props.left.owner_last)}` : ""}.`}
          />
          <Pressable
            href={links.folder(props.left.folder)}
            className={cx(
              "flex min-h-11 items-center gap-1 type-body-16-medium text-primary no-underline",
              ringInside,
            )}
          >
            {props.left.next
              ? `${firstName(props.left.next.person.name)} knows it next`
              : "Who knows it next"}
            <ChevronRight size={16} className="text-tertiary" aria-hidden />
          </Pressable>
        </section>
      )}
    </>
  );
}
