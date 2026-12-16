import { Lookup } from "./Lookup";

const PROMISES: [string, string][] = [
  [
    "Numbers you can check",
    "Each one says what it counts, read from git and GitHub, never folded into a score.",
  ],
  [
    "Private work stays private",
    "Shown as totals unless you choose otherwise; a shared Report is locked to its link.",
  ],
  ["Open source", "MIT or Apache-2.0: the command line, the Site and the Actions."],
];

/** The last call on the page: the lookup again, beside what the product promises. */
export function Closing() {
  return (
    <section
      aria-labelledby="closing-title"
      className="grid gap-10 border-t border-line px-(--frame-inset) pt-14 pb-16 sm:pt-24 sm:pb-24 lg:grid-cols-[620px_minmax(0,440px)] lg:justify-between"
    >
      <div className="flex flex-col gap-5 sm:gap-8">
        <div className="flex flex-col gap-3">
          <h2
            id="closing-title"
            className="m-0 text-[30px] leading-[35px] font-semibold tracking-[-0.03em] text-ink sm:text-[40px] sm:leading-[46px]"
          >
            Open any repository’s Report
          </h2>
          <p className="m-0 text-[17px] leading-[27px] text-ink-2 max-sm:hidden">
            Public repositories need nothing. Private ones open after you sign in, through a
            read-only GitHub App.
          </p>
        </div>
        <div className="max-w-150">
          <Lookup />
        </div>
      </div>
      <ul className="m-0 flex list-none flex-col p-0 max-sm:hidden">
        {PROMISES.map(([title, words]) => (
          <li
            key={title}
            className="flex flex-col gap-1 border-b border-rule py-4 first:pt-0 last:border-b-0"
          >
            <span className="t-body-m text-ink">{title}</span>
            <span className="t-body text-ink-2">{words}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
