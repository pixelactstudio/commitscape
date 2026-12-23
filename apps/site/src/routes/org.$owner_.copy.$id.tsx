import { createFileRoute } from "@tanstack/react-router";
import { PRODUCT } from "@commitscape/data";
import { CopyPage, NoCopy } from "#/components/copies/CopyPage";
import { loadCopy } from "#/lib/copies";

export const Route = createFileRoute("/org/$owner_/copy/$id")({
  staticData: { frame: "workspace" },
  loader: ({ params, context, location }) => loadCopy(context.queryClient, params.id, location),
  head: ({ loaderData }) => ({
    meta: [
      { title: `${loaderData?.title ?? "A shared link"} · ${PRODUCT}` },
      { name: "robots", content: "noindex" },
    ],
  }),
  notFoundComponent: NoCopy,
  component: Shared,
});

function Shared() {
  return <CopyPage copy={Route.useLoaderData()} />;
}
