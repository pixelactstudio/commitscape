import type { ReactNode } from "react";
import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { Image01, Share07 } from "@untitledui/icons";
import { PRODUCT, type Identity, type ProfileLookup, type VersusFull } from "@commitscape/data";
import { nameOf, VersusView } from "@commitscape/ui/versus";
import { Waiting } from "@commitscape/ui/person";
import { Avatar, Button } from "@commitscape/ui/ds";
import { Section } from "#/components/Boundary";
import { PersonPicker, PersonSearch } from "#/components/PersonPicker";
import { ShareButton } from "#/components/ShareDialog";
import { YouSpace } from "#/components/YouSpace";
import { YouWindow } from "#/components/YouWindow";
import { useHydrated } from "#/lib/hydrated";
import {
  profileLookupQuery,
  profileQuery,
  togetherQuery,
  versusFullQuery,
  versusQuery,
} from "#/lib/queries";
import { isTokenLost } from "#/lib/token-lost";
import { useToast } from "#/lib/toast";
import { useYouSpan, youSearch, type YouSpan } from "#/lib/you-span";

const DAY = 24 * 3600;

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
  loader: async ({ params, context }) => {
    const [a, b] = await Promise.all([
      context.queryClient.ensureQueryData(profileLookupQuery(params.a)),
      context.queryClient.ensureQueryData(profileLookupQuery(params.b)),
    ]);
    const now = Math.floor(Date.now() / 1000);
    const origin = context.origin ?? "";
    if (
      a.status === "ok" &&
      b.status === "ok" &&
      params.a.toLowerCase() !== params.b.toLowerCase()
    ) {
      const kept = [a, b].every(
        (l) => l.status === "ok" && l.fetchedAt !== null && l.fetchedAt > now - DAY,
      );
      const versus = versusQuery(params.a, params.b);
      if (kept) await context.queryClient.ensureQueryData(versus).catch(() => undefined);
      else void context.queryClient.prefetchQuery(versus);
      void context.queryClient.prefetchQuery(versusFullQuery(params.a, params.b));
      void context.queryClient.prefetchQuery(togetherQuery(params.a, params.b));
      return { a, b, origin, now, kept };
    }
    return { a, b, origin, now, kept: false };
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
  const { a: left, b: right, kept } = Route.useLoaderData();
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const client = useQueryClient();
  const put = (side: "a" | "b", login: string) =>
    void navigate({
      to: "/vs/$a/$b",
      params: side === "a" ? { a: login, b } : { a, b: login },
      search: (s: Record<string, unknown>) => ({ w: s.w as YouSpan | undefined }),
    });
  if (a.toLowerCase() === b.toLowerCase())
    return (
      <Said
        title="A Versus needs two people"
        text={`Pick someone to put next to @${a}.`}
        action={<Button href="/vs">Pick two people</Button>}
      />
    );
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
          <Section quiet fallback={null}>
            <Actions a={left.identity.login} b={right.identity.login} />
          </Section>
        </>
      }
    >
      <h1 className="sr-only">
        {left.identity.login} versus {right.identity.login}
      </h1>
      <Section
        fallback={
          <Coming a={left.identity} b={right.identity} reading={!kept} />
        }
        error={(e, retry) => (
          <Said
            bare
            title="This Versus could not be read"
            text={
              e.name === "TimeoutError" || !e.message
                ? "GitHub stopped answering, so there is nothing fair to compare yet."
                : e.message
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
        )}
      >
        <Body picker={picker} />
      </Section>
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

function Coming({ a, b, reading }: { a: Identity; b: Identity; reading: boolean }) {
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

function useVersus(): { v: VersusFull; reading: boolean; failed: boolean; retry: () => void } {
  const { a, b } = Route.useParams();
  const hydrated = useHydrated();
  const light = useSuspenseQuery(versusQuery(a, b)).data;
  const whole = light.people.a.read.complete && light.people.b.read.complete;
  const full = useQuery({ ...versusFullQuery(a, b), enabled: hydrated && !whole });
  return {
    v: (hydrated ? full.data : undefined) ?? light,
    reading: !whole && (!hydrated || full.isPending),
    failed: !whole && hydrated && full.isError && !isTokenLost(full.error),
    retry: () => void full.refetch(),
  };
}

function Body({ picker }: { picker: ReactNode }) {
  const { a, b } = Route.useParams();
  const { now } = Route.useLoaderData();
  const { user } = Route.useRouteContext();
  const { v, reading, failed, retry } = useVersus();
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
        retry();
        if (together.isError) void together.refetch();
      }}
    />
  );
}

function Actions({ a, b }: { a: string; b: string }) {
  const { origin } = Route.useLoaderData();
  const toast = useToast();
  const { v } = useVersus();
  const known = v.rows.filter((r) => r.a !== null || r.b !== null);
  const copy = () =>
    void Promise.resolve(
      navigator.clipboard?.writeText(`${window.location.origin}/vs/${a}/${b}`) ??
        Promise.reject(new Error()),
    ).then(
      () => toast("Link to the Versus copied"),
      () => toast("The link could not be copied", "error"),
    );
  return (
    <>
      <ShareButton
        origin={origin}
        title="Share this Versus"
        trigger={(open) => (
          <Button icon={Image01} onClick={open}>
            Make a Card
          </Button>
        )}
        choices={[
          {
            id: "versus",
            title: "Versus",
            about: "Two people side by side.",
            url: `/api/cards/vs/${a}/${b}/versus`,
            width: 640,
            height: 170 + known.length * 34,
            link: `/vs/${a}/${b}`,
            share: `@${a} versus @${b}, view by view.`,
            alt: `${nameOf(v.people.a)} versus ${nameOf(v.people.b)}`,
          },
        ]}
      />
      <Button icon={Share07} onClick={copy}>
        Share
      </Button>
    </>
  );
}
