import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Download01, Eye, File06, Link01, Share07 } from "@untitledui/icons";
import {
  cappedWords,
  chosenWork,
  inFilter,
  isWorkGate,
  periodDates,
  PRODUCT,
  type Work,
  type WorkGate,
  type WorkItem,
} from "@commitscape/data";
import { reasonOf } from "@commitscape/ui/arriving";
import {
  firstName,
  isOff,
  offAfter,
  ProofDoc,
  ProofEditor,
  proofOf,
  ProofPanel,
  ProofPosts,
  Waiting,
  type Period,
} from "@commitscape/ui/person";
import { Button, useNotify } from "@commitscape/ui/ds";
import { Section } from "#/components/Boundary";
import { YouSpace } from "#/components/YouSpace";
import { deleteMyCopy, shareCopy } from "#/functions/copies";
import { signIn } from "#/lib/auth-client";
import { useHydrated } from "#/lib/hydrated";
import { profileLookupQuery, workMoreQuery, workQuery } from "#/lib/queries";

type Search = {
  from: string;
  to: string;
  filter?: string;
  off?: string;
  prs?: "only";
  show?: "counts";
  reviews?: 0;
  see?: 1;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const Route = createFileRoute("/u/$login_/work")({
  staticData: { frame: "you" },
  validateSearch: (s: Record<string, unknown>): Search => {
    const last = periodDates("last-3-months");
    const from = typeof s.from === "string" && DATE.test(s.from) ? s.from : last.from;
    const to = typeof s.to === "string" && DATE.test(s.to) ? s.to : last.to;
    return {
      from,
      to,
      ...(typeof s.filter === "string" && s.filter ? { filter: s.filter } : {}),
      ...(typeof s.off === "string" && s.off ? { off: s.off } : {}),
      ...(s.prs === "only" ? { prs: "only" as const } : {}),
      ...(s.show === "counts" ? { show: "counts" as const } : {}),
      ...(s.reviews === 0 || s.reviews === "0" ? { reviews: 0 as const } : {}),
      ...(s.see === 1 || s.see === "1" ? { see: 1 as const } : {}),
    };
  },
  loaderDeps: ({ search }) => ({ from: search.from, to: search.to }),
  loader: async ({ params, context, deps }) => {
    void context.queryClient.prefetchQuery(workQuery(params.login, deps.from, deps.to, null));
    void context.queryClient.prefetchQuery(workMoreQuery(params.login, deps.from, deps.to, null));
    return {
      lookup: await context.queryClient.ensureQueryData(profileLookupQuery(params.login)),
      origin: context.origin ?? "",
    };
  },
  head: ({ params }) => ({
    meta: [
      { title: `@${params.login}’s Proof of Work on ${PRODUCT}` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ProofOfWork,
});

function ProofOfWork() {
  const { login } = Route.useParams();
  const { data: lookup } = useSuspenseQuery(profileLookupQuery(login));
  if (lookup.status !== "ok")
    return (
      <YouSpace title="Proof of work">
        <Said
          title={
            lookup.status === "hidden" ? "This Proof of Work is hidden" : `No one called @${login}`
          }
          text={
            lookup.status === "hidden"
              ? "This person has chosen to stay out, so their Proof of Work shows nothing."
              : "GitHub has no person by that name. Check its spelling, or search for them."
          }
        />
      </YouSpace>
    );
  const id = lookup.identity;
  return <Editor login={id.login} name={id.name ?? id.login} self={lookup.self} />;
}

function Said({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-4 px-6 py-10 max-sm:px-4">
      <div className="flex max-w-140 flex-col gap-1">
        <h2 className="type-title-28 text-balance text-primary">{title}</h2>
        <p className="type-body-14 text-pretty text-secondary">{text}</p>
      </div>
      {children}
    </div>
  );
}

const here = () =>
  typeof window === "undefined" ? "/" : `${window.location.pathname}${window.location.search}`;

const queryOf = (search: Search, self: boolean) =>
  new URLSearchParams({
    from: search.from,
    to: search.to,
    ...(search.filter ? { filter: search.filter } : {}),
    ...(search.off ? { off: search.off } : {}),
    ...(search.prs ? { prs: search.prs } : {}),
    ...(self ? { show: search.show ?? "hidden" } : {}),
  }).toString();

const offOf = (search: Search) => (search.off ?? "").toLowerCase().split(",").filter(Boolean);

function presets() {
  return {
    month: periodDates("last-month"),
    quarter: periodDates("last-3-months"),
    year: periodDates("last-year"),
  };
}

function periodOf(search: Search): Period {
  const p = presets();
  for (const k of ["month", "quarter", "year"] as const)
    if (p[k].from === search.from && p[k].to === search.to) return k;
  return "dates";
}

function useSet() {
  const navigate = useNavigate({ from: Route.fullPath });
  return (change: Partial<Search>) =>
    void navigate({ search: (s) => ({ ...s, ...change }), replace: true, resetScroll: false });
}

function Editor({ login, name, self }: { login: string; name: string; self: boolean }) {
  const search = Route.useSearch();
  const set = useSet();
  const { user } = Route.useRouteContext();
  const hydrated = useHydrated();
  const base = useQuery(workQuery(login, search.from, search.to, null)).data;
  const gated = !!base && isWorkGate(base);
  const actions = hydrated && base !== undefined && !(gated && !user);
  return (
    <YouSpace
      title="Proof of work"
      phoneActions={false}
      wide
      actions={actions ? <Actions login={login} self={self} gated={gated} /> : undefined}
    >
      {search.see === 1 && (
        <div className="flex gap-2 p-4 sm:hidden">
          <Button size="lg" icon={ArrowLeft} onClick={() => set({ see: undefined })}>
            Back
          </Button>
          <Button
            size="lg"
            icon={Download01}
            href={`/api/work/u/${login}/proof.pdf?${queryOf(search, self)}`}
          >
            PDF
          </Button>
        </div>
      )}
      <Section
        fallback={<Coming />}
        error={(e, retry) => (
          <Said
            title="This Proof of Work could not be read"
            text={
              e.name === "TimeoutError" || !e.message
                ? "GitHub stopped answering. Nothing is lost: try again, or pick a shorter period."
                : reasonOf(e)
            }
          >
            <Button onClick={retry}>Try again</Button>
          </Said>
        )}
      >
        <Read login={login} name={name} self={self} />
      </Section>
    </YouSpace>
  );
}

function Coming() {
  return (
    <div className="flex flex-col gap-6 p-6 max-sm:p-4">
      <Waiting height={80} label="Reading what is on it" />
      <Waiting height={640} label="Reading the Proof of Work" />
    </div>
  );
}

function Read({ login, name, self }: { login: string; name: string; self: boolean }) {
  const search = Route.useSearch();
  const { data: base } = useSuspenseQuery(workQuery(login, search.from, search.to, null));
  if (isWorkGate(base))
    return search.filter ? (
      <Narrowed login={login} name={name} self={self} />
    ) : (
      <Gated gate={base} />
    );
  return <Shown login={login} name={name} self={self} work={base} />;
}

function Narrowed({ login, name, self }: { login: string; name: string; self: boolean }) {
  const search = Route.useSearch();
  const { data: read } = useSuspenseQuery(
    workQuery(login, search.from, search.to, search.filter ?? null),
  );
  if (isWorkGate(read)) return <Gated gate={read} />;
  return <Shown login={login} name={name} self={self} work={read} />;
}

const count = (n: number, one: string) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : `${one}s`}`;

function Gated({ gate }: { gate: WorkGate }) {
  const set = useSet();
  const about = gate.atLeast ? "at least" : "about";
  const where = gate.filter ? ` in ${gate.filter}` : "";
  return (
    <Said
      title={
        gate.signedIn
          ? "This period needs you to sign in again"
          : "This period needs your own GitHub allowance"
      }
      text={
        gate.signedIn
          ? `${count(gate.prs, "merged pull request")} and ${about} ${count(gate.commits, "commit")}${where}: reading them takes ${about} ${count(gate.requests, "request")}, more than the ${gate.budget} the Site's shared GitHub allowance gives one Proof of Work. Sign in again to use your own, or pick a shorter period or one repository.`
          : `Its ${count(gate.prs, "pull request")} and ${count(gate.commits, "commit")}${where} take ${about} ${count(gate.requests, "GitHub request")}; a visitor gets ${gate.budget}. Sign in to use your own, or pick a shorter period.`
      }
    >
      <Button variant="primary" onClick={() => void signIn(here())}>
        Sign in with GitHub
      </Button>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => set({ ...presets().month, filter: undefined, off: undefined })}>
          Last month only
        </Button>
        {gate.signedIn &&
          gate.repositories.slice(0, 8).map((r) => (
            <Button
              key={r.repo}
              variant="tertiary"
              onClick={() => set({ filter: gate.filter === r.repo ? undefined : r.repo })}
            >
              {r.repo}
            </Button>
          ))}
      </div>
    </Said>
  );
}

function chosen(work: Work, search: Search, self: boolean): Work {
  return chosenWork(
    { ...work, items: work.items.filter((i) => inFilter(i, search.filter ?? null)) },
    {
      off: offOf(search),
      prsOnly: search.prs === "only",
      show: self ? (search.show ?? "hidden") : undefined,
    },
  );
}

function repositoriesOf(items: readonly WorkItem[], off: ReadonlySet<string>, prsOnly: boolean) {
  const by = new Map<string, { private: boolean; count: number }>();
  for (const i of items) {
    const r = by.get(i.repo) ?? { private: i.private, count: 0 };
    if (!prsOnly || i.kind === "pr") r.count++;
    by.set(i.repo, r);
  }
  return [...by]
    .map(([repo, r]) => ({ repo, ...r, on: !isOff(off, repo) }))
    .sort((a, b) => b.count - a.count || a.repo.localeCompare(b.repo));
}

function Shown({
  login,
  name,
  self,
  work,
}: {
  login: string;
  name: string;
  self: boolean;
  work: Work;
}) {
  const search = Route.useSearch();
  const set = useSet();
  const { user } = Route.useRouteContext();
  const [dates, setDates] = useState(false);
  const more = useSuspenseQuery(workMoreQuery(login, search.from, search.to, work.filter)).data;
  const shown = chosen(work, search, self);
  const off = new Set(offOf(search));
  const inPlace = work.items.filter((i) => inFilter(i, search.filter ?? null));
  const period = dates ? "dates" : periodOf(search);
  const proof = proofOf(shown.items, search.from, search.to, more);
  const repositories = repositoriesOf(inPlace, off, search.prs === "only");
  const panel = (
    <ProofPanel
      period={period}
      from={search.from}
      to={search.to}
      onPeriod={(p) => {
        if (p === "dates") return setDates(true);
        setDates(false);
        set({ ...presets()[p], off: undefined, filter: undefined });
      }}
      onDates={(from, to) => set({ from, to })}
      filter={search.filter ?? null}
      onFilter={(filter) => set({ filter: filter ?? undefined })}
      repositories={repositories}
      onRepositories={(repos, on) => {
        const next = offAfter(
          off,
          repositories.map((r) => r.repo),
          repos,
          on,
        );
        set({ off: next.length > 0 ? next.join(",") : undefined });
      }}
      private={
        self && inPlace.some((i) => i.private) ? (search.show === "counts" ? "count" : "out") : null
      }
      onPrivate={(v) => set({ show: v === "count" ? "counts" : undefined })}
      reviews={user ? { on: search.reviews !== 0, count: more ? more.reviews.pulls : null } : null}
      onReviews={(on) => set({ reviews: on ? undefined : 0 })}
      commits={{
        on: search.prs !== "only",
        count: inPlace.filter((i) => i.kind === "commit").length,
      }}
      onCommits={(on) => set({ prs: on ? undefined : "only" })}
    />
  );
  const doc = (
    <ProofDoc
      login={login}
      name={name}
      from={search.from}
      to={search.to}
      at={work.at}
      items={shown.items}
      more={more}
      reviews={search.reviews !== 0}
      capped={cappedWords(work.capped)}
    />
  );
  return (
    <ProofEditor
      see={search.see === 1}
      lead={
        self
          ? "The page beside this is what they get."
          : `The page beside this is ${firstName(name)}’s public work.`
      }
      pieces={proof.pieces}
      days={proof.days}
      drawing={
        <ProofPosts
          items={shown.items}
          proof={proof}
          from={search.from}
          label={`${name}: a post for each piece of work`}
          height={72}
          width={358}
        />
      }
      panel={panel}
      bar={
        <>
          <Button size="lg" icon={Eye} onClick={() => set({ see: 1 })} className="flex-1">
            See the page
          </Button>
          <Send login={login} self={self} phone />
        </>
      }
      missing={
        more === null
          ? "What was released and reviewed could not be read, so it is left off."
          : null
      }
      doc={doc}
    />
  );
}

/** Makes the link and copies it: a kept copy for your own, the address itself for somebody else's. */
function Send({
  login,
  self,
  gated = false,
  phone = false,
}: {
  login: string;
  self: boolean;
  gated?: boolean;
  phone?: boolean;
}) {
  const search = Route.useSearch();
  const notify = useNotify();
  const [made, setMade] = useState<string | null>(null);
  const work = useQuery({
    ...workQuery(login, search.from, search.to, search.filter ?? null),
    enabled: self && !gated,
  }).data;
  const put = (url: string, said: string) =>
    void Promise.resolve(navigator.clipboard?.writeText(url) ?? Promise.reject(new Error())).then(
      () => notify({ text: said }),
      () => notify({ kind: "failed", text: `Could not copy. The link is ${url}` }),
    );
  const share = useMutation({
    mutationFn: () =>
      shareCopy({
        data: {
          kind: "work",
          login,
          from: search.from,
          to: search.to,
          filter: search.filter ?? null,
          counts: search.show === "counts",
          off: offOf(search),
          prsOnly: search.prs === "only",
          reviews: search.reviews !== 0,
        },
      }),
    onSuccess: ({ id, path }) => {
      setMade(id);
      put(
        `${window.location.origin}${path}`,
        "Link copied. It keeps this Proof of Work as it is now.",
      );
    },
    onError: (e) =>
      notify({
        kind: "failed",
        text: e instanceof Error ? reasonOf(e) : "Could not make the link.",
      }),
  });
  const takeBack = useMutation({
    mutationFn: (id: string) => deleteMyCopy({ data: { id } }),
    onSuccess: () => {
      setMade(null);
      notify({ text: "The link opens nothing now." });
    },
    onError: (e) =>
      notify({
        kind: "failed",
        text: e instanceof Error ? reasonOf(e) : "Could not take it back.",
      }),
  });
  const copy = () => {
    if (gated) return void signIn(here());
    if (self && work && !isWorkGate(work)) return share.mutate();
    put(
      `${window.location.origin}/u/${login}/work?${queryOf({ ...search, see: undefined }, false)}`,
      self ? "Link copied. Others who open it see your public work." : "Link copied",
    );
  };
  return (
    <>
      {made && !phone && (
        <Button variant="tertiary" onClick={() => takeBack.mutate(made)}>
          Take it back
        </Button>
      )}
      <Button
        variant="primary"
        size={phone ? "lg" : "sm"}
        icon={phone ? Share07 : Link01}
        onClick={copy}
        disabled={share.isPending}
        className={phone ? "flex-1" : undefined}
      >
        {phone ? "Send the link" : "Copy link"}
      </Button>
    </>
  );
}

function Actions({ login, self, gated }: { login: string; self: boolean; gated: boolean }) {
  const search = Route.useSearch();
  const query = queryOf(search, self);
  const download = (file: string) =>
    gated
      ? { onClick: () => void signIn(here()) }
      : { href: `/api/work/u/${login}/${file}?${query}` };
  return (
    <>
      <Button icon={File06} {...download("proof.md")}>
        Markdown
      </Button>
      <Button icon={Download01} {...download("proof.pdf")}>
        PDF
      </Button>
      <Send login={login} self={self} gated={gated} />
    </>
  );
}
