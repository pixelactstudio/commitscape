import { ArrowUpRight } from "@untitledui/icons";
import { Logo } from "../components/Logo";
import { Button } from "../ds/Button";
import { cx, ringInside } from "../ds/cx";
import { Pressable } from "../ds/Pressable";
import { Coast } from "./Coast";
import { HandsOver } from "./HandsOver";
import type { Place, SignInProblem, SignInWords } from "./signInWords";

export type SignInLinks = {
  docs?: string | undefined;
  source: string;
  privacy: string;
  back?: string | undefined;
  connect: string;
};

function TopLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Pressable
      href={href}
      className={cx(
        "flex h-8 items-center gap-1 rounded-md px-3 type-body-14-medium text-secondary no-underline hov:bg-surface-hover",
        ringInside,
      )}
    >
      {children}
    </Pressable>
  );
}

/** The page somebody without an account meets: what signing in gives, and for a repository the islands its land will stand on. */
export function SignInScreen({
  place,
  words,
  problem,
  starting = false,
  onSignIn,
  links,
}: {
  place: Place;
  words: SignInWords;
  problem: SignInProblem | null;
  starting?: boolean;
  onSignIn: () => void;
  links: SignInLinks;
}) {
  const primary = (
    <Button
      variant="primary"
      size="lg"
      full
      loading={starting}
      href={problem === "not_configured" ? links.connect : undefined}
      onClick={problem === "not_configured" ? undefined : onSignIn}
      className={cx("lg:h-12", problem && "lg:w-auto")}
    >
      <span className="type-body-16-medium">{starting ? "Opening GitHub…" : words.action}</span>
    </Button>
  );
  return (
    <div className="relative flex min-h-dvh flex-col bg-surface-canvas max-lg:bg-surface-sheet lg:flex-row">
      <header className="flex h-15 shrink-0 items-center gap-2.5 px-4 lg:pointer-events-none lg:absolute lg:inset-x-0 lg:top-0 lg:z-10 lg:h-18 lg:px-16">
        <span className="flex items-center gap-2.5 type-heading-16 text-primary">
          <Logo size={24} />
          commitscape
        </span>
        <span className="flex-1" />
        <nav
          aria-label="More about commitscape"
          className="pointer-events-auto flex items-center gap-1 max-lg:hidden"
        >
          {links.docs && <TopLink href={links.docs}>Docs</TopLink>}
          <TopLink href={links.source}>
            Source
            <ArrowUpRight size={20} aria-hidden />
          </TopLink>
          <TopLink href={links.privacy}>What we keep</TopLink>
        </nav>
      </header>
      <Coast phone className="h-62 w-full shrink-0 lg:hidden" />
      <div className="flex flex-col lg:w-143 lg:shrink-0 lg:pt-37.5 lg:pb-16 lg:pl-16">
        <div className="flex w-full flex-col gap-4 px-4 pt-3 pb-6 lg:w-110 lg:gap-8 lg:p-0">
          <div
            className="flex flex-col gap-3 max-lg:gap-4"
            role={problem ? "alert" : undefined}
          >
            <h1
              id="sign-in-title"
              tabIndex={-1}
              className="type-title-28 break-words text-primary outline-offset-4 lg:type-title-36"
            >
              {words.title.map((line, i) => (
                <span key={line} className="block">
                  {line}
                  {i < words.title.length - 1 && <span className="sr-only"> </span>}
                </span>
              ))}
            </h1>
            <p className="type-body-16 text-secondary lg:type-body-18">{words.text}</p>
          </div>
          <div className={cx("flex flex-col gap-4 lg:gap-3", problem && "lg:flex-row")}>
            {primary}
            {links.back && (
              <Button
                variant="tertiary"
                size="lg"
                full
                href={links.back}
                className={cx("lg:w-auto", !problem && "lg:hidden")}
              >
                <span className="type-body-16-medium">Back to the first page</span>
              </Button>
            )}
          </div>
          {words.note && <p className="type-body-14 text-secondary">{words.note}</p>}
        </div>
        <section
          aria-labelledby="hands-over"
          className="flex w-full flex-col gap-4 border-t border-line-default px-4 py-6 lg:mt-8 lg:w-110 lg:px-0 lg:pt-6 lg:pb-0"
        >
          <h2 id="hands-over" className="type-heading-20 text-primary lg:sr-only">
            What GitHub hands over
          </h2>
          <HandsOver />
        </section>
        <Pressable
          href={links.privacy}
          className={cx(
            "mx-4 mb-6 self-start rounded-sm type-body-14 text-primary no-underline lg:hidden",
            ringInside,
          )}
        >
          What we keep
        </Pressable>
      </div>
      <aside
        aria-label={place.kind === "repository" ? `${place.owner}/${place.name}` : undefined}
        aria-hidden={place.kind === "repository" ? undefined : true}
        className="relative flex-1 border-l border-line-default bg-surface-sheet max-lg:hidden"
      >
        <Coast className="absolute top-9 left-8.5 h-[calc(100%-4.5rem)] w-[calc(100%-4.25rem)]" />
        {place.kind === "repository" && (
          <div className="absolute top-24 left-12 flex max-w-[calc(100%-6rem)] flex-col gap-0.5">
            <p className="type-title-28 break-words text-primary">
              {place.owner}/{place.name}
            </p>
            <p className="type-body-14 text-secondary">Its land is drawn here once it is read.</p>
          </div>
        )}
      </aside>
    </div>
  );
}
