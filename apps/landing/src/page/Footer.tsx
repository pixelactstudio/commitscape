import { PRODUCT } from "@commitscape/data";
import { Logo } from "@commitscape/ui/components/Logo";
import { app, SOURCE } from "../env";

type Column = { title: string; links: [string, string][] };

const COLUMNS: Column[] = [
  {
    title: "Product",
    links: [
      ["#report", "The Report"],
      ["#you", "Your work"],
      [app("/u/gaearon/cards"), "Cards"],
      ["#cli", "Command line"],
    ],
  },
  {
    title: "Project",
    links: [
      [SOURCE, "GitHub"],
      [`${SOURCE}/blob/main/CHANGELOG.md`, "Changelog"],
      [`${SOURCE}/releases`, "Releases"],
    ],
  },
  { title: "Legal", links: [[app("/privacy"), "Privacy"]] },
];

/** The page's footer: what commitscape is, and where to go next. */
export function Footer() {
  return (
    <footer className="border-t border-line">
      <div className="flex flex-col gap-10 px-(--frame-inset) pt-7 pb-9 sm:flex-row sm:pt-12 sm:pb-14">
        <div className="flex flex-1 flex-col gap-2.5">
          <a
            href="/"
            className="flex w-fit items-center gap-2 text-[15px] font-semibold text-ink no-underline"
          >
            <Logo size={24} />
            {PRODUCT}
          </a>
          <span className="t-small text-ink-3">Repository analytics from git history.</span>
          <span className="t-small text-ink-3 sm:hidden">
            Open source · MIT or Apache-2.0 ·{" "}
            <a href={app("/privacy")} className="text-ink-3">
              Privacy
            </a>
          </span>
        </div>
        <nav aria-label="Footer" className="flex gap-10 max-sm:hidden">
          {COLUMNS.map((c) => (
            <div key={c.title} className="flex w-40 flex-col gap-2.5">
              <span className="t-small-m text-ink">{c.title}</span>
              {c.links.map(([to, label]) => (
                <a
                  key={label}
                  href={to}
                  className="w-fit t-small text-ink-2 no-underline hover:text-ink"
                >
                  {label}
                </a>
              ))}
            </div>
          ))}
        </nav>
      </div>
    </footer>
  );
}
