import { useEffect, useMemo, useRef, useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { CommandPalette, CommandPaletteInput } from "@astryxdesign/core/CommandPalette";
import { Icon } from "@astryxdesign/core/Icon";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import type { SearchSource } from "@astryxdesign/core/Typeahead";
import { useQueries, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate, useRouteContext } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { MAX_COMPARED, MIN_COMPARED, PRODUCT, type Lookup } from "@commitscape/data";
import { COMPARED, CompareView, dataQuery, Page, PageHead, Panel, type CompareEntry } from "@commitscape/ui";
import { Section } from "#/components/Boundary";
import { startBuild } from "#/functions/repos";
import { comparedNames, reposOf, reposText } from "#/lib/compare";
import { LookupRow, useLookupSource, type Item } from "#/lib/lookup";
import { compareQuery, reportHeadQuery } from "#/lib/queries";
import { siteSource } from "#/lib/source";

type Search = { repos?: string };

export const Route = createFileRoute("/compare")({
  validateSearch: (s: Record<string, unknown>): Search => (typeof s.repos === "string" && s.repos !== "" ? { repos: s.repos } : {}),
  loaderDeps: ({ search }) => ({ repos: search.repos }),
  loader: async ({ deps, context }) => {
    const names = reposOf(deps.repos);
    if (!comparedNames(names)) return;
    const lookups = await context.queryClient.ensureQueryData(compareQuery(names)).catch(() => null);
    await Promise.all(
      (lookups ?? []).map(async (l) => {
        if (!l.report) return;
        const head = await context.queryClient.ensureQueryData(reportHeadQuery(l.owner, l.name, l.report.at)).catch(() => null);
        if (!head) return;
        const source = siteSource(l.owner, l.name, head.at, head.meta, head.ranges);
        await Promise.all(COMPARED.map((path) => context.queryClient.ensureQueryData(dataQuery(source, path, {}))));
      }),
    );
  },
  head: ({ match }) => {
    const names = reposOf(match.search.repos);
    const title = names.length > 0 ? `${names.join(" · ")} compared · ${PRODUCT}` : `Compare repositories · ${PRODUCT}`;
    return { meta: [{ title }, { name: "description", content: "Repositories side by side: Status, Maintainers, release rhythm, response times and who does the work." }] };
  },
  component: ComparePage,
});

function ComparePage() {
  const { repos } = Route.useSearch();
  const names = reposOf(repos);
  const navigate = useNavigate({ from: Route.fullPath });
  const [adding, setAdding] = useState(false);
  const go = (next: string[]) => void navigate({ search: { repos: reposText(next) }, resetScroll: false });
  const add = (
    <Button label="Add a repository" variant="secondary" size="sm" icon={<Icon icon={Plus} size="sm" />} onClick={() => setAdding(true)} isDisabled={names.length >= MAX_COMPARED} tooltip={names.length >= MAX_COMPARED ? `At most ${MAX_COMPARED} repositories` : undefined} />
  );
  return (
    <Page className="flex flex-col gap-6 pb-section">
      <PageHead eyebrow="Compare" title="Compare repositories" description="Two to four repositories side by side. Each row marks its strongest; there is no winner overall." actions={add} />
      {names.length > MAX_COMPARED && <Banner status="warning" title={`Compare at most ${MAX_COMPARED} repositories.`} endContent={<Button label={`Keep the first ${MAX_COMPARED}`} variant="secondary" size="sm" onClick={() => go(names.slice(0, MAX_COMPARED))} />} />}
      {comparedNames(names) ? (
        <Section fallback={<Skeleton height={640} />}>
          <Compared names={names} onRemove={(name) => go(names.filter((n) => n !== name))} />
        </Section>
      ) : names.length < MIN_COMPARED ? (
        <Panel title={names.length === 1 ? `Compare ${names[0]} with…` : "Pick repositories to compare"} description="Add a repository: search GitHub for one, or type owner/name.">
          <p className="m-0 type-body text-pretty">Each one gets a column: its Status, Maintainers and Bus Factor, release rhythm, how fast issues and pull requests are answered, how much of its code is older than a year, who does the work, and two years of activity.</p>
        </Panel>
      ) : null}
      <AddRepository isOpen={adding} onOpenChange={setAdding} onPick={(name) => go([...names, name])} names={names} />
    </Page>
  );
}

function Compared({ names, onRemove }: { names: string[]; onRemove: (name: string) => void }) {
  const queryClient = useQueryClient();
  const query = compareQuery(names);
  const { data: lookups } = useSuspenseQuery(query);
  const [failed, setFailed] = useState<string | null>(null);
  const asked = useRef(new Set<string>());
  useEffect(() => {
    for (const l of lookups) {
      if (!l.canBuild || asked.current.has(l.id)) continue;
      asked.current.add(l.id);
      startBuild({ data: { owner: l.owner, repo: l.name } })
        .then((next) => queryClient.setQueryData(query.queryKey, (old: Lookup[] | undefined) => old?.map((o) => (o.id === next.id ? next : o))))
        .catch((e: Error) => setFailed(e.message));
    }
  }, [lookups, queryClient, query.queryKey]);
  const heads = useQueries({ queries: lookups.map((l) => ({ ...reportHeadQuery(l.owner, l.name, l.report?.at ?? 0), enabled: !!l.report })) });
  const entries = lookups.map((l, i): CompareEntry => {
    const head = l.report ? heads[i]?.data : undefined;
    return { name: `${l.owner}/${l.name}`, lookup: l, source: head ? siteSource(l.owner, l.name, head.at, head.meta, head.ranges) : null };
  });
  return (
    <div className="flex flex-col gap-4">
      {failed && <Banner status="warning" title={failed} />}
      <CompareView entries={entries} onRemove={(name) => onRemove(names[entries.findIndex((e) => e.name === name)] ?? name)} />
    </div>
  );
}

function AddRepository({ isOpen, onOpenChange, onPick, names }: { isOpen: boolean; onOpenChange: (open: boolean) => void; onPick: (name: string) => void; names: string[] }) {
  const { user } = useRouteContext({ from: "__root__" });
  const lookup = useLookupSource(user?.login ?? null);
  const repos = useMemo((): SearchSource<Item> => {
    const taken = new Set(names.map((n) => n.toLowerCase()));
    const only = (list: Item[]) => list.filter((i) => i.auxiliaryData?.icon === "repo" && !taken.has(i.label.toLowerCase()));
    return { bootstrap: async () => only(await lookup.bootstrap()), search: async (q) => only(await lookup.search(q)) };
  }, [lookup, names]);
  const labels = useRef(new Map<string, string>());
  const remembering = useMemo(
    (): SearchSource<Item> => ({
      bootstrap: async () => {
        const list = await repos.bootstrap();
        for (const i of list) labels.current.set(i.id, i.label);
        return list;
      },
      search: async (q) => {
        const list = await repos.search(q);
        for (const i of list) labels.current.set(i.id, i.label);
        return list;
      },
    }),
    [repos],
  );
  return (
    <CommandPalette
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      label="Add a repository to compare"
      searchSource={remembering}
      renderItem={(item, selected) => <LookupRow item={item} selected={selected} />}
      emptySearchText="No repository by that name. Type owner/name."
      onValueChange={(id) => {
        const name = labels.current.get(id);
        onOpenChange(false);
        if (name) onPick(name);
      }}
      width={600}
      input={<CommandPaletteInput placeholder="Search a repository or type owner/name" />}
    />
  );
}
