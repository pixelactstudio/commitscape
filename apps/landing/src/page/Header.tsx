import { Button } from "@astryxdesign/core/Button";
import { Menu } from "lucide-react";
import { PRODUCT } from "@commitscape/data";
import { Logo } from "@commitscape/ui/components/Logo";
import { GitHubMark } from "@commitscape/ui/sheet";
import { SIGN_IN, SOURCE } from "../env";

const NAV: [string, string][] = [
  ["#report", "The Report"],
  ["#you", "Your work"],
  ["#cli", "Command line"],
  [SOURCE, "Open source"],
];

/** The bar at the top: the name, where the page goes, the source and signing in; on a phone the links fold into a menu. */
export function Header() {
  return (
    <header className="sticky top-0 z-(--z-header) border-b border-line bg-surface">
      <div className="flex h-16 items-center gap-3 px-(--frame-inset) sm:gap-8">
        <a
          href="/"
          className="flex items-center gap-2.5 text-lg font-semibold tracking-tight text-primary no-underline"
          aria-label={`${PRODUCT}, home`}
        >
          <Logo size={28} />
          {PRODUCT}
        </a>
        <nav aria-label="Page" className="flex items-center gap-8 max-lg:hidden">
          {NAV.map(([to, label]) => (
            <a key={label} href={to} className="t-body text-ink-2 no-underline hover:text-ink">
              {label}
            </a>
          ))}
        </nav>
        <span className="flex-1" />
        <a
          href={SOURCE}
          className="flex items-center gap-1.5 t-body text-ink-2 no-underline hover:text-ink max-sm:hidden"
        >
          <GitHubMark size={18} aria-hidden />
          GitHub
        </a>
        <span className="shrink-0">
          <Button
            label="Sign in"
            variant="secondary"
            size="md"
            href={SIGN_IN}
            icon={<GitHubMark size={16} aria-hidden />}
          />
        </span>
        <details className="menu relative lg:hidden">
          <summary
            aria-label="Menu"
            className="grid size-11 cursor-pointer list-none place-items-center rounded-lg border border-rule-strong text-ink"
          >
            <Menu size={20} aria-hidden />
          </summary>
          <nav
            aria-label="Menu"
            className="absolute end-0 top-13 flex w-56 flex-col rounded-xl border border-rule bg-surface p-1.5 shadow-lg"
          >
            {NAV.map(([to, label]) => (
              <a
                key={label}
                href={to}
                className="flex h-11 items-center rounded-lg px-3 t-body text-ink no-underline hover:bg-hover"
              >
                {label}
              </a>
            ))}
          </nav>
        </details>
      </div>
    </header>
  );
}
