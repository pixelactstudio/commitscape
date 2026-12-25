import { Link } from "@tanstack/react-router";
import { PRODUCT } from "@commitscape/data";
import { Button } from "@commitscape/ui/ds";
import { useAnalytics } from "#/integrations/posthog";

/** The bottom-left choice between all usage data and basic counting, until the visitor makes it. */
export function ConsentBanner() {
  const a = useAnalytics();
  if (!a?.on || a.choice !== null) return null;
  const asks = a.region.before === "basic";
  return (
    <section
      aria-label="Usage data"
      className="fixed start-4 bottom-4 z-50 flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-3 rounded-lg border border-line-default bg-surface-raised p-4 shadow-lg"
    >
      <p className="m-0 type-body-14 text-pretty text-secondary">
        {asks
          ? `We count visits to make ${PRODUCT} better. Allow all to also share how you use it: clicks, recordings of your visits with what you type hidden, and how fast pages are for you. Only basic counts pages without cookies.`
          : `${PRODUCT} looks at how it is used, with what you type hidden, to get better for you. Choose Only basic to be counted without cookies.`}{" "}
        <Link to="/privacy" hash="analytics" className="text-primary underline underline-offset-4">
          What we keep
        </Link>
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => a.choose("all")}>
          Allow all
        </Button>
        <Button onClick={() => a.choose("basic")}>Only basic</Button>
      </div>
    </section>
  );
}
