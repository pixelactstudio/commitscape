import { useEffect, useRef } from "react";
import {
  useQuery,
  useQueryClient,
  useSuspenseQuery,
  type QueryKey,
} from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Eye, Link01, Share07 } from "@untitledui/icons";
import {
  arrivedProfile,
  isLogin,
  isWorkGate,
  PRODUCT,
  type Identity,
  type Work,
  type WorkGate,
  type WorkItem,
} from "@commitscape/data";
import {
  Failed,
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
import { Button, useNotify } from "@commitscape/ui/ds";
import { Section } from "#/components/Boundary";
import { ShareCopy, useShareCopy } from "#/components/ShareCopy";
import { YouSpace } from "#/components/YouSpace";
import { useHydrated } from "#/lib/hydrated";
import { mergedLastQuery } from "#/lib/merged-last";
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
import { LOOKED_FOR, SETTLE, soon, within, type Asked } from "#/lib/soon";
import { youSearch, type YouSpan } from "#/lib/you-span";

const DAY = 24 * 3600;
const YEAR_BACK = 364;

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
    const login = params.login;
    const lookup = await soon(client.ensureQueryData(profileLookupQuery(login)), LOOKED_FOR);
    const drawn: Part[] = [];
    if (lookup?.status === "ok") {
      const asOthers = lookup.self && deps.as === "others";
      const other = !lookup.self && context.user?.login ? context.user.login : null;
      const whole = fullProfileQuery(login, asOthers);
      await within(client, SETTLE, [
        { queryKey: whole.queryKey, answer: client.prefetchQuery(whole) },
      ]);
      const sent = client.getQueryData(whole.queryKey);
      const profile = sent && arrivedProfile(sent);
      if (profile && isFew(profile.calendar)) {
        const work = workBack(login, now, YEAR_BACK);
        await within(client, SETTLE, [
          { queryKey: work.queryKey, answer: client.prefetchQuery(work) },
        ]);
      } else if (profile) {
        const asked: (Asked & { part?: Part })[] = [];
        const ask = (query: { queryKey: QueryKey }, answer: Promise<unknown>, part?: Part) =>
          void asked.push({ queryKey: query.queryKey, answer, part });
        const traits = traitsQuery(login, asOthers);
        const engine = engineQuery(login, asOthers);
        const days = personDaysQuery(login, asOthers);
        const figures = youWindowQuery(login, "1y", asOthers);
        if (profile.read.complete || !profile.read.reading)
          ask(traits, client.prefetchQuery(traits), "traits");
        ask(engine, client.prefetchQuery(engine), "engine");
        ask(days, client.prefetchQuery(days), "days");
        ask(figures, client.prefetchQuery(figures), "window");
        if (lookup.self && !asOthers)
          ask(choicesQuery(), client.prefetchQuery(choicesQuery()), "choices");
        if (other) {
          const merged = mergedLastQuery(login);
          const between = togetherQuery(other, login);
          ask(merged, client.prefetchQuery(merged));
          ask(between, client.prefetchQuery(between));
        }
        await within(client, SETTLE, asked);
        for (const { part, queryKey } of asked)
          if (part && client.getQueryData(queryKey) !== undefined) drawn.push(part);
      }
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
  const { user } = Route.useRouteContext();
  const yours = user?.login?.toLowerCase() === login.toLowerCase();
  return (
    <Section
      resetKey={login}
      fallback={
        <YouSpace title={yours ? "Profile" : login} phoneActions={false}>
          <ProfileWaiting
            identity={{ login, name: null, location: null }}
            yours={yours}
            note={yours ? "Reading your years from GitHub." : "Looking them up on GitHub."}
          />
        </YouSpace>
      }
      error={(e, retry) => (
        <YouSpace title="Profile">
          <div className="p-6 max-sm:p-4">
            <Failed words={e.message || "GitHub did not say who this is."} onRetry={retry} />
          </div>
        </YouSpace>
      )}
    >
      <Found />
    </Section>
  );
}

function Found() {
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
            trigger={(open) => (
              <Button icon={own ? Share07 : Link01} onClick={open}>
                {own ? "Share" : "Copy link"}
              </Button>
            )}
          />
        </>
      }
    >
      <div className="flex w-full min-w-0 flex-1 flex-col">
        <Section
          fallback={
            <ProfileWaiting
              identity={identity}
              yours={own}
              note={own ? "Reading your years from GitHub." : "Reading them from GitHub."}
            />
          }
          title="This Profile could not be read"
        >
          <Body identity={identity} self={self} copy={copy} />
        </Section>
      </div>
    </YouSpace>
  );
}

/** Makes a link anybody can open to this Profile and copies it, for the phone's own share button. */
function useCopyProfile(login: string): () => void {
  const notify = useNotify();
  const { share, error } = useShareCopy(
    { kind: "profile", login },
    {
      onLink: (link) =>
        void Promise.resolve(
          navigator.clipboard?.writeText(link) ?? Promise.reject(new Error()),
        ).then(
          () =>
            notify({
              text: "Link copied. It keeps this as it is now, and anybody with it can open it.",
            }),
          () => notify({ kind: "failed", text: `Could not copy. The link is ${link}` }),
        ),
    },
  );
  useEffect(() => {
    if (error) notify({ kind: "failed", text: error });
  }, [error, notify]);
  return share;
}

/** The page held out to somebody, with the public work it opens to: a link anybody can open is made as it opens. */
function HeldOut({
  identity,
  now,
  onDone,
}: {
  identity: Identity;
  now: number;
  onDone: () => void;
}) {
  const { data: open } = useQuery(profileQuery(identity.login, true));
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
      years={open ? ringYears(yearsOf(open.calendar)) : []}
      contributions={open ? twelveMonths(open.calendar, [], null, now).contributions : null}
      link={link}
      error={error}
      onDone={onDone}
    />
  );
}

function loaded<T, U>(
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

  const profile = useSuspenseQuery(fullProfileQuery(address, asOthers)).data;
  const few = !!profile && isFew(profile.calendar);
  const more = hydrated && !!profile && !few;
  const traits = useQuery({
    ...traitsQuery(address, asOthers),
    enabled: more && (profile.read.complete || !profile.read.reading),
  });
  const engine = useQuery({
    ...engineQuery(address, asOthers),
    enabled: more,
    refetchInterval: (q) => (q.state.data?.counting ? 5000 : false),
  });
  const days = useQuery({ ...personDaysQuery(address, asOthers), enabled: more });
  const figures = useQuery({ ...youWindowQuery(address, "1y", asOthers), enabled: more });
  const choices = useQuery({ ...choicesQuery(), enabled: more && own });
  const work = useQuery({ ...workBack(address, now, YEAR_BACK), enabled: hydrated && few });
  const merged = useQuery({ ...mergedLastQuery(address), enabled: more && other !== null });
  const together = useQuery({
    ...togetherQuery(other ?? "", address),
    enabled: more && other !== null,
  });
  const seen = (part: Part) => hydrated || drawn.includes(part);
  const client = useQueryClient();
  const read = profile ? `${profile.fetchedAt} ${profile.read.complete}` : null;
  const told = useRef(read);
  useEffect(() => {
    if (told.current === read) return;
    told.current = read;
    for (const { queryKey } of [
      traitsQuery(address, asOthers),
      engineQuery(address, asOthers),
      personDaysQuery(address, asOthers),
      youWindowQuery(address, "1y", asOthers),
    ])
      void client.invalidateQueries({ queryKey });
  }, [address, asOthers, client, read]);

  if (!profile)
    return (
      <ProfileWaiting
        identity={identity}
        yours={own}
        note={own ? "Reading your years from GitHub." : "Reading them from GitHub."}
      />
    );
  if (few) {
    return (
      <ProfilePosts
        identity={identity}
        calendar={profile.calendar}
        now={now}
        items={loaded(work, hydrated, items)}
        self={own}
        onShare={copy}
        onRetry={() => void work.refetch()}
      />
    );
  }

  const asked = seen("window") && figures.data ? figures.data : null;
  const twelve = twelveMonths(profile.calendar, profile.months, asked, now);
  const checks = loaded(traits, seen("traits"), (t) =>
    t.complete || t.checks?.some((c) => c.met) ? (t.checks ?? []) : ("failed" as const),
  );
  const inDays = loaded(days, seen("days"), (d) => d);
  const built = (owner: string, name: string) =>
    seen("engine") &&
    !!engine.data?.repos.some(
      (r) =>
        r.owner.toLowerCase() === owner.toLowerCase() &&
        r.name.toLowerCase() === name.toLowerCase(),
    );
  const retry = () =>
    void Promise.all(
      [traits, engine, days, figures, work, merged, together]
        .filter((q) => q.isError || (q === traits && traits.data?.complete === false))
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
        calendar={profile.calendar}
        years={profile.years}
        now={now}
        twelve={twelve}
        checks={checks}
        days={inDays}
        viewer={other}
        together={other === null ? null : loaded(together, hydrated, (t) => t)}
        mergedLast={other === null ? null : loaded(merged, hydrated, (m) => m)}
        built={built}
        missing={profile.read.missing}
        onShare={copy}
        onRetry={retry}
      />
    );

  return (
    <>
      <ProfileYours
        identity={identity}
        calendar={profile.calendar}
        years={profile.years}
        now={now}
        twelve={twelve}
        checks={checks}
        achievements={loaded(traits, seen("traits"), (t) => t.achievements)}
        runs={loaded(engine, seen("engine"), (e) => ({
          surviving: e.surviving,
          added: e.added,
          years: e.years,
          repositories: e.repos.filter((r) => !r.private).length,
          counting: e.counting,
          inPrivate: e.inPrivate,
        }))}
        days={inDays}
        privateShow={seen("choices") ? choices.data?.privateShow : undefined}
        missing={profile.read.missing}
        built={built}
        onShow={() => showing(true)}
        onShare={copy}
        onRetry={retry}
      />
      {show === 1 && <HeldOut identity={identity} now={now} onDone={() => showing(false)} />}
    </>
  );
}
