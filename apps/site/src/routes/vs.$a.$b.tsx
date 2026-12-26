import type { ReactNode } from "react";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { Image01 } from "@untitledui/icons";
import { PRODUCT, type Identity, type ProfileLookup, type VersusFull } from "@commitscape/data";
import { VersusView } from "@commitscape/ui/versus";
import { Waiting } from "@commitscape/ui/person";
import { Avatar, Button } from "@commitscape/ui/ds";
import { Section } from "#/components/Boundary";
import { PersonPicker } from "#/components/PersonPicker";
import { PersonSearch } from "#/components/PersonSearch";
import { ShareCopy } from "#/components/ShareCopy";
import { YouSpace } from "#/components/YouSpace";
import { YouWindow } from "#/components/YouWindow";
import { useHydrated } from "#/lib/hydrated";
import { getVersus } from "#/functions/versus";
import { profileLookupQuery, profileQuery, togetherQuery, versusQuery } from "#/lib/queries";
import { LOOKED_FOR, SETTLE, soon, within } from "#/lib/soon";
import { useYouSpan, youSearch, type YouSpan } from "#/lib/you-span";

export const Route = createFileRoute("/vs/$a/$b")({
  staticData: { frame: "you" },
  validateSearch: (s: Record<string, unknown>): { w?: YouSpan; view?: string } => ({
    ...youSearch(s),
    ...(s.view === undefined ? {} : { view: String(s.view) }),
  }),
  beforeLoad: ({ search, params }) => {
    if (search.view !== undefined)
      throw redirect({
        to: "/vs/$a/$b",
        params,
        search: { w: search.w },
        replace: true,
        statusCode: 301,
      });
  },
  loader: async ({ params: { a, b }, context }) => {
    const client = context.queryClient;
    const drawn = { origin: context.origin ?? "", now: Math.floor(Date.now() / 1000) };
    if (a.toLowerCase() === b.toLowerCase()) return drawn;
    const looked = await soon(
      Promise.all([
        client.ensureQueryData(profileLookupQuery(a)),
        client.ensureQueryData(profileLookupQuery(b)),
      ]),
      LOOKED_FOR,
    );
    if (looked?.every((l) => l.status === "ok")) {
      const both = versusQuery(a, b);
      const between = togetherQuery(a, b);
      await within(client, SETTLE, [
        { queryKey: both.queryKey, answer: client.prefetchQuery(both) },
        { queryKey: between.queryKey, answer: client.prefetchQuery(between) },
      ]);
    }
    return drawn;
  },
  head: ({ params, loaderData }) => ({
    meta: [
      { title: `@${params.a} versus @${params.b} · ${PRODUCT}` },
      { property: "og:title", content: `@${params.a} versus @${params.b}` },
      {
        property: "og:description",
        content: "Two developers side by side, a winner for each view and none overall.",
      },
      {
        property: "og:image",
        content: `${loaderData?.origin ?? ""}/api/cards/vs/${params.a}/${params.b}/versus.png`,
      },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: VersusPage,
});

const refusal = (l: Exclude<ProfileLookup, { status: "ok" }>) =>
  l.status === "hidden"
    ? `@${l.login} has chosen to stay out of comparisons.`
    : l.status === "organization"
      ? `@${l.login} is an organisation, not a person.`
      : `GitHub has no person called @${l.login}.`;

function VersusPage() {
  const { a, b } = Route.useParams();
  if (a.toLowerCase() === b.toLowerCase())
    return (
      <Said
        title="A Versus needs two people"
        text={`Pick someone to put next to @${a}.`}
        action={<Button href="/vs">Pick two people</Button>}
      />
    );
  return (
    <Section
      resetKey={`${a}/${b}`}
      fallback={
        <YouSpace title="Versus">
          <Coming a={{ login: a, name: null }} b={{ login: b, name: null }} reading />
        </YouSpace>
      }
      error={(e, retry) => <Unread error={e} retry={retry} />}
    >
      <Pair />
    </Section>
  );
}

function Unread({ error, retry, bare }: { error: Error; retry: () => void; bare?: boolean }) {
  return (
    <Said
      bare={bare}
      title="This Versus could not be read"
      text={
        error.name === "TimeoutError" || !error.message
          ? "GitHub stopped answering, so there is nothing fair to compare yet."
          : error.message
      }
      action={
        <div className="flex gap-2">
          <Button onClick={retry}>Try again</Button>
          <Button variant="tertiary" href="/vs">
            Pick someone else
          </Button>
        </div>
      }
    />
  );
}

function Pair() {
  const { a, b } = Route.useParams();
  const left = useSuspenseQuery(profileLookupQuery(a)).data;
  const right = useSuspenseQuery(profileLookupQuery(b)).data;
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const client = useQueryClient();
  const put = (side: "a" | "b", login: string) =>
    void navigate({
      to: "/vs/$a/$b",
      params: side === "a" ? { a: login, b } : { a, b: login },
      search: (s: Record<string, unknown>) => ({ w: s.w as YouSpan | undefined }),
    });
  if (left.status !== "ok" || right.status !== "ok") {
    const refused = left.status !== "ok" ? left : right;
    const other =
      left.status === "ok"
        ? { identity: left.identity, side: "b" as const }
        : right.status === "ok"
          ? { identity: right.identity, side: "a" as const }
          : null;
    return (
      <Said
        title="No Versus here"
        text={refusal(refused as Exclude<ProfileLookup, { status: "ok" }>)}
        who={other?.identity}
        action={
          other ? (
            <div className="w-full max-w-105">
              <PersonSearch
                onPick={(login) => put(other.side, login)}
                not={[other.identity.login]}
                placeholder={`Someone to put next to ${other.identity.name ?? `@${other.identity.login}`}`}
              />
            </div>
          ) : (
            <Button href="/vs">Pick two people</Button>
          )
        }
      />
    );
  }
  const me = user?.login ?? null;
  const picker = (
    <PersonPicker
      not={[left.identity.login, right.identity.login]}
      onPick={(login) => put("b", login)}
      suggest={async () =>
        me
          ? (await client.ensureQueryData(profileQuery(me))).partners
              .slice(0, 6)
              .map((p) => ({ login: p.login, note: "you reviewed each other" }))
          : []
      }
    />
  );
  return (
    <YouSpace
      title="Versus"
      actions={
        <>
          <YouWindow />
          <Actions a={left.identity.login} b={right.identity.login} />
        </>
      }
    >
      <div className="flex w-full min-w-0 flex-1 flex-col">
        <h1 className="sr-only">
          {left.identity.login} versus {right.identity.login}
        </h1>
        <Section
          fallback={
            <Coming
              a={left.identity}
              b={right.identity}
              reading={left.fetchedAt === null || right.fetchedAt === null}
            />
          }
          error={(e, retry) => <Unread bare error={e} retry={retry} />}
        >
          <Body picker={picker} />
        </Section>
      </div>
    </YouSpace>
  );
}

function Said({
  title,
  text,
  who,
  action,
  bare = false,
}: {
  title: string;
  text: string;
  who?: Identity;
  action: ReactNode;
  bare?: boolean;
}) {
  const said = (
    <div className="flex flex-col items-center gap-4 px-6 py-16 text-center max-sm:px-4">
      {who && <Avatar login={who.login} name={who.name ?? who.login} size={72} />}
      <div className="flex max-w-105 flex-col gap-1">
        <h2 className="type-title-28 text-balance text-primary">{title}</h2>
        <p className="type-body-14 text-pretty text-secondary">{text}</p>
      </div>
      {action}
    </div>
  );
  return bare ? said : <YouSpace title="Versus">{said}</YouSpace>;
}

type Named = Pick<Identity, "login" | "name">;

function Coming({ a, b, reading }: { a: Named; b: Named; reading: boolean }) {
  return (
    <div className="flex flex-col gap-6 px-6 pt-8 pb-6 max-sm:px-4 max-sm:pt-4">
      <div className="flex justify-center gap-12 max-sm:gap-6">
        {[a, b].map((p) => (
          <div key={p.login} className="flex min-w-0 flex-col items-center gap-2">
            <Avatar login={p.login} name={p.name ?? p.login} size={72} />
            <span className="truncate type-title-28 text-primary max-sm:type-heading-16">
              {p.name ?? p.login}
            </span>
          </div>
        ))}
      </div>
      {reading && (
        <p role="status" className="text-center type-body-14 text-secondary">
          Reading both from GitHub. Up to half a minute the first time; then it is kept.
        </p>
      )}
      <Waiting height={520} label="Reading their years" />
      <Waiting height={400} label="Reading the views" />
    </div>
  );
}

/** The Versus as far as it is read, asked for again on its own until both sides are; after a failure only when somebody asks. */
function useVersus(): {
  v: VersusFull;
  reading: boolean;
  failed: boolean;
  error: Error | null;
  retry: () => void;
} {
  const { a, b } = Route.useParams();
  const client = useQueryClient();
  const query = versusQuery(a, b);
  const { data: v, isError, error } = useSuspenseQuery(query);
  const again = useMutation({
    mutationFn: () => getVersus({ data: { a, b, again: true } }),
    onSuccess: (read) => client.setQueryData(query.queryKey, read),
  });
  const sides = [v.people.a.read, v.people.b.read];
  const failed = isError || sides.some((r) => r.failed);
  return {
    v,
    reading: again.isPending || (!failed && sides.some((r) => r.reading)),
    failed: failed && !again.isPending,
    error,
    retry: () => again.mutate(),
  };
}

function Body({ picker }: { picker: ReactNode }) {
  const { a, b } = Route.useParams();
  const { now } = Route.useLoaderData();
  const { user } = Route.useRouteContext();
  const { v, reading, failed, error, retry } = useVersus();
  const span = useYouSpan();
  const hydrated = useHydrated();
  const together = useQuery({ ...togetherQuery(a, b), enabled: hydrated });
  const me = user?.login?.toLowerCase();
  const you =
    me === v.people.a.identity.login.toLowerCase()
      ? "a"
      : me === v.people.b.identity.login.toLowerCase()
        ? "b"
        : null;
  if (v.people.a.read.waiting || v.people.b.read.waiting)
    return failed && error ? (
      <Unread bare error={error} retry={retry} />
    ) : (
      <Coming a={v.people.a.identity} b={v.people.b.identity} reading />
    );
  return (
    <VersusView
      v={v}
      you={you}
      span={span}
      now={now}
      together={
        !hydrated ? "loading" : (together.data ?? (together.isError ? "failed" : "loading"))
      }
      picker={picker}
      reading={reading}
      failed={failed}
      onRetry={() => {
        if (failed) retry();
        if (together.isError) void together.refetch();
      }}
    />
  );
}

function Actions({ a, b }: { a: string; b: string }) {
  return (
    <>
      <Button
        icon={Image01}
        href={`/u/${a}/cards?${new URLSearchParams({ card: "versus", vs: b })}`}
        className="max-sm:[&_svg]:hidden"
      >
        Make a Card
      </Button>
      <ShareCopy ask={{ kind: "versus", a, b }} />
    </>
  );
}
