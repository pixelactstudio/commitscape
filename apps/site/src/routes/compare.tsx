import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Plus, Share07 } from "@untitledui/icons";
import { MAX_COMPARED, PRODUCT, parseGitHub } from "@commitscape/data";
import { CompareLoading, CompareStart, CompareView, date, sidesOf } from "@commitscape/ui";
import { Button, Notice, PageFailed } from "@commitscape/ui/ds";
import { Section } from "#/components/Boundary";
import { RepositoryPicker } from "#/components/RepositoryPicker";
import { ShareCopy } from "#/components/ShareCopy";
import { YouSpace } from "#/components/YouSpace";
import { startBuild } from "#/functions/repos";
import { comparedNames, reposOf, reposText } from "#/lib/compare";
import { comparisonQuery } from "#/lib/queries";
import { useToast } from "#/lib/toast";
import { youSearch, type YouSpan } from "#/lib/you-span";

type Search = { repos?: string; beside?: number; w?: YouSpan };

const YEAR = 365 * 86_400;
const HOW_MANY = ["", "", "two", "three", "four"];

export const Route = createFileRoute("/compare")({
  staticData: { frame: "you" },
  validateSearch: (s: Record<string, unknown>): Search => {
    const beside = Number(s.beside);
    return {
      ...(typeof s.repos === "string" && s.repos !== "" ? { repos: s.repos } : {}),
      ...(Number.isInteger(beside) && beside > 1 && beside < MAX_COMPARED ? { beside } : {}),
      ...youSearch(s),
    };
  },
  loaderDeps: ({ search }) => ({ repos: search.repos }),
  loader: async ({ deps, context }) => {
    const names = reposOf(deps.repos);
    if (comparedNames(names))
      await context.queryClient.ensureQueryData(comparisonQuery(names)).catch(() => null);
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

const namedTwice = (text: string | undefined): string | null => {
  const seen = new Set<string>();
  for (const part of (text ?? "").split(",")) {
    const repo = parseGitHub(part);
    if (!repo) continue;
    const id = `${repo.owner}/${repo.name}`.toLowerCase();
    if (seen.has(id)) return repo.name;
    seen.add(id);
  }
  return null;
};

function ComparePage() {
  const { repos, beside } = Route.useSearch();
  const names = reposOf(repos);
  const navigate = useNavigate({ from: Route.fullPath });
  const [adding, setAdding] = useState(false);
  const compared = comparedNames(names);
  const { data } = useQuery({ ...comparisonQuery(names), enabled: !!compared });
  const twice = namedTwice(repos);
  const full = names.length >= MAX_COMPARED;
  const go = (next: string[]) =>
    void navigate({
      search: (s) => ({ ...s, repos: reposText(next), beside: undefined }),
      resetScroll: false,
    });
  const shareButton = (wide?: boolean) =>
    compared && (
      <ShareCopy
        ask={{ kind: "compare", repos: names }}
        trigger={(share, making) => (
          <Button
            icon={Share07}
            size={wide ? "lg" : "sm"}
            full={wide}
            loading={making}
            onClick={share}
          >
            Share
          </Button>
        )}
      />
    );
  const add = (
    <Button icon={Plus} onClick={() => setAdding(true)}>
      Add one
    </Button>
  );
  const [first] = names;
  return (
    <YouSpace
      title={compared ? `Comparing ${HOW_MANY[names.length]} repositories` : "Compare repositories"}
      crumb={first ? { page: "Overview", href: `/gh/${first}` } : undefined}
      actions={
        <>
          {full ? (
            <span className="type-small-13 text-tertiary max-sm:hidden">Four is the most</span>
          ) : (
            <span className="max-sm:hidden">{add}</span>
          )}
          {data && (
            <span className="type-small-13 whitespace-nowrap text-tertiary max-sm:hidden">
              12 months, since {date(data.at - YEAR)}
            </span>
          )}
          {compared && <span className="max-sm:hidden">{shareButton()}</span>}
        </>
      }
    >
      {twice && (
        <Notice kind="partial">
          {twice} is named twice. A repository cannot stand beside itself.
        </Notice>
      )}
      {names.length > MAX_COMPARED ? (
        <Notice
          kind="partial"
          action={{
            label: "Keep the first four",
            onClick: () => go(names.slice(0, MAX_COMPARED)),
          }}
        >
          Four is the most, and the address names {names.length}.
        </Notice>
      ) : compared ? (
        <Section
          fallback={<CompareLoading names={names} />}
          error={(error, retry) => (
            <PageFailed
              words={error.message || "The comparison could not be read."}
              onRetry={retry}
            />
          )}
        >
          <Compared
            names={names}
            beside={beside}
            onRemove={(index) => go(names.filter((_, i) => i !== index))}
            onBeside={(next) =>
              void navigate({
                search: (s) => ({ ...s, beside: next > 1 ? next : undefined }),
                replace: true,
                resetScroll: false,
              })
            }
            add={full ? null : () => setAdding(true)}
            share={shareButton(true)}
          />
        </Section>
      ) : (
        <CompareStart names={names} onAdd={() => setAdding(true)} />
      )}
      <RepositoryPicker
        open={adding}
        onOpenChange={setAdding}
        onPick={(name) => go([...names, name])}
        taken={names}
      />
    </YouSpace>
  );
}

function Compared({
  names,
  beside,
  onRemove,
  onBeside,
  add,
  share,
}: {
  names: string[];
  beside?: number;
  onRemove: (index: number) => void;
  onBeside: (index: number) => void;
  add: (() => void) | null;
  share: ReactNode;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const query = comparisonQuery(names);
  const { data } = useSuspenseQuery(query);
  const asked = useRef(new Set<string>());
  useEffect(() => {
    for (const { lookup } of data.sides) {
      if (!lookup.canBuild || asked.current.has(lookup.id)) continue;
      asked.current.add(lookup.id);
      startBuild({ data: { owner: lookup.owner, repo: lookup.name } })
        .then(() => queryClient.invalidateQueries({ queryKey: query.queryKey }))
        .catch((e: Error) => toast(e.message || "Could not ask for a Build.", "error"));
    }
  }, [data, queryClient, query.queryKey, toast]);
  const sides = useMemo(() => sidesOf(data), [data]);
  return (
    <CompareView
      sides={sides}
      at={data.at}
      oldBefore={data.sides[0]!.oldBefore}
      beside={beside}
      onRemove={onRemove}
      onBeside={onBeside}
      footer={
        <div className="flex flex-col gap-2">
          {add && (
            <Button size="lg" full icon={Plus} onClick={add}>
              Add another
            </Button>
          )}
          {share}
        </div>
      }
    />
  );
}
