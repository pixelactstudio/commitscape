import { createFileRoute } from "@tanstack/react-router";
import { PRODUCT } from "@commitscape/data";
import { queryOf, toSearch } from "@commitscape/ui";
import { CopyPage, NoCopy } from "#/components/copies/CopyPage";
import { loadCopy } from "#/lib/copies";
import { shareCard } from "#/lib/share-card";

export const Route = createFileRoute("/gh/$owner/$repo_/copy/$id")({
  staticData: { frame: "workspace" },
  validateSearch: (search: Record<string, unknown>) => toSearch(search),
  loader: ({ params, context, location }) => loadCopy(context.queryClient, params.id, location),
  head: ({ loaderData, match, params }) => ({
    meta: [
      { title: `${loaderData?.title ?? "A shared link"} · ${PRODUCT}` },
      { name: "robots", content: "noindex" },
      ...(loaderData
        ? [
            {
              property: "og:image",
              content: `${match.context.origin ?? ""}/api/cards/gh/${params.owner}/${params.repo}/${shareCard(queryOf(match.search)).file}`,
            },
          ]
        : []),
    ],
  }),
  notFoundComponent: NoCopy,
  component: Shared,
});

function Shared() {
  return <CopyPage copy={Route.useLoaderData()} />;
}
