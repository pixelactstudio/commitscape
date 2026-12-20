import { createFileRoute, Link } from "@tanstack/react-router";
import { HomeLayout } from "fumadocs-ui/layouts/home";
import { baseOptions } from "#/lib/layout";

export const Route = createFileRoute("/")({
  component: Home,
});

function Home() {
  return (
    <HomeLayout {...baseOptions()}>
      <main className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold">commitscape docs</h1>
        <p className="text-fd-muted-foreground">Repository analytics from git history.</p>
        <Link
          to="/docs/$"
          params={{ _splat: "" }}
          className="rounded-lg bg-fd-primary px-3 py-2 text-sm font-medium text-fd-primary-foreground"
        >
          Read the docs
        </Link>
      </main>
    </HomeLayout>
  );
}
