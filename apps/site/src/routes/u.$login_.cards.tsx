import { useState } from "react";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { PRODUCT } from "@commitscape/data";
import {
  cardAt,
  CARD_COLOURS,
  CardsLoading,
  CardsMessage,
  CardsView,
  copyText,
  optionsQuery,
  parseOptions,
  type CardChoices,
  type CardColour,
  type CardForm,
} from "@commitscape/ui";
import { useMode } from "@commitscape/ui/theme";
import { useNotify } from "@commitscape/ui/ds";
import { Section } from "#/components/Boundary";
import { PersonPicker } from "#/components/PersonPicker";
import { SubjectPicker } from "#/components/studio/SubjectPicker";
import { YouSpace } from "#/components/YouSpace";
import { track } from "#/lib/analytics";
import { imageMarkdownOf, markdownOf } from "#/lib/markdown";
import { cardPageQuery, profileLookupQuery } from "#/lib/queries";

type Search = {
  card?: string;
  shape?: "strip" | "preview";
  colour?: CardColour;
  photo?: "off";
  themes?: "light";
  small?: "off";
  repo?: string;
  org?: string;
  vs?: string;
};

const EARLIER = [
  [/^standing-/, "place"],
  [/^repo-.*\//, "repository"],
  [/^versus-/, "versus"],
] as const;

const stilled = (url: string) => `${url}${url.includes("?") ? "&" : "?"}still`;

function cardOf(value: string): string {
  const moved = EARLIER.find(([pattern]) => pattern.test(value));
  if (moved) return moved[1];
  return cardAt("person", value)?.kind ?? value;
}

export const Route = createFileRoute("/u/$login_/cards")({
  staticData: { frame: "you" },
  validateSearch: (s: Record<string, unknown>): Search => {
    const text = (k: string, most: number) =>
      typeof s[k] === "string" && (s[k] as string).length <= most ? (s[k] as string) : undefined;
    const { colour } = parseOptions(s);
    const card = text("card", 120);
    const repo = text("repo", 140);
    const org = text("org", 39);
    const vs = text("vs", 39);
    return {
      ...(card ? { card: cardOf(card) } : {}),
      ...(s.shape === "strip" || s.shape === "preview" ? { shape: s.shape } : {}),
      ...(colour !== CARD_COLOURS[0] ? { colour } : {}),
      ...(s.photo === "off" ? { photo: "off" as const } : {}),
      ...(s.themes === "light" ? { themes: "light" as const } : {}),
      ...(s.small === "off" ? { small: "off" as const } : {}),
      ...(repo ? { repo } : {}),
      ...(org ? { org } : {}),
      ...(vs ? { vs } : {}),
    };
  },
  loaderDeps: ({ search }) => ({ repo: search.repo, org: search.org, vs: search.vs }),
  loader: async ({ params, context, deps }) => {
    const lookup = await context.queryClient.ensureQueryData(profileLookupQuery(params.login));
    if (lookup.status === "ok")
      void context.queryClient.prefetchQuery(cardPageQuery(params.login, deps));
    return { lookup, origin: context.origin ?? "" };
  },
  head: ({ params }) => ({ meta: [{ title: `@${params.login}’s Cards · ${PRODUCT}` }] }),
  component: Cards,
});

function Cards() {
  const { login } = Route.useParams();
  const { lookup } = Route.useLoaderData();
  const navigate = useNavigate();
  return (
    <YouSpace
      title="Cards"
      wide
      actions={
        <PersonPicker
          label="Somebody else’s Card"
          title="Whose Cards"
          not={[login]}
          onPick={(other) => void navigate({ to: "/u/$login/cards", params: { login: other } })}
        />
      }
    >
      {lookup.status !== "ok" ? (
        <CardsMessage
          title={lookup.status === "hidden" ? "No Cards here" : `No one called @${login}`}
          reason={
            lookup.status === "hidden"
              ? "This person has chosen to stay out, so they have no Cards."
              : "GitHub has no person by that name."
          }
        />
      ) : (
        <Section fallback={<CardsLoading />}>
          <Chosen login={lookup.identity.login} />
        </Section>
      )}
    </YouSpace>
  );
}

function Chosen({ login }: { login: string }) {
  const search = Route.useSearch();
  const { origin } = Route.useLoaderData();
  const navigate = useNavigate({ from: Route.fullPath });
  const [mode] = useMode();
  const notify = useNotify();
  const query = cardPageQuery(login, { repo: search.repo, org: search.org, vs: search.vs });
  const [settled, setSettled] = useState(query);
  const same = settled.queryKey.join("|") === query.queryKey.join("|");
  const next = useQuery({ ...query, enabled: !same });
  if (!same && next.isSuccess) setSettled(query);
  const busy = !same && !next.isError;
  const first = useSuspenseQuery(settled).data;
  const waiting = first.status === "reading";
  const live = useQuery({ ...settled, refetchInterval: waiting ? 4000 : false, enabled: waiting });
  const page = live.data ?? first;
  if (page.status === "reading")
    return (
      <CardsMessage
        title={`Reading @${login} from GitHub`}
        reason="The Cards appear here on their own within a minute."
      />
    );

  const choices: CardChoices = {
    colour: search.colour ?? "land",
    shape: search.shape ?? "card",
    both: search.themes !== "light",
    narrow: search.small !== "off",
    photo: search.photo !== "off",
  };
  const entry = page.entries.find((e) => e.id === search.card) ?? page.entries[0]!;
  const form = entry.forms.find((f) => f.shape === choices.shape) ?? entry.forms[0]!;

  const address = (
    f: CardForm,
    format: "svg" | "png",
    theme: "light" | "dark",
    narrow: boolean,
  ) => {
    const q = optionsQuery(
      { colour: choices.colour, photo: choices.photo, shape: f.shape, narrow },
      theme,
    );
    return `${f.base}.${format}${q ? `?${q}` : ""}`;
  };
  const url = `${origin}${form.base}`;
  const link = `${origin}${entry.href}`;
  const style = optionsQuery({
    colour: choices.colour,
    photo: choices.photo,
    shape: form.shape,
    narrow: false,
  });
  const snippet = markdownOf(url, entry.alt, link, style, {
    dark: choices.both,
    narrow: choices.narrow && form.narrow,
  });

  const go = (next: Search) => void navigate({ search: next, replace: true, resetScroll: false });
  const change = (next: Partial<CardChoices>) => {
    const to = { ...choices, ...next };
    go({
      ...search,
      colour: to.colour === "land" ? undefined : to.colour,
      shape: to.shape === "card" ? undefined : to.shape,
      themes: to.both ? undefined : "light",
      small: to.narrow ? undefined : "off",
      photo: to.photo ? undefined : "off",
    });
  };

  const choosers = {
    repository: (
      <SubjectPicker
        kind="repository"
        name={page.about.repository?.name ?? null}
        given={page.about.repository?.given ?? false}
        options={page.suggestions.repositories}
        waiting={busy}
        onPick={(repo) => go({ ...search, repo })}
      />
    ),
    organisation: (
      <SubjectPicker
        kind="organisation"
        name={page.about.organisation?.name ?? null}
        given={page.about.organisation?.given ?? false}
        options={page.suggestions.organisations}
        waiting={busy}
        onPick={(org) => go({ ...search, org })}
      />
    ),
    versus: (
      <SubjectPicker
        kind="person"
        name={page.about.versus ? `@${page.about.versus.name}` : null}
        given={page.about.versus?.given ?? false}
        options={page.suggestions.people}
        waiting={busy}
        onPick={(vs) => go({ ...search, vs })}
      />
    ),
  };

  return (
    <CardsView
      entries={page.entries}
      selected={entry.id}
      choices={choices}
      greeting={page.greeting}
      about={page.about}
      choosers={choosers}
      pageOf={(what, name) =>
        what === "repository"
          ? `/gh/${name}`
          : what === "organisation"
            ? `/org/${name}`
            : `/u/${name}`
      }
      waiting={busy}
      mode={mode}
      picture={(f, theme, narrow) => stilled(address(f, "svg", theme, narrow))}
      snippet={snippet}
      download={address(form, "png", mode === "dark" ? "dark" : "light", false)}
      elsewhere={[
        { label: "Image address", text: `${origin}${address(form, "svg", "light", false)}` },
        { label: "Markdown", text: imageMarkdownOf(url, entry.alt, link, style) },
        { label: "Page", text: link },
      ]}
      onSelect={(card) => go({ ...search, card, shape: undefined })}
      onChange={change}
      onCopy={() =>
        void copyText(snippet).then(
          () => {
            track("card copied", { card: entry.id, what: "readme" });
            notify({ text: "Copied for your README" });
          },
          () => notify({ kind: "failed", text: "Your browser did not allow copying" }),
        )
      }
    />
  );
}
