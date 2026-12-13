import { useEffect, useRef, useState } from "react";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { GalleryHorizontalEnd, LoaderCircle, UserX } from "lucide-react";
import { PRODUCT } from "@commitscape/data";
import {
  ACHIEVEMENT_CARD_SIZE,
  ARCHETYPE_CARD_SIZE,
  CARDS,
  compact,
  grouped,
  parseStyle,
  PERSON_CARDS,
  REPO_STATS_SIZE,
  STANDING_CARD_SIZE,
  styleQuery,
} from "@commitscape/ui";
import { Col, Section as Sheet, SectionState, Skel } from "@commitscape/ui/sheet";
import { Section } from "#/components/Boundary";
import { CardStudio, type CardChoice, type StudioState } from "#/components/CardStudio";
import { ShareButton } from "#/components/ShareDialog";
import { YouSpace } from "#/components/YouSpace";
import { cardGalleryQuery, profileLookupQuery, profileQuery } from "#/lib/queries";

type Search = {
  card?: string;
  preset?: string;
  accent?: string;
  bg?: string;
  corner?: string;
  mode?: "light" | "dark";
};

export const Route = createFileRoute("/u/$login_/cards")({
  staticData: { frame: "you" },
  validateSearch: (s: Record<string, unknown>): Search => {
    const text = (k: string) =>
      typeof s[k] === "string" && (s[k] as string).length <= 80 ? (s[k] as string) : undefined;
    const style = parseStyle(s);
    return {
      ...(text("card") ? { card: text("card") } : {}),
      ...(style.preset !== "classic" ? { preset: style.preset } : {}),
      ...(style.accent ? { accent: style.accent.slice(1) } : {}),
      ...(style.background ? { bg: style.background } : {}),
      ...(style.corner ? { corner: style.corner } : {}),
      ...(s.mode === "light" || s.mode === "dark" ? { mode: s.mode } : {}),
    };
  },
  loader: async ({ params, context }) => {
    const lookup = await context.queryClient.ensureQueryData(profileLookupQuery(params.login));
    if (lookup.status === "ok") {
      void context.queryClient.prefetchQuery(cardGalleryQuery(params.login));
      void context.queryClient.prefetchQuery(profileQuery(params.login));
    }
    return { lookup, origin: context.origin ?? "", mode: context.mode };
  },
  head: ({ params }) => ({ meta: [{ title: `@${params.login}’s Cards · ${PRODUCT}` }] }),
  component: Cards,
});

function Cards() {
  const { login } = Route.useParams();
  const { lookup } = Route.useLoaderData();
  if (lookup.status !== "ok")
    return (
      <YouSpace title="Cards">
        <Sheet last>
          <SectionState
            icon={UserX}
            title={lookup.status === "hidden" ? "No Cards here" : `No one called @${login}`}
            text={
              lookup.status === "hidden"
                ? "This person has chosen to stay out, so they have no Cards."
                : "GitHub has no person by that name."
            }
            minHeight={360}
          />
        </Sheet>
      </YouSpace>
    );
  const name = lookup.identity.name ?? lookup.identity.login;
  return (
    <YouSpace
      title="Cards"
      actions={
        <Section quiet fallback={null}>
          <ShareAll login={lookup.identity.login} name={name} />
        </Section>
      }
    >
      <Section fallback={<StudioSkeleton />} minHeight={420}>
        <Studio login={lookup.identity.login} name={name} />
      </Section>
    </YouSpace>
  );
}

function ShareAll({ login, name }: { login: string; name: string }) {
  const { origin } = Route.useLoaderData();
  const { about } = useChoices(login, name);
  return (
    <ShareButton
      choices={about}
      origin={origin}
      label="Share all"
      title={`Share ${name}’s Cards`}
    />
  );
}

function StudioSkeleton() {
  return (
    <div aria-busy className="flex w-full flex-col">
      <Sheet>
        <Col>
          <Skel w={120} h={18} />
          <Skel h={420} className="rounded-[14px]" />
        </Col>
        <Col w={340}>
          <Skel w={80} />
          <Skel h={64} />
          <Skel w={80} />
          <Skel h={120} />
        </Col>
      </Sheet>
      <Sheet last>
        <div className="grid w-full grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skel key={i} h={200} className="rounded-xl" />
          ))}
        </div>
      </Sheet>
    </div>
  );
}

function useChoices(
  login: string,
  name: string,
): { waiting: boolean; about: CardChoice[]; choices: CardChoice[] } {
  const first = useSuspenseQuery(cardGalleryQuery(login)).data;
  const waiting = !first.card;
  const live = useQuery({
    ...cardGalleryQuery(login),
    refetchInterval: waiting ? 4000 : false,
    enabled: waiting,
  });
  const partners = useQuery(profileQuery(login)).data?.partners ?? [];
  const data = live.data ?? first;
  if (!data.card) return { waiting: true, about: [], choices: [] };
  const card = data.card;
  const base = `/api/cards/u/${login}`;
  const profile = `/u/${login}`;
  const share: Record<(typeof PERSON_CARDS)[number], string> = {
    totals: `My work on GitHub: ${grouped(card.totals.prsMerged)} pull requests merged, ${grouped(card.totals.reviews)} reviews given.`,
    survival: card.engine
      ? `${compact(card.engine.surviving)}${card.engine.added ? ` of the ${compact(card.engine.added)}` : ""} lines I wrote still run.`
      : "The lines I wrote that still run.",
    repositories: "Where my work is.",
    calendar: "My last year on GitHub, a square a day.",
    languages: "What I wrote in, year by year.",
    preview: `${name} on ${PRODUCT}.`,
  };
  const about: CardChoice[] = [
    ...PERSON_CARDS.map((kind) => {
      const spec = CARDS[kind];
      return {
        id: kind,
        title: spec.title,
        about: spec.about,
        url: `${base}/${kind}`,
        ...spec.size(card),
        link: profile,
        share: share[kind],
        alt: `${name}: ${spec.title}`,
        group: "About you",
      };
    }),
    {
      id: "archetype",
      title: data.archetype ? `Archetype: ${data.archetype.title}` : "Archetype",
      about: data.archetype?.rule ?? "None of the rules fits yet.",
      url: `${base}/archetype`,
      ...ARCHETYPE_CARD_SIZE,
      link: profile,
      share: data.archetype ? `My Archetype: ${data.archetype.title}.` : "My Archetype.",
      alt: `${name}’s Archetype`,
      group: "About you",
    },
  ];
  const repos: CardChoice[] = data.standings.flatMap((r) => [
    {
      id: `standing-${r.owner}/${r.name}`,
      title: `Standing in ${r.name}`,
      about: `Your places among ${r.owner}/${r.name}’s people, never a score.`,
      url: `${base}/${r.owner}/${r.name}/standing`,
      ...STANDING_CARD_SIZE,
      link: `/u/${login}/${r.owner}/${r.name}`,
      share: `Where I stand in ${r.owner}/${r.name}.`,
      alt: `${name} in ${r.owner}/${r.name}`,
      group: "Repositories",
    },
    {
      id: `repo-${r.owner}/${r.name}`,
      title: `${r.owner}/${r.name}`,
      about: CARDS["repo-stats"].about,
      url: `/api/cards/gh/${r.owner}/${r.name}/repo-stats`,
      ...REPO_STATS_SIZE,
      link: `/gh/${r.owner}/${r.name}`,
      share: `${r.owner}/${r.name}, by the numbers.`,
      alt: `${r.owner}/${r.name} by the numbers`,
      group: "Repositories",
    },
  ]);
  const someone: CardChoice[] = partners
    .slice(0, 3)
    .map((p) => ({
      id: `versus-${p.login}`,
      title: `Versus @${p.login}`,
      about: "Two people, view by view: a winner for each, never a total.",
      url: `/api/cards/vs/${login}/${p.login}/versus`,
      width: 640,
      height: 170 + 8 * 34,
      link: `/vs/${login}/${p.login}`,
      share: `@${login} versus @${p.login}, view by view.`,
      alt: `${login} versus ${p.login}`,
      group: "With someone",
    }));
  const moments: CardChoice[] = data.achievements.map((a) => ({
    id: `achievement-${a.id}`,
    title: a.title,
    about: a.rule,
    url: `${base}/achievement-${a.id}`,
    ...ACHIEVEMENT_CARD_SIZE,
    link: profile,
    share: `${a.title}.`,
    alt: `${name}: ${a.title}`,
    group: "Moments",
  }));
  return { waiting: false, about, choices: [...about, ...repos, ...someone, ...moments] };
}

function Studio({ login, name }: { login: string; name: string }) {
  const search = Route.useSearch();
  const { origin, mode: siteMode } = Route.useLoaderData();
  const { waiting, choices } = useChoices(login, name);
  if (waiting)
    return (
      <Sheet last>
        <SectionState
          icon={LoaderCircle}
          title={`Reading @${login} from GitHub`}
          text="The Cards appear here on their own within a minute."
          minHeight={420}
        />
      </Sheet>
    );
  return (
    <Chosen
      choices={choices}
      origin={origin}
      first={{
        card: search.card ?? "totals",
        style: parseStyle(search as Record<string, unknown>),
        mode: search.mode ?? (siteMode === "dark" ? "dark" : "light"),
      }}
    />
  );
}

function Chosen({
  choices,
  origin,
  first,
}: {
  choices: CardChoice[];
  origin: string;
  first: StudioState;
}) {
  const navigate = useNavigate({ from: Route.fullPath });
  const [state, setState] = useState(first);
  const initial = useRef(state);
  useEffect(() => {
    if (state === initial.current) return;
    const t = setTimeout(() => {
      const q = Object.fromEntries(new URLSearchParams(styleQuery(state.style)));
      void navigate({
        search: {
          ...(state.card !== "totals" ? { card: state.card } : {}),
          ...q,
          mode: state.mode,
        },
        replace: true,
        resetScroll: false,
      });
    }, 300);
    return () => clearTimeout(t);
  }, [state, navigate]);
  if (choices.length === 0)
    return (
      <SectionState
        icon={GalleryHorizontalEnd}
        title="No Cards yet"
        text="Cards appear once GitHub has told us about this person."
        minHeight={420}
      />
    );
  return <CardStudio choices={choices} state={state} origin={origin} onChange={setState} />;
}
