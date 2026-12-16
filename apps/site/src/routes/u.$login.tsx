import { Suspense, useState, type ReactNode } from "react";
import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
  Award,
  Building2,
  Check,
  Eraser,
  Eye,
  GitPullRequest,
  Glasses,
  Hourglass,
  Info,
  Link2,
  Lock,
  MapPin,
  Minus,
  Share,
  Star,
  Swords,
  Zap,
  type LucideIcon,
} from "lucide-react";
import {
  isLogin,
  PRODUCT,
  type BuildFailure,
  type Identity,
  type Profile,
} from "@commitscape/data";
import { compact, Donut, grouped, Tooltip } from "@commitscape/ui";
import {
  Avatar,
  Badge,
  Button,
  Cell,
  Col,
  Columns,
  Count,
  Delta,
  GitHubMark,
  GroupHead,
  Ledger,
  Meter,
  MoreLink,
  RepoCell,
  Rows,
  SecHead,
  Section,
  SectionState,
  Segmented,
  Signed,
  Skel,
  SkelBars,
  SkelLedger,
  SkelRows,
  Swatch,
  Th,
  TimeColumns,
  Tr,
  langColour,
  type Bar,
} from "@commitscape/ui/sheet";
import { Section as Part } from "#/components/Boundary";
import { YouSpace } from "#/components/YouSpace";
import { YouWindow } from "#/components/YouWindow";
import { useYouSpan, youSearch, type YouSpan } from "#/lib/you-span";
import { beforeIn, daysIn, nextAchievements } from "#/components/you/days";
import { startBuild } from "#/functions/repos";
import {
  engineQuery,
  fullProfileQuery,
  liveEngineQuery,
  profileLookupQuery,
  profileQuery,
  standingsQuery,
  traitsQuery,
  youWindowQuery,
} from "#/lib/queries";
import { useHydrated } from "#/lib/hydrated";
import { useRemember } from "#/lib/recent";
import { useToast } from "#/lib/toast";

const DAY = 24 * 3600;

export const Route = createFileRoute("/u/$login")({
  staticData: { frame: "you" },
  validateSearch: youSearch,
  loaderDeps: ({ search }) => ({ w: search.w }),
  loader: async ({ params, context, deps }) => {
    const lookup = await context.queryClient.ensureQueryData(profileLookupQuery(params.login));
    if (lookup.status === "ok") {
      const kept = lookup.fetchedAt !== null && lookup.fetchedAt > Date.now() / 1000 - DAY;
      const profile = profileQuery(params.login);
      if (kept) await context.queryClient.ensureQueryData(profile).catch(() => undefined);
      else void context.queryClient.prefetchQuery(profile);
      void context.queryClient.prefetchQuery(youWindowQuery(params.login, deps.w ?? "1y"));
    }
    return { lookup, origin: context.origin ?? "" };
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

type Words = { they: string; their: string; them: string; self: boolean };

const wordsOf = (self: boolean): Words =>
  self
    ? { they: "you", their: "your", them: "you", self }
    : { they: "they", their: "their", them: "them", self };

function ProfilePage() {
  const { login } = Route.useParams();
  const { data: lookup } = useSuspenseQuery(profileLookupQuery(login));
  useRemember(lookup.status === "ok" ? { kind: "person", id: lookup.identity.login } : null);
  const missing = (title: string, text: string, action?: { label: string; href: string }) => (
    <YouSpace title="Profile">
      <Section last>
        <SectionState title={title} text={text} action={action} minHeight={360} />
      </Section>
    </YouSpace>
  );
  if (lookup.status === "not_found" && !isLogin(login))
    return missing(
      "That is not a GitHub username",
      "GitHub usernames are letters, digits and single hyphens, up to 39 characters. Check the address, or search for them.",
    );
  if (lookup.status === "not_found")
    return missing(
      `No one called @${login}`,
      "GitHub has no person by that name. Check its spelling, or search for them.",
    );
  if (lookup.status === "hidden")
    return missing(
      "This Profile is hidden",
      "This person has chosen to stay out of comparisons, so their Profile shows nothing.",
    );
  if (lookup.status === "organization")
    return missing(
      `${lookup.identity?.name ?? login} is an organisation`,
      "Profiles are about people. Its repositories, their Vitals and who keeps them going are on its organisation page.",
      { label: "Open the organisation", href: `/org/${login}` },
    );
  if (lookup.status !== "ok") return null;
  return <Person identity={lookup.identity} self={lookup.self} />;
}

function Person({ identity, self }: { identity: Identity; self: boolean }) {
  const { user } = Route.useRouteContext();
  const span = useYouSpan();
  const w = wordsOf(self);
  const login = identity.login;
  return (
    <YouSpace
      title="Profile"
      window={<YouWindow />}
      actions={
        <Button
          icon={GitHubMark}
          label="Open on GitHub"
          variant="ghost"
          href={`https://github.com/${identity.login}`}
          external
        />
      }
    >
      <Section className="lg:items-center">
        <Head identity={identity} />
        <div className="flex shrink-0 items-center gap-2 lg:ms-auto lg:self-start">
          <Actions identity={identity} self={self} viewer={user?.login ?? null} />
        </div>
      </Section>
      <Part fallback={<HeroSkeleton />}>
        <MonthByMonth login={login} span={span} w={w} />
      </Part>
      <Section>
        <Columns>
          <Col w={620}>
            <SecHead
              title={`How ${w.they} work`}
              sub={`Each Archetype is a written rule over ${w.their} numbers. The first that fits is ${self ? "yours" : "theirs"}.`}
            />
            <Part fallback={<SkelRows n={6} avatar={false} />}>
              <Archetypes login={login} w={w} />
            </Part>
          </Col>
          <Col>
            <span id="achievements" className="sr-only" />
            <Part fallback={<SkelRows n={6} avatar={false} />}>
              <Achievements login={login} />
            </Part>
          </Col>
        </Columns>
      </Section>
      <Section className="lg:flex-col! lg:gap-4!" id="standings">
        <SecHead
          title={`Where ${w.they} work`}
          sub="Public repositories, most commits first. Standing is the place by Surviving Lines, where commitscape has read the repository."
        />
        <Part fallback={<SkelRows n={4} avatar={false} />}>
          <WhereTheyWork login={login} w={w} />
        </Part>
      </Section>
      <Section last>
        <Col className="lg:max-w-[560px]">
          <SecHead
            title="Languages"
            sub={`${self ? "Your" : "Their"} commits, by each repository's main language.`}
          />
          <Part fallback={<SkelRows n={4} avatar={false} />}>
            <Languages login={login} span={span} />
          </Part>
        </Col>
      </Section>
    </YouSpace>
  );
}

function Actions({
  identity,
  self,
  viewer,
}: {
  identity: Identity;
  self: boolean;
  viewer: string | null;
}) {
  const toast = useToast();
  const { origin } = Route.useLoaderData();
  const versus = self
    ? "/vs"
    : viewer
      ? `/vs/${viewer}/${identity.login}`
      : `/vs/${identity.login}`;
  return (
    <>
      <Button icon={Swords} href={versus}>
        Versus
      </Button>
      <Button
        icon={Share}
        onClick={() =>
          void navigator.clipboard
            ?.writeText(`${origin}/u/${identity.login}`)
            .then(() => toast("Link to the Profile copied"))
        }
      >
        Share profile
      </Button>
    </>
  );
}

function Head({ identity }: { identity: Identity }) {
  const hydrated = useHydrated();
  const traitsAnswer = useQuery({ ...traitsQuery(identity.login), enabled: hydrated }).data;
  const traits = hydrated ? traitsAnswer : undefined;
  const archetype = traits?.archetypes[0];
  const since = new Date(identity.createdAt).getUTCFullYear();
  const site = identity.website?.replace(/^https?:\/\//, "").replace(/\/$/, "");
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-4 sm:flex-row sm:items-center sm:gap-5">
      <Avatar login={identity.login} name={identity.name ?? identity.login} size={72} />
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="m-0 t-display text-ink">{identity.name ?? identity.login}</h2>
          {archetype && <Badge tone="brand">{archetype.title}</Badge>}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 t-body text-ink-2">
          <span>@{identity.login}</span>
          {identity.company && (
            <span className="inline-flex items-center gap-1.5">
              <Building2 size={14} aria-hidden className="text-ink-3" />
              {identity.company.replace(/^@/, "")}
            </span>
          )}
          {identity.location && (
            <span className="inline-flex items-center gap-1.5">
              <MapPin size={14} aria-hidden className="text-ink-3" />
              {identity.location}
            </span>
          )}
          {site && (
            <a
              href={
                identity.website?.startsWith("http")
                  ? identity.website
                  : `https://${identity.website}`
              }
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex items-center gap-1.5 text-ink-2 no-underline hover:text-ink"
            >
              <Link2 size={14} aria-hidden className="text-ink-3" />
              {site}
            </a>
          )}
          <span className="text-ink-3">On GitHub since {since}</span>
        </div>
        {identity.bio && (
          <p className="m-0 max-w-[640px] t-body text-ink-2 text-pretty">{identity.bio}</p>
        )}
      </div>
    </div>
  );
}

function HeroSkeleton() {
  return (
    <Section>
      <SkelLedger />
      <div className="flex flex-1 flex-col gap-4">
        <Skel w={180} h={16} />
        <SkelBars n={12} h={200} />
      </div>
    </Section>
  );
}

const BEFORE: Record<YouSpan, string> = {
  "30d": "on the 30 days before",
  "90d": "on the 90 days before",
  "1y": "on the 12 months before",
  all: "",
};

type Lens = "contributions" | "prs";

function monthStart(key: string): number {
  const [y = 1970, m = 1] = key.split("-").map(Number);
  return Date.UTC(y, m - 1, 1) / 1000;
}

function MonthByMonth({ login, span, w }: { login: string; span: YouSpan; w: Words }) {
  const { data: profile } = useSuspenseQuery(profileQuery(login));
  const hydrated = useHydrated();
  const figuresQuery = useQuery({ ...youWindowQuery(login, span), enabled: hydrated });
  const engineAnswer = useQuery({ ...engineQuery(login), enabled: hydrated });
  const figures = hydrated ? figuresQuery.data : undefined;
  const engine = hydrated ? engineAnswer.data : undefined;
  const [lens, setLens] = useState<Lens>("contributions");
  const inWindow = daysIn(profile.calendar, span);
  const contributions = inWindow.days.reduce((a, b) => a + b, 0);
  const active = inWindow.days.filter((n) => n > 0).length;
  const before = beforeIn(profile.calendar, span);
  const delta =
    span !== "all" && before && before > 0 ? ((contributions - before) * 100) / before : null;
  const windowStart = (inWindow.firstDay * DAY) as number;
  const now = profile.fetchedAt;
  const shown =
    span === "all"
      ? profile.months
      : profile.months.filter((m) => monthStart(m.month) >= now - 400 * DAY);
  const first = shown[0] ? monthStart(shown[0].month) : now - 365 * DAY;
  const last = shown.at(-1);
  const to = last
    ? new Date(
        Date.UTC(Number(last.month.slice(0, 4)), Number(last.month.slice(5, 7)), 1),
      ).getTime() / 1000
    : now;
  const bars: Bar[] = shown.map((m) => {
    const at = monthStart(m.month);
    const past = span !== "all" && at + 28 * DAY < windowStart;
    if (lens === "prs") {
      const o = m.prs ?? { merged: m.prsMerged, open: 0, closed: 0 };
      const value = o.merged + o.open + o.closed;
      if (past) return { at, value, past };
      return { at, value, parts: STATES.map((s) => ({ value: o[s.key], colour: s.colour })) };
    }
    const k = m.kinds;
    if (past || !k) return { at, value: m.contributions, past, tone: "brand" as const };
    const counted = KINDS.reduce((n, kind) => n + k[kind.key], 0);
    const other = Math.max(0, m.contributions - counted);
    return {
      at,
      value: counted + other,
      parts: [
        ...KINDS.map((kind) => ({ value: k[kind.key], colour: kind.colour })),
        { value: other, colour: OTHER },
      ],
    };
  });
  const inside = shown.filter((_, i) => !bars[i]?.past);
  const kindTotal = (key: Kind) =>
    inside.some((m) => m.kinds) ? inside.reduce((n, m) => n + (m.kinds?.[key] ?? 0), 0) : null;
  const stateTotal = (key: State) =>
    inside.reduce((n, m) => n + (m.prs?.[key] ?? (key === "merged" ? m.prsMerged : 0)), 0);
  const unread = figuresQuery.isError || !!figures?.failed;
  const value = (n: number | null | undefined) =>
    n !== null && n !== undefined ? (
      grouped(n)
    ) : unread ? (
      <span className="t-small text-presence-gone-ink">Not read</span>
    ) : (
      <Skel w={40} h={12} />
    );
  const pw = profile.privateWork;
  const tipOf = (b: Bar, i: number) => {
    const m = shown[i];
    const title = new Date(b.at * 1000).toLocaleDateString("en-GB", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
    if (lens === "prs" && m?.prs) {
      const o = m.prs;
      return (
        <Tooltip
          title={`${title}: ${grouped(b.value)} opened`}
          rows={STATES.map((s) => ({
            label: s.label,
            value: grouped(o[s.key]),
            colour: s.colour,
          }))}
        />
      );
    }
    const k = m?.kinds;
    if (lens === "contributions" && k && m && !b.past) {
      const other = m.contributions - KINDS.reduce((n, kind) => n + k[kind.key], 0);
      return (
        <Tooltip
          title={`${title}: ${grouped(b.value)}`}
          rows={[
            ...KINDS.filter((kind) => kind.key !== "hidden" || k.hidden > 0).map((kind) => ({
              label: kind.label,
              value: grouped(k[kind.key]),
              colour: kind.colour,
            })),
            ...(other > 0 ? [{ label: "Other", value: grouped(other), colour: OTHER }] : []),
          ]}
        />
      );
    }
    return (
      <Tooltip
        title={title}
        rows={[
          {
            label: lens === "prs" ? "Pull requests opened" : "Contributions",
            value: grouped(b.value),
            colour: b.past ? "var(--data-past)" : "var(--data)",
          },
        ]}
      />
    );
  };
  return (
    <Section className="lg:items-stretch">
      <Ledger
        label="Contributions in the Window"
        figure={grouped(contributions)}
        below={delta !== null ? <Delta value={delta} unit="%" against={BEFORE[span]} /> : undefined}
        rows={[
          { label: "Pull requests merged", value: value(figures?.prsMerged) },
          { label: "Reviews given", value: value(figures?.reviews) },
          { label: "Commits", value: value(figures?.commits) },
          {
            label: "Active days",
            value: grouped(active),
            aux: `of ${grouped(inWindow.days.length)}`,
          },
          {
            label: "Surviving Lines",
            value:
              engine?.surviving != null ? (
                compact(engine.surviving)
              ) : engine === undefined && !engineAnswer.isError ? (
                <Skel w={40} h={12} />
              ) : (
                <span className="t-small text-ink-3">Not counted</span>
              ),
            explain: `Lines of ${w.their} at the heads of the repositories commitscape has read, that blame still gives to ${w.them}.`,
          },
        ]}
      />
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-4">
        <div className="flex flex-col gap-4">
          <SecHead
            title="Month by month"
            sub={
              lens === "prs"
                ? `${w.self ? "Your" : "Their"} pull requests by the month each was opened, and how it ended: merged, closed without merging, or still open.`
                : `What ${w.they} did each month, in public repositories${w.self ? " and your private ones" : ""}.`
            }
            right={
              <Segmented
                label="Month by month"
                value={lens}
                onChange={setLens}
                options={[
                  { value: "contributions", label: "Contributions" },
                  { value: "prs", label: "Pull requests" },
                ]}
              />
            }
          />
          {bars.length === 0 ? (
            <SectionState
              title="No contributions yet"
              text="GitHub counts none for them."
              minHeight={200}
            />
          ) : (
            <TimeColumns
              bars={bars}
              from={first}
              to={to}
              height={226}
              label={lens === "prs" ? "Pull requests a month" : "Contributions a month"}
              tip={tipOf}
              minPart={5}
            />
          )}
        </div>
        <div className="flex flex-col">
          <span aria-hidden className="h-px bg-rule" />
          <div className="flex min-h-[38px] flex-wrap items-center justify-between gap-x-6 gap-y-1">
            <span className="flex flex-wrap items-center gap-x-5 gap-y-1">
              {lens === "prs"
                ? STATES.map((s) => (
                    <LegendDot
                      key={s.key}
                      colour={s.colour}
                      label={s.label}
                      value={grouped(stateTotal(s.key))}
                    />
                  ))
                : KINDS.map((kind) => {
                    const n = kindTotal(kind.key) ?? (kind.figure ? figures?.[kind.figure] : null);
                    if (kind.key === "hidden" && !n) return null;
                    return (
                      <LegendDot
                        key={kind.key}
                        colour={kind.colour}
                        label={kind.label}
                        value={n != null ? grouped(n) : unread ? undefined : <Skel w={28} h={10} />}
                      />
                    );
                  })}
            </span>
            {pw && pw.repositories > 0 && (pw.commits > 0 || pw.prsMerged > 0) && (
              <span className="inline-flex items-center gap-1.5 t-small text-ink-3">
                <Lock size={12} aria-hidden />
                Private work, totals only: {grouped(pw.commits)} commits, {grouped(pw.prsMerged)}{" "}
                merged
              </span>
            )}
          </div>
        </div>
      </div>
    </Section>
  );
}

type Kind = "commits" | "prs" | "reviews" | "issues" | "hidden";
type State = "merged" | "closed" | "open";

const KINDS: {
  key: Kind;
  label: string;
  colour: string;
  figure: "commits" | "reviews" | "issues" | null;
}[] = [
  { key: "commits", label: "Commits", colour: "var(--data)", figure: "commits" },
  { key: "prs", label: "Pull requests", colour: "var(--cat-orchid)", figure: null },
  { key: "reviews", label: "Reviews", colour: "var(--cat-sky)", figure: "reviews" },
  { key: "issues", label: "Issues", colour: "var(--cat-slate)", figure: "issues" },
  { key: "hidden", label: "Private", colour: "var(--data-past)", figure: null },
];
const OTHER = "var(--data-past-soft)";

const STATES: { key: State; label: string; colour: string }[] = [
  { key: "merged", label: "Merged", colour: "var(--cat-violet)" },
  { key: "closed", label: "Closed, not merged", colour: "var(--cat-pink)" },
  { key: "open", label: "Still open", colour: "var(--cat-teal)" },
];

function LegendDot({ colour, label, value }: { colour: string; label: string; value?: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 t-small text-ink-2">
      <Swatch colour={colour} />
      {label}
      {value !== undefined && <span className="text-ink-3 tabular-nums">{value}</span>}
    </span>
  );
}

function Archetypes({ login, w }: { login: string; w: Words }) {
  const { data } = useSuspenseQuery(traitsQuery(login));
  const checks = data.checks ?? [];
  const firstMet = checks.find((c) => c.met)?.id;
  if (checks.length === 0)
    return (
      <SectionState
        title="No Archetype yet"
        text="Archetypes need 50 contributions or more."
        minHeight={200}
      />
    );
  return (
    <div className="flex flex-col">
      <Th>
        <Cell w={28} />
        <Cell grow>Archetype and its rule</Cell>
        <Cell className="justify-end">{w.self ? "Your numbers" : "Their numbers"}</Cell>
      </Th>
      <Rows className="border-t border-rule">
        {checks.map((c) => {
          const hers = c.id === firstMet;
          return (
            <Tr key={c.id} you={hers} className="min-h-14 py-2">
              <Cell w={28}>
                {c.met ? (
                  <span
                    className={
                      hers
                        ? "grid size-5 place-items-center rounded-full bg-data text-white"
                        : "grid size-5 place-items-center rounded-full border border-(--data) text-brand-600"
                    }
                  >
                    <Check size={12} strokeWidth={2.5} aria-hidden />
                  </span>
                ) : (
                  <span className="grid size-5 place-items-center rounded-full border border-rule-strong text-ink-4">
                    <Minus size={12} aria-hidden />
                  </span>
                )}
              </Cell>
              <Cell grow className="flex-col items-start gap-0.5">
                <span className="flex items-center gap-2">
                  <span className="t-body-m text-ink">{c.title}</span>
                  {hers && <Badge tone="brand">{w.self ? "Yours" : "Theirs"}</Badge>}
                  {c.met && !hers && <Badge outline>Also fits</Badge>}
                </span>
                <span className="t-small text-ink-3">{c.rule}</span>
              </Cell>
              <Cell className="max-w-[220px] justify-end text-end">
                <span className={c.met ? "t-body-m text-ink" : "t-body text-ink-2"}>
                  {c.numbers}
                </span>
              </Cell>
            </Tr>
          );
        })}
      </Rows>
      {!data.complete && (
        <p className="m-0 px-2 pt-2 t-small text-ink-3">
          Some rules read pull requests, which are still being read from GitHub.
        </p>
      )}
    </div>
  );
}

const REACHED = 6;

const MEDALS: Record<string, LucideIcon> = {
  "star-10k": Star,
  "prs-100": GitPullRequest,
  "prs-1000": GitPullRequest,
  "reviews-100": Glasses,
  "reviews-1000": Eye,
  demolition: Eraser,
  "streak-30": Zap,
  "streak-100": Zap,
  "surviving-10k": Award,
  "survivor-5y": Hourglass,
};

function Medal({ id, ahead = false }: { id: string; ahead?: boolean }) {
  const Icon = MEDALS[id] ?? Check;
  return (
    <span
      className={
        ahead
          ? "grid size-8 shrink-0 place-items-center rounded-full bg-sunken text-ink-3"
          : "grid size-8 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-600"
      }
    >
      <Icon size={15} aria-hidden />
    </span>
  );
}

function Achievements({ login }: { login: string }) {
  const { data } = useSuspenseQuery(traitsQuery(login));
  const { data: profile } = useSuspenseQuery(profileQuery(login));
  const hydrated = useHydrated();
  const engineAnswer = useQuery({ ...engineQuery(login), enabled: hydrated }).data;
  const engine = hydrated ? (engineAnswer ?? null) : null;
  const [all, setAll] = useState(false);
  const reached = data.achievements
    .filter((a) => a.earned)
    .sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
  const ahead = nextAchievements(
    data.achievements,
    profile.totals,
    engine,
    null,
    profile.fetchedAt,
  );
  const shownReached = all ? reached : reached.slice(0, REACHED);
  const date = (iso: string | null) =>
    iso
      ? new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: "UTC",
        })
      : null;
  return (
    <>
      <SecHead
        title="Achievements"
        count={`${reached.length} of ${data.achievements.length}`}
        sub={
          ahead.length > 0
            ? `Each with the day it happened, and the ${ahead.length === 1 ? "one" : ahead.length} still ahead.`
            : "Each with the day it happened."
        }
        right={
          reached.length > REACHED ? (
            <MoreLink onClick={() => setAll((a) => !a)}>
              {all ? "Fewer" : `All ${reached.length}`}
            </MoreLink>
          ) : undefined
        }
      />
      <div className="flex flex-col gap-3">
        <GroupHead>
          Reached <Count n={reached.length} />
        </GroupHead>
        {reached.length === 0 ? (
          <p className="m-0 px-2 t-small text-ink-3">None yet.</p>
        ) : (
          <Rows>
            {shownReached.map((a) => (
              <Tr key={a.id} className="min-h-14 py-2">
                <Medal id={a.id} />
                <Cell grow className="min-w-0 flex-col items-start">
                  <span className="max-w-full truncate t-body-m text-ink">{a.title}</span>
                  <span className="max-w-full truncate t-small text-ink-3">
                    {a.detail ?? a.rule}
                  </span>
                </Cell>
                {a.at && (
                  <span className="shrink-0 t-small text-ink-2 tabular-nums">{date(a.at)}</span>
                )}
              </Tr>
            ))}
          </Rows>
        )}
        {ahead.length > 0 && (
          <>
            <GroupHead>
              Closest ahead <Count n={Math.min(4, ahead.length)} />
            </GroupHead>
            <Rows>
              {ahead.slice(0, 4).map((a) => (
                <Tr key={a.id} className="min-h-14 py-2">
                  <Medal id={a.id} ahead />
                  <Cell grow className="flex-col items-stretch gap-1.5">
                    <span className="flex items-center justify-between gap-3">
                      <span className="t-body-m text-ink">{a.title}</span>
                      <span className="t-small text-ink-2 tabular-nums">{a.text}</span>
                    </span>
                    <Meter value={a.value} max={a.goal} label={a.title} />
                  </Cell>
                </Tr>
              ))}
            </Rows>
          </>
        )}
      </div>
    </>
  );
}

const REPOS_SHOWN = 8;

const FAILED: Record<BuildFailure, string> = {
  not_found: "GitHub has no such repository.",
  private: "It is private to the Site.",
  too_big: "Too big to read.",
  timed_out: "Reading took too long.",
  error: "The Builder failed.",
  paused: "Reading is paused.",
};

function WhereTheyWork({ login, w }: { login: string; w: Words }) {
  const full = useSuspenseQuery(fullProfileQuery(login));
  const profile = full.data;
  const { data: engineFirst } = useSuspenseQuery(engineQuery(login));
  const mounted = useHydrated();
  const live = useQuery({
    ...liveEngineQuery(login),
    enabled: mounted,
    initialData: engineFirst,
    staleTime: Infinity,
  });
  const engine = mounted && live.data ? live.data : engineFirst;
  const queryClient = useQueryClient();
  const toast = useToast();
  const [all, setAll] = useState(false);
  const repos = profile.repositories
    .filter((r) => w.self || !r.private)
    .sort((a, b) => b.commits - a.commits || b.prsMerged - a.prsMerged);
  if (repos.length === 0)
    return (
      <SectionState
        title="No public repositories yet"
        text={`GitHub shows no public work by ${w.them}.`}
        minHeight={160}
      />
    );
  const shown = all ? repos : repos.slice(0, REPOS_SHOWN);
  const read = async (owner: string, name: string) => {
    try {
      await startBuild({ data: { owner, repo: name } });
      toast(`Reading ${owner}/${name}. Standings show when it is done.`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not start reading it.");
    }
    await queryClient.refetchQueries({ queryKey: liveEngineQuery(login).queryKey });
  };
  return (
    <div className="flex w-full flex-col overflow-x-auto">
      <div className="min-w-[860px]">
        <Th>
          <Cell grow>Repository</Cell>
          <Cell w={72} num>
            Commits
          </Cell>
          <Cell w={72} num>
            Merged
          </Cell>
          <Cell w={72} num>
            Reviews
          </Cell>
          <Cell w={120} num>
            Lines
          </Cell>
          <Cell w={20} />
          <Cell w={150}>Standing</Cell>
          <Cell w={88} className="justify-end">
            First
          </Cell>
        </Th>
        <Rows className="border-t border-rule">
          {shown.map((r) => {
            const id = `${r.owner}/${r.name}`.toLowerCase();
            const built = engine.repos.find((e) => `${e.owner}/${e.name}`.toLowerCase() === id);
            const unread = engine.unread?.find((u) => `${u.owner}/${u.name}`.toLowerCase() === id);
            return (
              <Tr key={id} className="min-h-14">
                <Cell grow>
                  <RepoCell
                    owner={r.owner}
                    name={r.name}
                    language={r.language}
                    href={built ? `/u/${login}/${r.owner}/${r.name}` : `/gh/${r.owner}/${r.name}`}
                    meta={
                      r.private ? (
                        <Lock size={11} aria-label="Private" />
                      ) : r.stars > 0 ? (
                        <span>{compact(r.stars)} stars</span>
                      ) : undefined
                    }
                  />
                </Cell>
                <Cell w={72} num className="t-body-m text-ink">
                  {grouped(r.commits)}
                </Cell>
                <Cell w={72} num className="t-body text-ink">
                  {r.prsMerged > 0 ? grouped(r.prsMerged) : <span className="text-ink-4">–</span>}
                </Cell>
                <Cell w={72} num className="t-body text-ink">
                  {r.reviews > 0 ? grouped(r.reviews) : <span className="text-ink-4">–</span>}
                </Cell>
                <Cell w={120} num>
                  {r.linesAdded + r.linesRemoved > 0 ? (
                    <Signed added={r.linesAdded} removed={r.linesRemoved} short />
                  ) : (
                    <span className="text-ink-4">–</span>
                  )}
                </Cell>
                <Cell w={20} />
                <Cell w={150}>
                  {built ? (
                    <StandingCell owner={r.owner} name={r.name} login={login} />
                  ) : unread?.state === "reading" ? (
                    <span className="flex w-full flex-col gap-1">
                      <span className="inline-flex items-center gap-1.5 t-small-m text-brand-600">
                        <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-data" />
                        Reading
                      </span>
                      <span
                        aria-hidden
                        className="h-1 w-full overflow-hidden rounded-full bg-sunken"
                      >
                        <span className="block h-full w-1/3 animate-pulse rounded-full bg-data" />
                      </span>
                    </span>
                  ) : unread?.state === "failed" ? (
                    <span className="flex min-w-0 flex-col items-start">
                      <span className="t-small-m text-presence-gone-ink">Could not read</span>
                      <span className="flex items-center gap-1.5 t-micro text-ink-3">
                        {FAILED[unread.reason ?? "error"]}
                        {unread.canRead && (
                          <button
                            type="button"
                            onClick={() => void read(r.owner, r.name)}
                            className="plain-button focus-ring t-micro font-medium text-ink underline-offset-2 hover:underline"
                          >
                            Try again
                          </button>
                        )}
                      </span>
                    </span>
                  ) : unread?.state === "not_in_it" ? (
                    <span className="t-small text-ink-3">Not in its history</span>
                  ) : unread?.canRead ? (
                    <Button size="sm" onClick={() => void read(r.owner, r.name)}>
                      Read it
                    </Button>
                  ) : (
                    <span className="t-small text-ink-3">Not read</span>
                  )}
                </Cell>
                <Cell w={88} className="justify-end t-small text-ink-3 tabular-nums">
                  {r.first
                    ? new Date(r.first).toLocaleDateString("en-GB", {
                        month: "short",
                        year: "numeric",
                        timeZone: "UTC",
                      })
                    : "–"}
                </Cell>
              </Tr>
            );
          })}
        </Rows>
        {!profile.read.complete && (
          <p className="m-0 flex items-center gap-1.5 border-t border-rule px-2 pt-2 t-small text-ink-3">
            <Info size={13} aria-hidden className="shrink-0" />
            GitHub did not send the pull requests just now, so merged counts and lines are missing.
            <button
              type="button"
              onClick={() => void full.refetch()}
              className="plain-button focus-ring t-small font-medium text-ink underline-offset-2 hover:underline"
            >
              Try again
            </button>
          </p>
        )}
        {repos.length > REPOS_SHOWN && (
          <div className="flex h-9 items-center border-t border-rule px-2">
            <MoreLink onClick={() => setAll((a) => !a)}>
              {all ? "Show fewer" : `${repos.length - REPOS_SHOWN} more repositories`}
            </MoreLink>
          </div>
        )}
      </div>
    </div>
  );
}

function StandingCell(props: { owner: string; name: string; login: string }) {
  return (
    <Suspense fallback={<Skel w={80} />}>
      <StandingWords {...props} />
    </Suspense>
  );
}

function StandingWords({ owner, name, login }: { owner: string; name: string; login: string }) {
  const { data } = useSuspenseQuery(standingsQuery(owner, name, login, 1));
  const row = data?.people.find((p) => p.login?.toLowerCase() === login.toLowerCase());
  const people = data ? (data.total ?? data.counted) : 0;
  if (people <= 1) return <span className="t-small text-ink-3">No Standing, alone</span>;
  if (row?.survivingStatus === "counting")
    return <span className="t-small text-ink-3">Being counted</span>;
  const p = row ? data?.places?.[row.key]?.find((x) => x.view === "surviving") : undefined;
  if (!p) return <span className="t-small text-ink-3">No Surviving Lines</span>;
  if (p.of <= 1) return <span className="t-small text-ink-3">Only one person counted</span>;
  const top = p.place <= 3;
  return (
    <span className="t-body tabular-nums">
      <span className={top ? "font-semibold text-brand-600" : "font-semibold text-ink"}>
        #{p.place}
      </span>
      <span className={top ? "text-brand-600" : "text-ink-3"}> of {grouped(p.of)}</span>
    </span>
  );
}

const LANGS_SHOWN = 6;

function languagesOf(
  profile: Profile,
  span: YouSpan,
): { name: string; colour: string | null; commits: number }[] {
  const year = new Date().getUTCFullYear();
  const years =
    span === "all"
      ? profile.years
      : profile.years.filter((y) => y.year >= (span === "1y" ? year - 1 : year));
  const by = new Map<string, { name: string; colour: string | null; commits: number }>();
  for (const y of years)
    for (const l of y.languages) {
      const kept = by.get(l.name) ?? { name: l.name, colour: l.colour, commits: 0 };
      kept.commits += l.commits;
      by.set(l.name, kept);
    }
  return [...by.values()].filter((l) => l.commits > 0).sort((a, b) => b.commits - a.commits);
}

function Languages({ login, span }: { login: string; span: YouSpan }) {
  const { data: profile } = useSuspenseQuery(profileQuery(login));
  const langs = languagesOf(profile, span);
  if (langs.length === 0)
    return (
      <SectionState
        title="No languages yet"
        text="GitHub names no language for the repositories they commit to."
        minHeight={200}
      />
    );
  const all = langs.reduce((s, l) => s + l.commits, 0);
  const big = langs.filter((l) => l.commits * 20 >= all).length;
  const head = langs.slice(0, LANGS_SHOWN);
  const rest = langs.slice(LANGS_SHOWN);
  const restCommits = rest.reduce((s, l) => s + l.commits, 0);
  return (
    <div className="flex flex-col gap-4">
      <Donut
        label="Commits by language"
        figure={compact(all)}
        unit="commits"
        parts={[
          ...head.map((l) => ({ label: l.name, value: l.commits, colour: langColour(l.name) })),
          ...(restCommits > 0
            ? [{ label: `${rest.length} more`, value: restCommits, colour: "var(--data-past)" }]
            : []),
        ]}
      />
      <p className="m-0 flex items-center gap-1.5 px-2 t-small text-ink-3">
        <Info size={13} aria-hidden className="shrink-0" />
        {big >= 5
          ? `Polyglot: ${big} languages at 5% of commits or more.`
          : `Polyglot needs five languages at 5% or more; there ${big === 1 ? "is one" : `are ${big}`}.`}
      </p>
    </div>
  );
}
