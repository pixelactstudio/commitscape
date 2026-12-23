import { useEffect, useRef } from "react";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Eye, Link01, Share07 } from "@untitledui/icons";
import {
  isLogin,
  isWorkGate,
  PRODUCT,
  type Identity,
  type Profile,
  type Work,
  type WorkGate,
  type WorkItem,
} from "@commitscape/data";
import {
  isFew,
  ProfilePosts,
  ProfileTheirs,
  ProfileWaiting,
  ProfileYours,
  ringYears,
  ShowItDialog,
  twelveMonths,
  yearsOf,
  type Loaded,
} from "@commitscape/ui/person";
import { Button } from "@commitscape/ui/ds";
import { Section } from "#/components/Boundary";
import { ShareCopy, useShareCopy } from "#/components/ShareCopy";
import { YouSpace } from "#/components/YouSpace";
import { useHydrated } from "#/lib/hydrated";
import {
  choicesQuery,
  engineQuery,
  fullProfileQuery,
  personDaysQuery,
  profileLookupQuery,
  profileQuery,
  togetherQuery,
  traitsQuery,
  workQuery,
  youWindowQuery,
} from "#/lib/queries";
import { useRemember } from "#/lib/recent";
import { useToast } from "#/lib/toast";
import { youSearch, type YouSpan } from "#/lib/you-span";

const DAY = 24 * 3600;
const YEAR_BACK = 364;
const MERGED_BACK = 90;

type Part = "traits" | "engine" | "days" | "window" | "choices";

const isoDay = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);

const workBack = (login: string, now: number, days: number) =>
  workQuery(login, isoDay(now - days * DAY), isoDay(now), null);

type Search = { w?: YouSpan; as?: "others"; show?: 1 };

export const Route = createFileRoute("/u/$login")({
  staticData: { frame: "you" },
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...youSearch(s),
    ...(s.as === "others" ? { as: "others" as const } : {}),
    ...(s.show === 1 || s.show === "1" ? { show: 1 as const } : {}),
  }),
  loaderDeps: ({ search }) => ({ as: search.as }),
  loader: async ({ params, context, deps }) => {
    const client = context.queryClient;
    const now = Math.floor(Date.now() / 1000);
    const origin = context.origin ?? "";
    const drawn: Part[] = [];
    const lookup = await client.ensureQueryData(profileLookupQuery(params.login));
    if (lookup.status !== "ok") return { lookup, origin, now, drawn };

    const login = params.login;
    const asOthers = lookup.self && deps.as === "others";
    const other = !lookup.self && context.user?.login ? context.user.login : null;
    const profile = profileQuery(login, asOthers);
    const rest = (p: Profile) => {
      if (!p.read.complete) void client.prefetchQuery(fullProfileQuery(login, asOthers));
      const few = isFew(p.calendar);
      if (few) void client.prefetchQuery(workBack(login, now, YEAR_BACK));
      else if (other) {
        void client.prefetchQuery(workBack(login, now, MERGED_BACK));
        void client.prefetchQuery(togetherQuery(other, login));
      }
    };
    const parts: [Part, Promise<unknown>][] = [
      ["traits", client.ensureQueryData(traitsQuery(login, asOthers))],
      ["engine", client.ensureQueryData(engineQuery(login))],
      ["days", client.ensureQueryData(personDaysQuery(login, asOthers))],
      ["window", client.ensureQueryData(youWindowQuery(login, "1y", asOthers))],
      ...(lookup.self && !asOthers
        ? [["choices", client.ensureQueryData(choicesQuery())] as [Part, Promise<unknown>]]
        : []),
    ];
    const kept = lookup.fetchedAt !== null && lookup.fetchedAt > now - DAY;
    if (kept) {
      const read = await client.ensureQueryData(profile).catch(() => undefined);
      if (read) rest(read);
      await Promise.all(
        parts.map(([part, answer]) =>
          answer.then(
            () => drawn.push(part),
            () => undefined,
          ),
        ),
      );
    } else {
      void client
        .fetchQuery(profile)
        .then(rest)
        .catch(() => undefined);
      for (const [, answer] of parts) void answer.catch(() => undefined);
    }
    return { lookup, origin, now, drawn };
  },
  head: ({ loaderData, params }) => {
    const identity =
      loaderData?.lookup && "identity" in loaderData.lookup
        ? loaderData.lookup.identity
        : undefined;
    const name = identity?.name ? `${identity.name} (@${identity.login})` : `@${params.login}`;
    const title = `${name} on ${PRODUCT}`;
    const words =
      identity?.bio ||
      `What ${identity?.name ?? params.login} has built, and how they stand next to the people they work with.`;
    return {
      meta: [
        { title },
        { name: "description", content: words },
        { property: "og:title", content: title },
        { property: "og:description", content: words },
        { property: "og:type", content: "profile" },
        { property: "og:url", content: `${loaderData?.origin ?? ""}/u/${params.login}` },
        {
          property: "og:image",
          content: `${loaderData?.origin ?? ""}/api/cards/u/${params.login}/preview.png`,
        },
        { name: "twitter:card", content: "summary_large_image" },
      ],
    };
  },
  component: ProfilePage,
});

function ProfilePage() {
  const { login } = Route.useParams();
  const { data: lookup } = useSuspenseQuery(profileLookupQuery(login));
  useRemember(lookup.status === "ok" ? { kind: "person", id: lookup.identity.login } : null);
  if (lookup.status === "not_found" && !isLogin(login))
    return (
      <Missing
        title="That is not a GitHub username"
        text="GitHub usernames are letters, digits and single hyphens, up to 39 characters. Check the address, or search for them."
      />
    );
  if (lookup.status === "not_found")
    return (
      <Missing
        title={`No one called @${login}`}
        text="GitHub has no person by that name. Check its spelling, or search for them."
      />
    );
  if (lookup.status === "hidden")
    return (
      <Missing
        title="This Profile is hidden"
        text="This person has chosen to stay out of comparisons, so their Profile shows nothing."
      />
    );
  if (lookup.status === "organization")
    return (
      <Missing
        title={`${lookup.identity?.name ?? login} is an organisation`}
        text="Profiles are about people. Its repositories, their Vitals and who keeps them going are on its organisation page."
        action={{ label: "Open the organisation", href: `/org/${login}` }}
      />
    );
  if (lookup.status !== "ok") return null;
  return <Person identity={lookup.identity} self={lookup.self} />;
}

function Missing({
  title,
  text,
  action,
}: {
  title: string;
  text: string;
  action?: { label: string; href: string };
}) {
  return (
    <YouSpace title="Profile">
      <div className="flex flex-col items-start gap-4 px-6 py-10 max-sm:px-4">
        <div className="flex max-w-140 flex-col gap-1">
          <h2 className="type-title-28 text-balance text-primary">{title}</h2>
          <p className="type-body-14 text-pretty text-secondary">{text}</p>
        </div>
        {action && <Button href={action.href}>{action.label}</Button>}
      </div>
    </YouSpace>
  );
}

function Person({ identity, self }: { identity: Identity; self: boolean }) {
  const { as } = Route.useSearch();
  const login = identity.login;
  const asOthers = self && as === "others";
  const own = self && !asOthers;
  const copy = useCopyProfile(login);
  return (
    <YouSpace
      title={self ? "Profile" : (identity.name ?? login)}
      looking={self ? undefined : { login, name: identity.name ?? login }}
      phoneActions={false}
      wide
      actions={
        <>
          {own && (
            <Button icon={Eye} href={`/u/${login}?as=others`}>
              See it as others do
            </Button>
          )}
          {asOthers && (
            <Button icon={Eye} href={`/u/${login}`}>
              See it as yourself
            </Button>
          )}
          <ShareCopy
            ask={{ kind: "profile", login }}
            trigger={(share, making) => (
              <Button icon={own ? Share07 : Link01} onClick={share} loading={making}>
                {own ? "Share" : "Copy link"}
              </Button>
            )}
          />
        </>
      }
    >
      <div className="mx-auto flex w-full max-w-300 flex-1 flex-col">
        <Section
          fallback={<ProfileWaiting identity={identity} note="Reading them from GitHub." />}
          title="This Profile could not be read"
          minHeight={360}
        >
          <Body identity={identity} self={self} copy={copy} />
        </Section>
      </div>
    </YouSpace>
  );
}

/** Makes a link anybody can open to this Profile and copies it, for the phone's own share button. */
function useCopyProfile(login: string): () => void {
  const toast = useToast();
  const { share, error } = useShareCopy(
    { kind: "profile", login },
    {
      onLink: (link) =>
        void Promise.resolve(
          navigator.clipboard?.writeText(link) ?? Promise.reject(new Error()),
        ).then(
          () => toast("Link copied. It keeps this as it is now, and anybody with it can open it."),
          () => toast(`Could not copy. The link is ${link}`, "error"),
        ),
    },
  );
  useEffect(() => {
    if (error) toast(error, "error");
  }, [error, toast]);
  return share;
}

/** The page held out to somebody: a link anybody can open is made as it opens. */
function HeldOut({
  identity,
  calendar,
  contributions,
  onDone,
}: {
  identity: Identity;
  calendar: Profile["calendar"];
  contributions: number;
  onDone: () => void;
}) {
  const { share, link, error } = useShareCopy({ kind: "profile", login: identity.login });
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    share();
  }, [share]);
  return (
    <ShowItDialog
      identity={identity}
      years={ringYears(yearsOf(calendar))}
      contributions={contributions}
      link={link}
      error={error}
      onDone={onDone}
    />
  );
}

function read<T, U>(
  query: { data: T | undefined; isError: boolean },
  seen: boolean,
  as: (data: T) => U,
): Loaded<U> {
  if (!seen) return "loading";
  if (query.data !== undefined) return as(query.data);
  return query.isError ? "failed" : "loading";
}

const items = (work: Work | WorkGate): WorkItem[] | "failed" =>
  isWorkGate(work) ? "failed" : work.items;

const merged = (work: Work | WorkGate): WorkItem[] | "failed" => {
  const all = items(work);
  return all === "failed"
    ? all
    : all.filter((i) => i.kind === "pr").sort((a, b) => b.at.localeCompare(a.at));
};

function Body({ identity, self, copy }: { identity: Identity; self: boolean; copy: () => void }) {
  const { as, show } = Route.useSearch();
  const { now, drawn } = Route.useLoaderData();
  const { user } = Route.useRouteContext();
  const navigate = useNavigate({ from: "/u/$login" });
  const { login: address } = Route.useParams();
  const hydrated = useHydrated();
  const asOthers = self && as === "others";
  const own = self && !asOthers;
  const other = !self && user?.login ? user.login : null;

  const light = useSuspenseQuery(profileQuery(address, asOthers)).data;
  const few = isFew(light.calendar);
  const full = useQuery({
    ...fullProfileQuery(address, asOthers),
    enabled: hydrated && !light.read.complete,
  });
  const traits = useQuery({ ...traitsQuery(address, asOthers), enabled: hydrated && !few });
  const engine = useQuery({
    ...engineQuery(address),
    enabled: hydrated && !few,
    refetchInterval: (q) => (q.state.data?.counting ? 5000 : false),
  });
  const days = useQuery({ ...personDaysQuery(address, asOthers), enabled: hydrated && !few });
  const figures = useQuery({
    ...youWindowQuery(address, "1y", asOthers),
    enabled: hydrated && !few,
  });
  const choices = useQuery({ ...choicesQuery(), enabled: hydrated && own && !few });
  const work = useQuery({
    ...workBack(address, now, few ? YEAR_BACK : MERGED_BACK),
    enabled: hydrated && (few || other !== null),
  });
  const together = useQuery({
    ...togetherQuery(other ?? "", address),
    enabled: hydrated && !few && other !== null,
  });
  const seen = (part: Part) => hydrated || drawn.includes(part);

  if (few) {
    return (
      <ProfilePosts
        identity={identity}
        calendar={light.calendar}
        now={now}
        items={read(work, hydrated, items)}
        self={own}
        viewer={other}
        onShare={copy}
        onRetry={() => void work.refetch()}
      />
    );
  }

  const months = (hydrated ? full.data?.months : undefined) ?? light.months;
  const asked = seen("window") && figures.data ? figures.data : null;
  const twelve = twelveMonths(light.calendar, months, asked, now);
  const checks = read(traits, seen("traits"), (t) => t.checks ?? []);
  const inDays = read(days, seen("days"), (d) => d);
  const built = (owner: string, name: string) =>
    seen("engine") &&
    !!engine.data?.repos.some(
      (r) =>
        r.owner.toLowerCase() === owner.toLowerCase() &&
        r.name.toLowerCase() === name.toLowerCase(),
    );
  const retry = () =>
    void Promise.all(
      [traits, engine, days, figures, work, together]
        .filter((q) => q.isError)
        .map((q) => q.refetch()),
    );
  const showing = (on: boolean) =>
    void navigate({
      search: (s) => ({ ...s, show: on ? (1 as const) : undefined }),
      replace: true,
      resetScroll: false,
    });

  if (!own)
    return (
      <ProfileTheirs
        identity={identity}
        calendar={light.calendar}
        years={light.years}
        now={now}
        twelve={twelve}
        checks={checks}
        days={inDays}
        viewer={other}
        together={other === null ? null : read(together, hydrated, (t) => t)}
        mergedLast={other === null ? null : read(work, hydrated, merged)}
        built={built}
        onShare={copy}
        onRetry={retry}
      />
    );

  return (
    <>
      <ProfileYours
        identity={identity}
        calendar={light.calendar}
        years={light.years}
        now={now}
        twelve={twelve}
        checks={checks}
        achievements={read(traits, seen("traits"), (t) => t.achievements)}
        runs={read(engine, seen("engine"), (e) => ({
          surviving: e.surviving,
          added: e.added,
          years: e.years,
          repositories: e.repos.length,
          counting: e.counting,
        }))}
        days={inDays}
        privateShow={seen("choices") ? choices.data?.privateShow : undefined}
        built={built}
        onShow={() => showing(true)}
        onShare={copy}
        onRetry={retry}
      />
      {show === 1 && (
        <HeldOut
          identity={identity}
          calendar={light.calendar}
          contributions={twelve.contributions}
          onDone={() => showing(false)}
        />
      )}
    </>
  );
}
