import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate, useRouteContext } from "@tanstack/react-router";
import { Download, FileText, Link2, LogIn } from "lucide-react";
import {
  groupWork,
  isWorkGate,
  monthName,
  periodDates,
  PRODUCT,
  type Work,
  type WorkGate,
} from "@commitscape/data";
import { grouped, many } from "@commitscape/ui";
import {
  Button,
  Section,
  SectionState,
  Segmented,
  Skel,
  SkelRows,
  Tick,
} from "@commitscape/ui/sheet";
import { Section as Part } from "#/components/Boundary";
import { YouSpace } from "#/components/YouSpace";
import { monthAnchor } from "#/components/you/days";
import { WorkDoc, WorkHead } from "#/components/you/WorkDoc";
import { shareMyWork } from "#/functions/work";
import { signIn } from "#/lib/auth-client";
import { profileLookupQuery, workQuery } from "#/lib/queries";
import { useToast } from "#/lib/toast";

type Show = "hidden" | "counts" | "named";

type Search = {
  from: string;
  to: string;
  filter?: string;
  off?: string;
  prs?: "only";
  show?: Show;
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
      ...(s.show === "counts" || s.show === "named" ? { show: s.show } : {}),
    };
  },
  loaderDeps: ({ search }) => ({ from: search.from, to: search.to }),
  loader: async ({ params, context, deps }) => {
    if (typeof window !== "undefined")
      void context.queryClient.prefetchQuery(workQuery(params.login, deps.from, deps.to, null));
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

const queryOf = (search: Search) =>
  new URLSearchParams({
    from: search.from,
    to: search.to,
    ...(search.filter ? { filter: search.filter } : {}),
  }).toString();

function ProofOfWork() {
  const { login } = Route.useParams();
  const search = Route.useSearch();
  const { data: lookup } = useSuspenseQuery(profileLookupQuery(login));
  if (lookup.status !== "ok")
    return (
      <YouSpace title="Proof of Work">
        <Section last>
          <SectionState
            title={
              lookup.status === "hidden"
                ? "This Proof of Work is hidden"
                : `No one called @${login}`
            }
            text={
              lookup.status === "hidden"
                ? "This person has chosen to stay out, so their Proof of Work shows nothing."
                : "GitHub has no person by that name. Check its spelling, or search for them."
            }
            minHeight={360}
          />
        </Section>
      </YouSpace>
    );
  const id = lookup.identity;
  return <Proof login={id.login} name={id.name ?? id.login} self={lookup.self} search={search} />;
}

function useGate(login: string, search: Search): WorkGate | null {
  const base = useQuery(workQuery(login, search.from, search.to, null)).data;
  const gated = !!base && isWorkGate(base);
  const narrowed = useQuery({
    ...workQuery(login, search.from, search.to, search.filter ?? null),
    enabled: gated && !!search.filter,
  }).data;
  if (!base || !isWorkGate(base)) return null;
  if (!search.filter) return base;
  return narrowed && isWorkGate(narrowed) ? narrowed : null;
}

const here = () =>
  typeof window === "undefined" ? "/" : `${window.location.pathname}${window.location.search}`;

function Proof({
  login,
  name,
  self,
  search,
}: {
  login: string;
  name: string;
  self: boolean;
  search: Search;
}) {
  const gate = useGate(login, search);
  const { user } = useRouteContext({ from: "__root__" });
  const visitor = !user;
  const base = useQuery(workQuery(login, search.from, search.to, null)).data;
  const ready = base !== undefined && !(gate && visitor);
  return (
    <YouSpace
      title="Proof of Work"
      actions={
        ready ? <Actions login={login} search={search} self={self} gated={!!gate} /> : undefined
      }
    >
      <Section last className="lg:items-start lg:justify-between">
        <div className="flex min-w-0 flex-1 flex-col gap-5 lg:max-w-[720px]">
          <WorkHead
            name={name}
            from={search.from}
            to={search.to}
            filter={search.filter ?? null}
            self={!!base && !isWorkGate(base) && base.scope === "self"}
          />
          <div className="border-t border-rule pt-5">
            <Part
              fallback={<DocSkeleton />}
              error={(e, retry) => (
                <SectionState
                  kind="error"
                  title="This Proof of Work could not be read"
                  text={
                    e.name === "TimeoutError" || !e.message
                      ? "GitHub stopped answering. Nothing is lost: try again, or pick a shorter period."
                      : e.message
                  }
                  action={{ label: "Try again", onClick: retry }}
                  minHeight={320}
                />
              )}
            >
              <Results login={login} name={name} search={search} />
            </Part>
          </div>
        </div>
        <aside
          aria-label="What to show"
          className="flex w-full shrink-0 flex-col lg:sticky lg:top-[76px] lg:w-[280px]"
        >
          <Rail login={login} search={search} self={self} visitor={visitor} />
        </aside>
      </Section>
    </YouSpace>
  );
}

function DocSkeleton() {
  return (
    <div aria-busy className="flex flex-col gap-6">
      <div className="flex flex-wrap gap-x-10 gap-y-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex flex-col gap-2">
            <Skel w={56} h={22} />
            <Skel w={110} h={8} />
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-2.5 border-t border-rule pt-4">
        <Skel h={8} />
        <Skel w="45%" h={8} />
      </div>
      {[0, 1].map((m) => (
        <div key={m} className="flex flex-col gap-3">
          <div className="flex items-center justify-between border-b border-rule pb-2">
            <Skel w={150} h={18} />
            <Skel w={110} h={10} />
          </div>
          <Skel w={230} h={10} />
          <SkelRows n={3} avatar={false} />
        </div>
      ))}
    </div>
  );
}

function Actions({
  login,
  search,
  self,
  gated,
}: {
  login: string;
  search: Search;
  self: boolean;
  gated: boolean;
}) {
  const { origin } = Route.useLoaderData();
  const toast = useToast();
  const query = queryOf(search);
  const work = useQuery({
    ...workQuery(login, search.from, search.to, search.filter ?? null),
    enabled: self && !gated,
  }).data;
  const share = useMutation({
    mutationFn: (w: Work) => {
      const privateRepos =
        search.show === "named"
          ? [...new Set(w.items.filter((i) => i.private).map((i) => i.repo))]
          : [];
      return shareMyWork({
        data: {
          login,
          from: search.from,
          to: search.to,
          filter: search.filter ?? null,
          privateRepos,
          counts: search.show === "counts",
        },
      });
    },
    onSuccess: ({ id }) =>
      void navigator.clipboard
        ?.writeText(`${origin}/u/${login}/work/${id}`)
        .then(() => toast("Link copied. It keeps this Proof of Work as it is now.")),
    onError: (e) => toast(e instanceof Error ? e.message : "Could not make the link."),
  });
  const copy = () => {
    if (gated) return void signIn(here());
    const loaded = work && !isWorkGate(work) ? work : null;
    if (self && loaded) return share.mutate(loaded);
    void navigator.clipboard
      ?.writeText(`${origin}/u/${login}/work?${query}`)
      .then(() =>
        toast(self ? "Link copied. Others who open it see your public work." : "Link copied"),
      );
  };
  const download = (file: string) =>
    gated
      ? { onClick: () => void signIn(here()) }
      : { href: `/api/work/u/${login}/${file}?${query}` };
  return (
    <>
      <Button icon={Download} {...download("proof.md")}>
        Markdown
      </Button>
      <Button icon={FileText} {...download("proof.pdf")}>
        PDF
      </Button>
      <Button variant="primary" icon={Link2} onClick={copy} disabled={share.isPending}>
        Copy link
      </Button>
    </>
  );
}

type Preset = "month" | "quarter" | "year" | "custom";

function presets(): Record<Exclude<Preset, "custom">, { from: string; to: string }> {
  return {
    month: periodDates("last-month"),
    quarter: periodDates("last-3-months"),
    year: periodDates("last-year"),
  };
}

function presetOf(search: Search): Preset {
  const p = presets();
  for (const k of ["month", "quarter", "year"] as const)
    if (p[k].from === search.from && p[k].to === search.to) return k;
  return "custom";
}

const short = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

function RailGroup({
  title,
  children,
  note,
}: {
  title: string;
  children: ReactNode;
  note?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2.5 border-rule py-4 first:pt-0 [&+&]:border-t">
      <span className="t-small-m text-ink-2">{title}</span>
      {children}
      {note && <span className="t-small text-ink-3 text-pretty">{note}</span>}
    </div>
  );
}

function Rail({
  login,
  search,
  self,
  visitor,
}: {
  login: string;
  search: Search;
  self: boolean;
  visitor: boolean;
}) {
  const navigate = useNavigate({ from: Route.fullPath });
  const [custom, setCustom] = useState(false);
  const preset = custom ? "custom" : presetOf(search);
  const set = (change: Partial<Search>) =>
    void navigate({ search: (s) => ({ ...s, ...change }), replace: true, resetScroll: false });
  return (
    <div className="flex flex-col">
      <RailGroup title="Period" note={`${short(search.from)} – ${short(search.to)}`}>
        <Segmented<Preset>
          className="self-start"
          label="Period"
          value={preset}
          onChange={(v) => {
            if (v === "custom") return setCustom(true);
            setCustom(false);
            set({ ...presets()[v], off: undefined, filter: undefined });
          }}
          options={[
            { value: "month", label: "Month" },
            { value: "quarter", label: "Quarter" },
            { value: "year", label: "Year" },
            { value: "custom", label: "Custom" },
          ]}
        />
        {preset === "custom" && (
          <div className="flex items-center gap-2">
            <input
              type="date"
              aria-label="From"
              value={search.from}
              max={search.to}
              onChange={(e) => DATE.test(e.target.value) && set({ from: e.target.value })}
              className="h-[26px] min-w-0 flex-1 rounded-md border border-rule-strong bg-canvas px-1.5 t-small text-ink"
            />
            <span className="t-small text-ink-3">to</span>
            <input
              type="date"
              aria-label="To"
              value={search.to}
              min={search.from}
              onChange={(e) => DATE.test(e.target.value) && set({ to: e.target.value })}
              className="h-[26px] min-w-0 flex-1 rounded-md border border-rule-strong bg-canvas px-1.5 t-small text-ink"
            />
          </div>
        )}
      </RailGroup>
      <Part
        fallback={
          <RailGroup title="Repositories">
            <SkelRows n={3} avatar={false} />
          </RailGroup>
        }
      >
        <RailRepos login={login} search={search} set={set} self={self} visitor={visitor} />
      </Part>
    </div>
  );
}

function Plain({ repos }: { repos: { repo: string; note: string }[] }) {
  return (
    <RailGroup title="Repositories">
      <div className="flex flex-col">
        {repos.map((r) => {
          const [owner = "", name = r.repo] = r.repo.split("/");
          return (
            <div key={r.repo} className="flex h-8 items-center justify-between gap-2">
              <span className="min-w-0 truncate t-body">
                <span className="text-ink-3">{owner} / </span>
                <span className="text-ink">{name}</span>
              </span>
              <span className="shrink-0 t-small text-ink-3 tabular-nums">{r.note}</span>
            </div>
          );
        })}
      </div>
    </RailGroup>
  );
}

function RailRepos({
  login,
  search,
  set,
  self,
  visitor,
}: {
  login: string;
  search: Search;
  set: (change: Partial<Search>) => void;
  self: boolean;
  visitor: boolean;
}) {
  const { data: base } = useSuspenseQuery(workQuery(login, search.from, search.to, null));
  if (isWorkGate(base) && visitor)
    return (
      <Plain
        repos={base.repositories.slice(0, 12).map((r) => ({
          repo: r.repo,
          note: many(r.commits, "commit", "commits"),
        }))}
      />
    );
  if (isWorkGate(base))
    return (
      <RailGroup title="Repositories" note="Pick one repository to read just its work.">
        <div className="flex flex-col">
          {base.repositories.slice(0, 12).map((r) => (
            <button
              key={r.repo}
              type="button"
              onClick={() => set({ filter: search.filter === r.repo ? undefined : r.repo })}
              className="plain-button flex h-8 items-center justify-between gap-2 rounded-md px-1.5 text-start hover:bg-hover"
              aria-pressed={search.filter === r.repo}
            >
              <span className="flex min-w-0 items-center gap-2 t-body">
                <span
                  className={
                    search.filter === r.repo
                      ? "truncate font-medium text-ink"
                      : "truncate text-ink-2"
                  }
                >
                  {r.repo}
                </span>
              </span>
              <span className="t-small text-ink-3 tabular-nums">{grouped(r.commits)}</span>
            </button>
          ))}
        </div>
      </RailGroup>
    );
  const off = new Set((search.off ?? "").split(",").filter(Boolean));
  const repos = [...new Set(base.items.map((i) => i.repo))].map((repo) => {
    const items = base.items.filter((i) => i.repo === repo);
    return {
      repo,
      private: items.some((i) => i.private),
      prs: items.filter((i) => i.kind === "pr").length,
      commits: items.filter((i) => i.kind === "commit").length,
    };
  });
  repos.sort((a, b) => b.prs - a.prs || b.commits - a.commits);
  const toggle = (repo: string, on: boolean) => {
    const next = new Set(off);
    if (on) next.delete(repo);
    else next.add(repo);
    set({ off: next.size > 0 ? [...next].join(",") : undefined });
  };
  const months = groupWork(
    base.items.filter((i) => !off.has(i.repo) && (search.prs !== "only" || i.kind === "pr")),
  );
  const privates = repos.filter((r) => r.private);
  if (visitor)
    return repos.length > 0 ? (
      <Plain
        repos={repos.map((r) => ({
          repo: r.repo,
          note: r.prs > 0 ? `${grouped(r.prs)} merged` : "commits only",
        }))}
      />
    ) : null;
  return (
    <>
      {repos.length > 0 && (
        <RailGroup title="Repositories">
          <div className="flex flex-col gap-1">
            {repos.map((r) => {
              const [owner = "", name = r.repo] = r.repo.split("/");
              return (
                <div key={r.repo} className="flex h-8 items-center justify-between gap-2">
                  <Tick
                    checked={!off.has(r.repo)}
                    onChange={(on) => toggle(r.repo, on)}
                    label={
                      <span className={off.has(r.repo) ? "t-body text-ink-3" : "t-body"}>
                        <span className="text-ink-3">{owner} / </span>
                        <span className={off.has(r.repo) ? "" : "font-medium text-ink"}>
                          {name}
                        </span>
                      </span>
                    }
                  />
                  <span className="shrink-0 t-small text-ink-3 tabular-nums">
                    {r.prs > 0 ? `${grouped(r.prs)} merged` : "commits only"}
                  </span>
                </div>
              );
            })}
          </div>
        </RailGroup>
      )}
      <RailGroup
        title="Include"
        note={
          search.prs === "only"
            ? "Only merged pull requests."
            : "Merged pull requests, and commits on each repository's main branch."
        }
      >
        <Segmented
          className="self-start"
          label="Include"
          value={search.prs === "only" ? "prs" : "both"}
          onChange={(v) => set({ prs: v === "prs" ? "only" : undefined })}
          options={[
            { value: "prs", label: "Pull requests" },
            { value: "both", label: "And commits" },
          ]}
        />
      </RailGroup>
      {self && privates.length > 0 && (
        <RailGroup
          title="Private work"
          note={`${privates.map((p) => p.repo).join(", ")} ${privates.length === 1 ? "is" : "are"} private: ${search.show === "named" ? "anyone with the link sees its titles" : search.show === "counts" ? "anyone with the link sees only how much" : "the link leaves it out"}.`}
        >
          <Segmented<Show>
            className="self-start"
            label="Private work"
            value={search.show ?? "hidden"}
            onChange={(v) => set({ show: v === "hidden" ? undefined : v })}
            options={[
              { value: "hidden", label: "Hidden" },
              { value: "counts", label: "Counts" },
              { value: "named", label: "Named" },
            ]}
          />
        </RailGroup>
      )}
      {months.length > 1 && (
        <RailGroup title="On this page">
          <nav aria-label="Months" className="flex flex-col gap-1">
            {months.map((m) => (
              <a
                key={m.month}
                href={`#${monthAnchor(m.month)}`}
                className="t-body text-ink-2 no-underline hover:text-ink"
              >
                {monthName(m.month)}
              </a>
            ))}
          </nav>
        </RailGroup>
      )}
    </>
  );
}

function Results({ login, name, search }: { login: string; name: string; search: Search }) {
  const { data: base } = useSuspenseQuery(workQuery(login, search.from, search.to, null));
  if (isWorkGate(base))
    return search.filter ? (
      <Narrowed login={login} name={name} search={search} />
    ) : (
      <Gated gate={base} />
    );
  return <Shown work={base} name={name} search={search} />;
}

function Narrowed({ login, name, search }: { login: string; name: string; search: Search }) {
  const { data: read } = useSuspenseQuery(
    workQuery(login, search.from, search.to, search.filter ?? null),
  );
  if (isWorkGate(read)) return <Gated gate={read} />;
  return <Shown work={read} name={name} search={search} />;
}

function Gated({ gate }: { gate: WorkGate }) {
  const about = gate.atLeast ? "at least" : "about";
  if (!gate.signedIn)
    return (
      <SectionState
        icon={LogIn}
        title="This period needs your own GitHub allowance"
        text={`Its ${many(gate.prs, "pull request", "pull requests")} and ${many(gate.commits, "commit", "commits")}${gate.filter ? ` in ${gate.filter}` : ""} take ${about} ${many(gate.requests, "GitHub request", "GitHub requests")}; a visitor gets ${grouped(gate.budget)}. Sign in to use your own, or pick a shorter period.`}
        action={{ label: "Sign in with GitHub", onClick: () => void signIn(here()) }}
        minHeight={320}
      />
    );
  return (
    <SectionState
      icon={LogIn}
      title="This period needs you to sign in again"
      text={`${many(gate.prs, "merged pull request", "merged pull requests")} and ${gate.atLeast ? "at least" : "about"} ${many(gate.commits, "commit", "commits")}${gate.filter ? ` in ${gate.filter}` : ""}: reading them takes ${gate.atLeast ? "at least" : "about"} ${many(gate.requests, "request", "requests")}, more than the ${gate.budget} the Site's shared GitHub allowance gives one Proof of Work. Sign in again to use your own, or pick a shorter period or one repository.`}
      action={{ label: "Sign in with GitHub", onClick: () => void signIn(here()) }}
      minHeight={320}
    />
  );
}

function Shown({ work, name, search }: { work: Work; name: string; search: Search }) {
  const off = new Set((search.off ?? "").split(",").filter(Boolean));
  const shown: Work = {
    ...work,
    items: work.items.filter((i) => !off.has(i.repo) && (search.prs !== "only" || i.kind === "pr")),
  };
  return (
    <WorkDoc
      work={shown}
      name={name}
      head={false}
      empty={
        <SectionState
          title="Nothing in this period"
          text={
            work.items.length > 0
              ? "Every repository is left out. Tick one in the list to show its work."
              : "No merged pull request and no commit on a main branch in these days. Try a longer period."
          }
          minHeight={240}
        />
      }
    />
  );
}
