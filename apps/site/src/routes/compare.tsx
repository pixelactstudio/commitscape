import { useEffect, useRef, useState } from "react";
import { useQueries, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate, useRouteContext } from "@tanstack/react-router";
import { Columns3, Plus, Search, Share } from "lucide-react";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@ui-sdk/react/command";
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { MAX_COMPARED, MIN_COMPARED, PRODUCT, type Lookup } from "@commitscape/data";
import { avatarUrl, COMPARED, CompareView, dataQuery, type CompareEntry } from "@commitscape/ui";
import {
  Button,
  Col,
  Section as SheetSection,
  SecHead,
  SectionState,
  Skel,
  SkelRows,
} from "@commitscape/ui/sheet";
import { Section } from "#/components/Boundary";
import { YouSpace } from "#/components/YouSpace";
import { YouWindow } from "#/components/YouWindow";
import { useYouSpan, youSearch, type YouSpan } from "#/lib/you-span";
import { getPullCycle } from "#/functions/pulls";
import { startBuild } from "#/functions/repos";
import { comparedNames, reposOf, reposText } from "#/lib/compare";
import { useLookupSource, type Item } from "#/lib/lookup";
import { compareQuery, reportHeadQuery } from "#/lib/queries";
import { siteSource } from "#/lib/source";
import { useToast } from "#/lib/toast";

type Search = { repos?: string; w?: YouSpan };

export const Route = createFileRoute("/compare")({
  staticData: { frame: "you" },
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(typeof s.repos === "string" && s.repos !== "" ? { repos: s.repos } : {}),
    ...youSearch(s),
  }),
  loaderDeps: ({ search }) => ({ repos: search.repos }),
  loader: async ({ deps, context }) => {
    const names = reposOf(deps.repos);
    if (!comparedNames(names)) return;
    const lookups = await context.queryClient
      .ensureQueryData(compareQuery(names))
      .catch(() => null);
    await Promise.all(
      (lookups ?? []).map(async (l) => {
        if (!l.report) return;
        const head = await context.queryClient
          .ensureQueryData(reportHeadQuery(l.owner, l.name, l.report.at))
          .catch(() => null);
        if (!head) return;
        const source = siteSource(l.owner, l.name, head.at, head.meta, head.ranges);
        await Promise.all(
          COMPARED.map((path) => context.queryClient.ensureQueryData(dataQuery(source, path, {}))),
        );
      }),
    );
  },
  head: ({ match }) => {
    const names = reposOf(match.search.repos);
    const title =
      names.length > 0
        ? `${names.join(" · ")} compared · ${PRODUCT}`
        : `Compare repositories · ${PRODUCT}`;
    return {
      meta: [
        { title },
        {
          name: "description",
          content:
            "Repositories side by side: who keeps them, who holds the code, how they ship and how they answer.",
        },
      ],
    };
  },
  component: ComparePage,
});

function ComparePage() {
  const { repos } = Route.useSearch();
  const names = reposOf(repos);
  const span = useYouSpan();
  const navigate = useNavigate({ from: Route.fullPath });
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const go = (next: string[]) =>
    void navigate({ search: (s) => ({ ...s, repos: reposText(next) }), resetScroll: false });
  const share = () => {
    void navigator.clipboard?.writeText(window.location.href).then(
      () => toast("Link copied"),
      () => toast("Could not copy the link", "error"),
    );
  };
  const full = names.length >= MAX_COMPARED;
  const actions = (
    <>
      <Button icon={Plus} onClick={() => setAdding(true)} disabled={full}>
        Add repository
      </Button>
      <Button icon={Share} onClick={share} disabled={names.length < MIN_COMPARED}>
        Share
      </Button>
    </>
  );
  return (
    <YouSpace title="Compare repositories" window={<YouWindow />} actions={actions}>
      {names.length > MAX_COMPARED ? (
        <SheetSection last>
          <Col>
            <SecHead title="Side by side" />
            <SectionState
              kind="error"
              title={`Compare at most ${MAX_COMPARED} repositories`}
              text={`The address names ${names.length}.`}
              action={{
                label: `Keep the first ${MAX_COMPARED}`,
                onClick: () => go(names.slice(0, MAX_COMPARED)),
              }}
            />
          </Col>
        </SheetSection>
      ) : comparedNames(names) ? (
        <Section fallback={<CompareSkeleton n={names.length} />}>
          <Compared names={names} span={span} />
        </Section>
      ) : (
        <SheetSection last>
          <Col>
            <SecHead
              title="Side by side"
              sub="The same measures for each repository, counted the same way. None is combined into a score."
            />
            <SectionState
              icon={Columns3}
              title={
                names.length === 1
                  ? `Compare ${names[0]} with another`
                  : "Pick repositories to compare"
              }
              text="Two to four: who keeps each going, who holds its code, how it ships and how it answers, with 24 months of activity."
              action={{ label: "Add repository", onClick: () => setAdding(true) }}
            />
          </Col>
        </SheetSection>
      )}
      <AddRepository
        open={adding}
        onOpenChange={setAdding}
        onPick={(name) => go([...names, name])}
        names={names}
      />
    </YouSpace>
  );
}

function CompareSkeleton({ n }: { n: number }) {
  return (
    <div aria-busy className="flex w-full flex-col">
      <div className="flex flex-col gap-5 px-4 py-8 sm:px-sheet-pad">
        <Skel w={140} h={16} />
        <div
          className="grid gap-6"
          style={{ gridTemplateColumns: `minmax(150px,200px) repeat(${n}, minmax(0,1fr))` }}
        >
          <Skel h={40} />
          {Array.from({ length: n }, (_, i) => (
            <div key={i} className="flex flex-col gap-3">
              <Skel h={4} />
              <Skel w="60%" h={20} />
              <Skel h={92} />
              <Skel w={120} h={24} />
            </div>
          ))}
        </div>
      </div>
      <div className="h-px bg-rule" />
      <div className="px-4 py-8 sm:px-sheet-pad">
        <SkelRows n={10} avatar={false} />
      </div>
    </div>
  );
}

function Compared({ names, span }: { names: string[]; span: YouSpan }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const query = compareQuery(names);
  const { data: lookups } = useSuspenseQuery(query);
  const asked = useRef(new Set<string>());
  useEffect(() => {
    for (const l of lookups) {
      if (!l.canBuild || asked.current.has(l.id)) continue;
      asked.current.add(l.id);
      startBuild({ data: { owner: l.owner, repo: l.name } })
        .then((next) =>
          queryClient.setQueryData(query.queryKey, (old: Lookup[] | undefined) =>
            old?.map((o) => (o.id === next.id ? next : o)),
          ),
        )
        .catch((e: Error) => toast(e.message || "Could not ask for a Build.", "error"));
    }
  }, [lookups, queryClient, query.queryKey, toast]);
  const heads = useQueries({
    queries: lookups.map((l) => ({
      ...reportHeadQuery(l.owner, l.name, l.report?.at ?? 0),
      enabled: !!l.report,
    })),
  });
  const entries = lookups.map((l, i): CompareEntry => {
    const head = l.report ? heads[i]?.data : undefined;
    return {
      name: `${l.owner}/${l.name}`,
      lookup: l,
      source: head ? siteSource(l.owner, l.name, head.at, head.meta, head.ranges) : null,
      cycle: l.report
        ? () => getPullCycle({ data: { owner: l.owner, repo: l.name, window: "1y" } })
        : undefined,
    };
  });
  return <CompareView entries={entries} span={span} />;
}

function AddRepository({
  open,
  onOpenChange,
  onPick,
  names,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (name: string) => void;
  names: string[];
}) {
  const { user } = useRouteContext({ from: "__root__" });
  const lookup = useLookupSource(user?.login ?? null);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!open) return;
    const taken = new Set(names.map((n) => n.toLowerCase()));
    const only = (list: Item[]) =>
      list.filter((i) => i.auxiliaryData?.icon === "repo" && !taken.has(i.label.toLowerCase()));
    let live = true;
    setLoading(true);
    void Promise.resolve(query.trim() ? lookup.search(query) : lookup.bootstrap()).then((list) => {
      if (!live) return;
      setItems(only(list as Item[]));
      setLoading(false);
    });
    return () => {
      live = false;
    };
  }, [open, query, lookup, names]);
  const close = (o: boolean) => {
    onOpenChange(o);
    if (!o) setQuery("");
  };
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogBackdrop className="fixed inset-0 z-(--z-overlay) bg-(--color-bg-scrim)" />
      <DialogContent className="fixed top-[12vh] left-1/2 z-(--z-overlay) w-[min(640px,calc(100vw-32px))] -translate-x-1/2 overflow-hidden rounded-xl border border-rule bg-canvas shadow-overlay outline-none">
        <DialogTitle className="sr-only">Add a repository to compare</DialogTitle>
        <Command
          filter={false}
          query={query}
          onQueryChange={(q) => setQuery(q)}
          onAction={(value) => {
            close(false);
            onPick(value);
          }}
        >
          <div className="flex h-12 items-center gap-2.5 border-b border-rule px-4">
            <Search size={16} aria-hidden className="shrink-0 text-ink-3" />
            <CommandInput
              aria-label="Search a repository"
              placeholder="Search a repository or type owner/name"
              className="h-full min-w-0 flex-1 bg-transparent t-body text-ink outline-none placeholder:text-ink-3"
            />
          </div>
          <CommandEmpty className="px-4 py-6 text-center t-small text-ink-3">
            {loading ? "Searching GitHub…" : "No repository by that name. Type owner/name."}
          </CommandEmpty>
          <CommandList className="max-h-[50vh] overflow-y-auto p-1.5">
            {items.map((i) => (
              <CommandItem
                key={i.id}
                value={i.label}
                label={i.label}
                className="flex h-10 cursor-pointer items-center gap-3 rounded-lg px-2.5 data-highlighted:bg-hover"
              >
                <img
                  src={avatarUrl(i.auxiliaryData?.face ?? i.label.split("/")[0] ?? "", 20)}
                  alt=""
                  width={20}
                  height={20}
                  className="size-5 shrink-0 rounded-[5px] bg-sunken"
                />
                <span className="min-w-0 flex-1 truncate t-body-m text-ink">{i.label}</span>
                {i.auxiliaryData?.hint && (
                  <span className="shrink-0 t-small text-ink-3">{i.auxiliaryData.hint}</span>
                )}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
