import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  isGathering,
  NOT_IN_REPORT,
  type Crowd,
  type Life,
  type Lives,
  type Outline,
  type Params,
  type People as Directory,
  type Person as PersonAnswer,
} from "@commitscape/data";
import { useLazyData, useSection } from "../data";
import { SearchField, SkeletonRow } from "../ds";
import type { Route } from "../route";
import { PersonName, PersonScreen } from "./Person";
import { PeopleView, type ReadLives } from "./people/PeopleView";
import { Solo } from "./people/Solo";
import { Thousands } from "./people/Thousands";
import { PeopleTrouble } from "./people/Trouble";
import { rowOfLife, type Listed, type RowContext } from "./people/lines";
import { needsDirectory, THOUSANDS, type PeopleState } from "./people/state";
import { spanOf, usePersonLinks, useReviewers, useReviews } from "./people/data";
import { useLoginOf, useReader } from "./reader";
import { useReload } from "./reload";
import type { BarProps, ScreenBar, ScreenProps } from "./props";

/** The people of a repository, or with an id, one of them. */
export function People(props: ScreenProps) {
  if (props.route.id !== undefined) return <PersonScreen {...props} id={props.route.id} />;
  return <Everyone {...props} />;
}

const viewOf = (route: Route): PeopleState => ({
  all: route.view === "all",
  find: route.find ?? "",
  state: route.state === "quiet" || route.state === "gone" ? route.state : "active",
  year: route.year ?? null,
  more: route.page ?? 0,
});

function changeOf(change: Partial<PeopleState>): Partial<Route> {
  const out: Partial<Route> = {};
  if (change.all !== undefined) out.view = change.all ? "all" : undefined;
  if (change.find !== undefined) out.find = change.find || undefined;
  if (change.state !== undefined) out.state = change.state === "active" ? undefined : change.state;
  if (change.year !== undefined) out.year = change.year ?? undefined;
  if (change.more !== undefined) out.page = change.more || undefined;
  return out;
}

function useNear() {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    if (typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const watch = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && setNear(true),
      { rootMargin: "800px" },
    );
    watch.observe(el);
    return () => watch.disconnect();
  }, [near]);
  return [ref, near] as const;
}

const NO_LIVES: ReadonlyMap<number, Life> = new Map();

function livesReader(params: Params): ReadLives {
  return function ReadSomeLives({ ids, children }) {
    const [ref, near] = useNear();
    const { data } = useLazyData<Lives>(near ? "/api/lives" : null, {
      ...params,
      ids: ids.join(","),
    });
    const found = useMemo(
      () =>
        data && !isGathering(data) ? new Map(data.lives.map((l) => [l.person.id, l])) : NO_LIVES,
      [data],
    );
    return <div ref={ref}>{children(found)}</div>;
  };
}

/** Everybody who committed, as both answers of the people list know them: over all time and in the Window. */
function useDirectory(wanted: boolean, params: Params): Listed[] | null {
  const all = useLazyData<Directory>(wanted ? "/api/people" : null, { window: "all" });
  const window = useLazyData<Directory>(wanted ? "/api/people" : null, params);
  return useMemo(() => {
    if (!all.data || !window.data) return null;
    const inWindow = new Map(window.data.people.map((r) => [r.person.id, r.commits]));
    return all.data.people.map((r) => ({
      person: r.person,
      first: r.first,
      last: r.last_commit ?? r.last,
      commits: r.commits,
      inWindow: inWindow.get(r.person.id) ?? 0,
      state: r.state ?? "gone",
    }));
  }, [all.data, window.data]);
}

/** People of a repository nobody has committed to. */
export function PeopleEmpty({ title, note }: { title: string; note: string }) {
  return (
    <div className="flex flex-col gap-1 px-6 py-10 max-sm:px-4">
      <h2 className="type-title-28 text-primary">{title}</h2>
      <p className="type-body-14 text-secondary">{note}</p>
    </div>
  );
}

function Everyone(props: ScreenProps) {
  const { params, meta, route, go } = props;
  const crowd = useSection<Crowd>("/api/crowd", params);
  const outline = useSection<Outline>("/api/outline", {});
  const reviews = useReviews(params);
  const reload = useReload();
  const data = crowd.data;
  const reader = useReader();
  const loginOf = useLoginOf();
  const lives = useMemo(() => new Map((data?.lives ?? []).map((l) => [l.person.id, l])), [data]);
  const context = useMemo<RowContext>(() => {
    const read = typeof reviews === "object" && reviews?.read ? reviews : null;
    const made = new Map(read?.people.map((p) => [p.login.toLowerCase(), p.reviewed]) ?? []);
    return {
      weeks: data?.weeks ?? 0,
      you: reader.id,
      loginOf,
      reviewsOf: (login) => (login === null || !read ? null : (made.get(login.toLowerCase()) ?? 0)),
    };
  }, [data?.weeks, reader.id, reviews]);
  const view = viewOf(route);
  const needs = !!data && data.people > 1 && needsDirectory(data, view);
  const directory = useDirectory(needs, params);
  const own = useLazyData<Lives>(
    reader.id !== null && data && data.people > 1 && !lives.has(reader.id) ? "/api/lives" : null,
    { ...params, ids: reader.id },
  );
  const links = usePersonLinks();
  const ReadSome = useMemo(() => livesReader(params), [params.window, params.from, params.to]);
  const names = useMemo(() => {
    const out = new Map<string, string>();
    for (const l of data?.lives ?? []) {
      const login = loginOf(l.person);
      if (login) out.set(login.toLowerCase(), l.person.name.split(/\s+/)[0] ?? l.person.name);
    }
    return out;
  }, [data]);
  const reviewers = useReviewers(names);

  if (crowd.missing) return <PeopleTrouble missing onRetry={reload} />;
  if (!data) return <PeopleTrouble missing={false} onRetry={reload} />;
  const repo = meta.name.split("/").at(-1) ?? meta.name;
  const { window, since } = spanOf(params, meta.anchor);
  const readerLife =
    reader.id === null ? null : (lives.get(reader.id) ?? own.data?.lives[0] ?? null);
  const onView = (change: Partial<PeopleState>) => go(changeOf(change), true);
  const shared = {
    repo,
    crowd: data,
    window,
    since,
    anchor: meta.anchor,
    context,
    directory,
    view,
    onView,
    links,
    Lives: ReadSome,
  };
  if (data.people === 0)
    return (
      <PeopleEmpty
        title={`Nobody has committed to ${repo} yet`}
        note="Its people show here once someone does."
      />
    );
  if (data.people === 1) {
    const only = data.lives[0];
    return only ? (
      <Suspense fallback={<PeopleSkeleton />}>
        <SoloData
          {...props}
          person={rowOfLife(only, context)}
          window={window}
          folders={outline.data?.folders ?? 0}
          files={outline.data?.files ?? 0}
          reviews={
            typeof reviews === "object" && reviews
              ? reviews.people.reduce((n, p) => n + p.reviewed, 0)
              : null
          }
          href={links.href(only.person.id)}
        />
      </Suspense>
    ) : (
      <PeopleEmpty
        title="One person committed here"
        note="Their commits are not on the default branch."
      />
    );
  }
  return (
    <div className="flex flex-col">
      {data.people >= THOUSANDS ? (
        <Thousands {...shared} />
      ) : (
        <PeopleView
          {...shared}
          reader={readerLife}
          reviews={reviews}
          reviewers={reviewers}
          left={outline.data?.left_behind ?? null}
        />
      )}
    </div>
  );
}

function SoloData({
  params,
  person,
  window,
  folders,
  files,
  reviews,
  href,
}: ScreenProps & {
  person: ReturnType<typeof rowOfLife>;
  window: string;
  folders: number;
  files: number;
  reviews: number | null;
  href: string | undefined;
}) {
  const answer = useSection<PersonAnswer>("/api/person", { ...params, id: person.id });
  return (
    <Solo
      person={person}
      window={window}
      days={answer.data?.days ?? null}
      folders={folders}
      files={files}
      reviews={reviews}
      href={href}
    />
  );
}

function Find({ route, go }: BarProps) {
  return (
    <SearchField
      label="Find a person"
      value={route.find ?? ""}
      onChange={(find) => go({ find: find || undefined }, true)}
      className="w-50 max-sm:hidden"
    />
  );
}

/** What the page bar of People shows: the search, or for one person the way back and their name. */
export function peopleBar(props: BarProps): ScreenBar {
  const { route, params, hrefOf } = props;
  if (route.id === undefined) return { actions: <Find {...props} /> };
  return {
    crumb: { page: "People", href: hrefOf({ screen: "people", id: undefined }) },
    title: (
      <Suspense fallback="Person">
        <PersonName params={params} id={route.id} />
      </Suspense>
    ),
  };
}

/** People while their answer is fetched, in the shape of the screen. */
export function PeopleSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading the people">
      <div className="flex flex-col gap-3 px-6 pt-8 pb-6 max-sm:px-4">
        <span className="h-7 w-130 max-w-full rounded-sm bg-data-track" />
        <span className="h-4 w-100 max-w-[80%] rounded-sm bg-data-track" />
      </div>
      {Array.from({ length: 8 }, (_, i) => (
        <SkeletonRow key={i} shape="two" />
      ))}
    </div>
  );
}
