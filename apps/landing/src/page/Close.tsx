import { PRODUCT } from "@commitscape/data";
import { TOTAL } from "@commitscape/ui/atlas";
import { Logo } from "@commitscape/ui/components/Logo";
import { HillEdge } from "@commitscape/ui/drawings";
import { app, DOCS, LICENCE, SOURCE } from "../env";
import { Field } from "./Top";

const PROMISES = [
  [
    "The site changes nothing",
    "It only reads from GitHub. An Action writes, a comment or a Card, and only where you put it.",
  ],
  ["It gives nobody a grade", "Every number says what it counts. None of them adds a person up."],
  [
    "It keeps no private code",
    "A private repository is copied to be read, and the copy is deleted afterwards.",
  ],
  ["It costs nothing", "MIT or Apache-2.0. You can read the source, change it and run your own."],
] as const;

/** What it does not do: the site only reads; an Action writes, and only where somebody put it. */
export function Promises() {
  return (
    <section aria-labelledby="not" className="bg-surface-canvas">
      <div className="mx-auto flex w-full max-w-360 flex-col gap-8 px-4 pt-12 pb-10 sm:px-8 sm:pt-20 sm:pb-18 max-sm:gap-4.5 xl:px-30">
        <h2 id="not" className="type-title-28 text-primary sm:type-display-40">
          What it does not do
        </h2>
        <ul className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4 max-sm:gap-4.5">
          {PROMISES.map(([name, words]) => (
            <li
              key={name}
              className="flex flex-col gap-1 border-primary max-sm:flex-row max-sm:items-center max-sm:gap-3 sm:border-t-[1.5px] sm:pt-4"
            >
              <span aria-hidden className="h-[1.5px] w-3 shrink-0 bg-action-fill sm:hidden" />
              <span className="type-body-14-medium text-primary max-sm:type-body-16-medium">
                {name}
              </span>
              <span className="type-body-14 text-secondary max-sm:sr-only">{words}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** The last word is the field again, on every week of atlas's commits. */
export function Again() {
  return (
    <section
      aria-labelledby="yours"
      className="relative overflow-hidden border-line-default bg-surface-canvas sm:min-h-[330px] max-sm:border-t max-sm:bg-surface-sheet"
    >
      <div className="relative z-10 mx-auto flex w-full max-w-360 flex-col gap-4.5 px-4 pt-10 pb-8 sm:px-8 sm:pt-8 sm:pb-40 lg:flex-row lg:pb-0 lg:items-start lg:justify-between lg:gap-10 xl:px-30">
        <div className="flex flex-col gap-1.5">
          <h2 id="yours" className="type-title-28 text-primary sm:type-display-40">
            Which one shall we read?
          </h2>
          <p className="type-body-16 text-secondary sm:type-body-18">
            Yours, or one you are about to rely on.
          </p>
        </div>
        <div className="w-full lg:max-w-140">
          <Field />
        </div>
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 max-sm:hidden">
        <HillEdge weeks={TOTAL} height={150} crest />
      </div>
    </section>
  );
}

const LINKS = [
  ["Docs", DOCS],
  ["Source", SOURCE],
  ["Privacy", app("/privacy")],
  ["Licence", LICENCE],
] as const;

/** The foot of the page: what commitscape is, and where to go next. */
export function Footer() {
  return (
    <footer className="border-t border-line-default bg-surface-canvas max-sm:border-t-0 max-sm:bg-surface-sheet">
      <div className="mx-auto flex min-h-18 w-full max-w-360 items-center gap-6 px-4 sm:px-8 max-sm:pb-4 xl:px-30">
        <p className="flex flex-1 items-center gap-2 type-body-14 text-secondary max-sm:hidden">
          <Logo size={18} />
          {PRODUCT}, free and open source
        </p>
        <nav aria-label="Footer" className="flex gap-6">
          {LINKS.map(([name, to]) => (
            <a
              key={name}
              href={to}
              className="flex min-h-11 items-center type-body-14 text-primary no-underline hov:underline max-sm:type-body-16"
            >
              {name}
            </a>
          ))}
        </nav>
      </div>
    </footer>
  );
}
