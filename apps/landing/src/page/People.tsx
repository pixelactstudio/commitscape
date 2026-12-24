import { RING_YEARS } from "@commitscape/ui/atlas/drawings";
import { Rings } from "@commitscape/ui/drawings";

const WAYS = [
  ["A profile", "What somebody made, reviewed and left running, from public work only."],
  ["Proof of work", "One page for a reference or an invoice, where every number can be checked."],
  ["Versus", "Two people side by side. There is no total, because nobody wins."],
] as const;

/** Everybody who worked on it: a person's thirteen years as rings, on black in both themes. */
export function People() {
  return (
    <section
      aria-labelledby="people"
      data-astryx-theme="commitscape"
      className="overflow-hidden bg-surface-canvas text-primary [color-scheme:dark]"
    >
      <div className="relative mx-auto flex w-full max-w-360 flex-col-reverse lg:min-h-137 lg:block">
        <div className="relative flex max-w-141 flex-col gap-8 px-4 pt-6 pb-10 sm:px-8 lg:pt-16 lg:pb-16 xl:ml-22">
          <div className="flex flex-col gap-3">
            <h2 id="people" className="type-title-28 text-primary sm:type-display-40">
              And everybody who worked on it
            </h2>
            <p className="type-body-16 text-secondary sm:type-body-18">
              These are thirteen years of Maya Chen. A ring is a year, wide where it was busy.
            </p>
          </div>
          <dl className="flex flex-col">
            {WAYS.map(([name, words]) => (
              <div key={name} className="flex flex-col gap-0.5 border-t border-line-default py-3.5">
                <dt className="type-body-16-medium text-primary">{name}</dt>
                <dd className="type-body-14 text-secondary max-sm:type-small-13">{words}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="relative h-103 lg:static lg:h-auto">
          <div className="absolute -top-6 left-15 w-107.5 sm:left-1/2 sm:-translate-x-1/2 lg:top-[-26px] lg:right-15 lg:left-auto lg:w-155 lg:translate-x-0 [&_svg]:h-auto [&_svg]:w-full">
            <Rings
              years={RING_YEARS}
              size={620}
              label="Thirteen years of Maya Chen, a ring a year"
              still
            />
          </div>
        </div>
      </div>
    </section>
  );
}
