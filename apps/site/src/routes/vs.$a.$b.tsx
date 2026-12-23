import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, redirect, useNavigate, useRouteContext } from "@tanstack/react-router";
import { Swords, UserX } from "lucide-react";
import { PRODUCT, type Identity, type ProfileLookup, type VersusFull } from "@commitscape/data";
import {
  BothWork,
  Facing,
  MonthByMonth,
  VersusHead,
  VersusPeople,
  VersusSkeleton,
  ViewByView,
  YearSideBySide,
} from "@commitscape/ui";
import { Button, MoreLink, Section as Sheet, SectionState } from "@commitscape/ui/sheet";
import { Section } from "#/components/Boundary";
import { PersonPicker, PersonSearch } from "#/components/PersonPicker";
import { ShareButton } from "#/components/ShareDialog";
import { ShareCopy } from "#/components/ShareCopy";
import { YouSpace } from "#/components/YouSpace";
import { YouWindow } from "#/components/YouWindow";
import { useYouSpan, youSearch, type YouSpan } from "#/lib/you-span";
import { profileLookupQuery, versusFullQuery, versusQuery } from "#/lib/queries";
import { isTokenLost } from "#/lib/token-lost";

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
    if (
      a.status === "ok" &&
      b.status === "ok" &&
      params.a.toLowerCase() !== params.b.toLowerCase()
    ) {
      const kept = [a, b].every(
        (l) => l.status === "ok" && l.fetchedAt !== null && l.fetchedAt > Date.now() / 1000 - DAY,
      );
      const versus = versusQuery(params.a, params.b);
      if (kept) await context.queryClient.ensureQueryData(versus).catch(() => undefined);
      else void context.queryClient.prefetchQuery(versus);
      void context.queryClient.prefetchQuery(versusFullQuery(params.a, params.b));
      return { a, b, origin: context.origin ?? "", kept };
    }
    return { a, b, origin: context.origin ?? "", kept: false };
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
  const { user } = useRouteContext({ from: "__root__" });
  const navigate = useNavigate();
  const put = (side: "a" | "b", login: string) =>
    void navigate({
      to: "/vs/$a/$b",
      params: side === "a" ? { a: login, b } : { a, b: login },
      search: (s: Record<string, unknown>) => ({ w: s.w as YouSpan | undefined }),
    });
  if (a.toLowerCase() === b.toLowerCase())
    return (
      <YouSpace title="Versus">
        <Sheet last>
          <SectionState
            icon={Swords}
            title="A Versus needs two people"
            text={`Pick someone to put next to @${a}.`}
            action={{ label: "Pick two people", href: "/vs" }}
            minHeight={360}
          />
        </Sheet>
      </YouSpace>
    );
  if (left.status !== "ok" || right.status !== "ok") {
    const refused = left.status !== "ok" ? left : right;
    const kept =
      left.status === "ok"
        ? { l: left, side: "a" as const }
        : right.status === "ok"
          ? { l: right, side: "b" as const }
          : null;
    return (
      <NoVersus
        words={refusal(refused as Exclude<ProfileLookup, { status: "ok" }>)}
        kept={kept ? { identity: kept.l.identity, side: kept.side } : null}
        onPick={(login) => (kept ? put(kept.side === "a" ? "b" : "a", login) : undefined)}
      />
    );
  }
  return (
    <YouSpace
      title="Versus"
      window={<YouWindow />}
      actions={
        <>
          <PersonPicker
            label={right.identity.name ?? `@${right.identity.login}`}
            current={right.identity.login}
            not={[left.identity.login]}
            onPick={(login) => put("b", login)}
          />
          <Section
            quiet
            fallback={
              <Button icon={Swords} disabled>
                Share
              </Button>
            }
          >
            <Share a={left.identity.login} b={right.identity.login} />
          </Section>
          <ShareCopy
            compact
            ask={{ kind: "versus", a: left.identity.login, b: right.identity.login }}
          />
        </>
      }
    >
      <h1 className="sr-only">
        {left.identity.login} versus {right.identity.login}
      </h1>
      <Section
        fallback={
          <>
            <VersusHead
              a={whoOf(left.identity, user?.login)}
              b={whoOf(right.identity, user?.login)}
            />
            <VersusSkeleton
              note={
                kept ? undefined : (
                  <span className="flex flex-wrap items-baseline gap-x-3">
                    <span className="t-body-m text-ink">Reading both from GitHub</span>
                    <span className="t-small text-ink-3">
                      Up to half a minute the first time; then it is kept.
                    </span>
                  </span>
                )
              }
            />
          </>
        }
        error={(e, retry) => (
          <>
            <VersusHead
              a={whoOf(left.identity, user?.login)}
              b={whoOf(right.identity, user?.login)}
            />
            <Sheet last>
              <div className="flex w-full flex-col items-center gap-2 pb-10">
                <SectionState
                  kind="error"
                  title="This Versus could not be read"
                  text={
                    e.name === "TimeoutError" || !e.message
                      ? "GitHub stopped answering, so there is nothing fair to compare yet."
                      : e.message
                  }
                  action={{ label: "Try again", onClick: retry }}
                  minHeight={320}
                />
                <MoreLink href="/vs">Pick someone else</MoreLink>
              </div>
            </Sheet>
          </>
        )}
      >
        <Body />
      </Section>
    </YouSpace>
  );
}

const whoOf = (identity: Identity, you: string | null | undefined) => ({
  login: identity.login,
  name: identity.name ?? identity.login,
  you: !!you && identity.login.toLowerCase() === you.toLowerCase(),
});

function useVersus(): { v: VersusFull; reading: boolean; failed: boolean } {
  const { a, b } = Route.useParams();
  const light = useSuspenseQuery(versusQuery(a, b)).data;
  const whole = light.people.a.read.complete && light.people.b.read.complete;
  const full = useQuery({ ...versusFullQuery(a, b), enabled: !whole });
  return {
    v: full.data ?? light,
    reading: !whole && full.isPending,
    failed: !whole && full.isError && !isTokenLost(full.error),
  };
}

function Body() {
  const { v, reading, failed } = useVersus();
  const span = useYouSpan();
  const { user } = useRouteContext({ from: "__root__" });
  const you = user?.login ?? null;
  return (
    <>
      <VersusPeople v={v} you={you} />
      <MonthByMonth v={v} span={span} you={you} />
      {failed && (
        <p role="status" className="m-0 px-4 pt-4 t-small text-ink-3 sm:px-sheet-pad">
          GitHub did not answer for their pull requests, so the views that need them are not known.
          Try again in a few minutes.
        </p>
      )}
      <ViewByView key={span} v={v} span={span} reading={reading} />
      <YearSideBySide v={v} span={span} you={you} />
      <BothWork v={v} you={you} />
    </>
  );
}

function Share({ a, b }: { a: string; b: string }) {
  const { origin } = Route.useLoaderData();
  const { v } = useVersus();
  const known = v.rows.filter((r) => r.a !== null || r.b !== null);
  return (
    <ShareButton
      origin={origin}
      title="Share this Versus"
      variant="secondary"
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
          alt: `${a} versus ${b}`,
        },
      ]}
    />
  );
}

function NoVersus({
  words,
  kept,
  onPick,
}: {
  words: string;
  kept: { identity: Identity; side: "a" | "b" } | null;
  onPick: (login: string) => void;
}) {
  return (
    <YouSpace title="Versus">
      <Sheet last>
        <div className="mx-auto flex w-full max-w-[420px] flex-col items-center gap-5 py-12 text-center">
          {kept ? (
            <Facing
              login={kept.identity.login}
              name={kept.identity.name ?? kept.identity.login}
              side={kept.side}
            />
          ) : (
            <UserX size={28} aria-hidden className="text-ink-3" />
          )}
          <div className="flex flex-col gap-1">
            <h2 className="m-0 t-h2 text-ink">No Versus here</h2>
            <p className="m-0 t-body text-ink-2 text-pretty">{words}</p>
          </div>
          {kept ? (
            <div className="w-full text-start">
              <PersonSearch
                onPick={onPick}
                not={[kept.identity.login]}
                placeholder={`Someone to put next to ${kept.identity.name ?? `@${kept.identity.login}`}`}
              />
            </div>
          ) : (
            <Button href="/vs">Pick two people</Button>
          )}
        </div>
      </Sheet>
    </YouSpace>
  );
}
