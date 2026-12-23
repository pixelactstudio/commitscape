import { PRODUCT } from "@commitscape/data";
import { Button } from "@commitscape/ui/ds";
import { app } from "../env";

/** The bottom-left choice between all usage data and basic counting, drawn hidden; the page's script shows it to a visitor who has not chosen, with the words for their region. */
export function Consent() {
  return (
    <section
      data-consent
      hidden
      aria-label="Usage data"
      className="fixed bottom-4 left-4 z-50 flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-3 rounded-xl border border-line-strong bg-surface-raised p-4 shadow-pop"
    >
      <p className="type-small-13 text-pretty text-secondary">
        <span data-consent-words="basic" hidden>
          We count visits to make {PRODUCT} better. Allow all to also share how you use it: clicks,
          recordings of your visits with what you type hidden, and how fast pages are for you. Only
          basic counts pages without cookies.
        </span>
        <span data-consent-words="full" hidden>
          {PRODUCT} looks at how it is used, with what you type hidden, to get better for you.
          Choose Only basic to be counted without cookies.
        </span>{" "}
        <a href={app("/privacy#analytics")} className="text-primary underline">
          What we keep
        </a>
      </p>
      <div className="flex flex-wrap gap-2">
        <Button data-consent-choice="all">Allow all</Button>
        <Button data-consent-choice="basic">Only basic</Button>
      </div>
    </section>
  );
}
