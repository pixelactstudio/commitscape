import { Link, useRouteContext } from "@tanstack/react-router";
import { PRODUCT } from "@commitscape/data";
import { Logo } from "@commitscape/ui";
import { useNow } from "@commitscape/ui/ds";

const SOURCE = "https://github.com/pixelactstudio/commitscape";

type Column = { title: string; links: [string, string][] };

/** The footer of a plain page: what commitscape is, who makes it, and where to go next. */
export function Footer() {
  const { user } = useRouteContext({ from: "__root__" });
  const year = new Date(useNow() * 1000).getUTCFullYear();
  const me = user?.login ? `/u/${user.login}` : null;
  const columns: Column[] = [
    ...(user
      ? [
          {
            title: "Explore",
            links: [
              ["/dashboard", "Dashboard"],
              ["/vs", "Versus"],
            ] as [string, string][],
          },
        ]
      : []),
    {
      title: "You",
      links: user
        ? [
            [me ?? "/me", me ? "Your Profile" : "Settings"],
            [me ? `${me}/cards` : "/me", "Your Cards"],
            [me ? `${me}/work` : "/me", "Proof of Work"],
            ["/privacy", "What we keep"],
          ]
        : [
            ["/sign-in", "Sign in"],
            ["/privacy", "What we keep"],
          ],
    },
    {
      title: "Open source",
      links: [
        [SOURCE, "Source"],
        [`${SOURCE}#install`, "The command line"],
        [`${SOURCE}/blob/main/CHANGELOG.md`, "Changelog"],
        [`${SOURCE}/blob/main/LICENSE-MIT`, "MIT or Apache-2.0"],
      ],
    },
    {
      title: "Damn Labs",
      links: [
        ["https://damnlabs.com", "Damn Labs"],
        ["https://hexlode.damnlabs.com", "Hexlode"],
        ["https://envsift.damnlabs.com", "EnvSift"],
        ["https://pixelactstudio.com", "Pixelact Studio"],
      ],
    },
  ];
  return (
    <footer className="overflow-hidden border-t border-line-default">
      <div className="grid gap-12 px-(--frame-inset) pt-12 pb-10 lg:grid-cols-[1.1fr_2fr]">
        <div className="flex max-w-sm flex-col gap-4">
          <Link
            to={user ? "/dashboard" : "/"}
            className="flex w-fit items-center gap-2 type-heading-16 text-primary no-underline"
          >
            <Logo size={24} />
            {PRODUCT}
          </Link>
          <p className="m-0 type-body-14 text-secondary">
            What you have built on GitHub, where you stand among the people you build with, and
            Cards to share it. Every number says what it counts. Open source under MIT or
            Apache-2.0.
          </p>
          <p className="m-0 type-body-14 text-secondary">
            Built by{" "}
            <a
              href="https://damnlabs.com"
              className="underline decoration-line-strong underline-offset-[3px] type-body-14-medium text-primary hover:decoration-current"
            >
              Damn Labs
            </a>
            , a{" "}
            <a
              href="https://pixelactstudio.com"
              className="underline decoration-line-strong underline-offset-[3px] type-body-14-medium text-primary hover:decoration-current"
            >
              Pixelact Studio
            </a>{" "}
            product.
          </p>
        </div>
        <nav
          aria-label="Footer"
          className="grid grid-cols-2 gap-x-8 gap-y-10 type-small-13 sm:grid-cols-4"
        >
          {columns.map((c) => (
            <div key={c.title} className="flex flex-col gap-2.5">
              <span className="type-body-14-medium text-primary">{c.title}</span>
              {c.links.map(([to, label]) =>
                to.startsWith("http") ? (
                  <a
                    key={label}
                    href={to}
                    className="w-fit py-0.5 text-secondary no-underline transition-colors duration-(--duration-instant) hover:text-primary"
                  >
                    {label}
                  </a>
                ) : (
                  <Link
                    key={label}
                    to={to as "/"}
                    className="w-fit py-0.5 text-secondary no-underline transition-colors duration-(--duration-instant) hover:text-primary"
                  >
                    {label}
                  </Link>
                ),
              )}
            </div>
          ))}
        </nav>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-(--frame-inset) pb-6 type-label-12 text-secondary">
        <span>© {year} Dev Talan</span>
        <span>Numbers from GitHub and git history, never guessed.</span>
      </div>
      <div aria-hidden className="wordmark -mb-[0.12em] text-center whitespace-nowrap">
        {PRODUCT}
      </div>
    </footer>
  );
}
