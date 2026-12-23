import { useEffect, useState } from "react";
import * as Sentry from "@sentry/tanstackstart-react";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { useRouterState, type ErrorComponentProps } from "@tanstack/react-router";
import { ArrowUpRight, SearchMd } from "@untitledui/icons";
import { Page } from "@commitscape/ui";
import { DeadEnd, failureOf } from "@commitscape/ui/arriving";
import { Button, Command } from "@commitscape/ui/ds";
import { InFrame, useFrameKind, useOpenSearch } from "#/components/Frame";
import { signIn } from "#/lib/auth-client";
import { isTokenLost, TOKEN_LOST } from "#/lib/token-lost";

/** What a page shows while its data is on its way: the shape of a page header and its first panels. */
export function PageSkeleton() {
  return (
    <InFrame>
      <Page className="flex flex-col gap-gutter pt-page-top pb-section">
        <div className="flex flex-col gap-3 pb-3">
          <Skeleton height={32} width={280} radius={2} />
          <Skeleton height={16} width="min(34rem, 80%)" radius={1} index={1} />
        </div>
        <Skeleton height={190} radius={4} index={1} />
        <Skeleton height={260} radius={4} index={2} />
      </Page>
    </InFrame>
  );
}

const ISSUES = "https://github.com/pixelactstudio/commitscape/issues/new";

const STALE_BUILD = /dynamically imported module|Importing a module script failed/i;

/** A page that failed: what went wrong, a way to try again, and what still works. */
export function PageError(props: ErrorComponentProps) {
  return (
    <InFrame>
      <Failure {...props} />
    </InFrame>
  );
}

function Failure({ error, reset }: ErrorComponentProps) {
  const bare = useFrameKind() === "bare";
  const [seen, setSeen] = useState<string | null>(null);
  useEffect(() => {
    if (
      error instanceof Error &&
      STALE_BUILD.test(error.message) &&
      !sessionStorage.getItem("reloaded")
    ) {
      sessionStorage.setItem("reloaded", "1");
      window.location.reload();
      return;
    }
    const event = Sentry.captureException(error);
    const at = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    setSeen(Sentry.getClient() ? `${at} and ${event.slice(0, 4)}` : null);
  }, [error]);
  if (isTokenLost(error))
    return (
      <DeadEnd
        logo={bare}
        title="GitHub no longer accepts your sign-in"
        words={TOKEN_LOST}
        actions={
          <Button
            variant="primary"
            size="lg"
            onClick={() => void signIn(`${window.location.pathname}${window.location.search}`)}
          >
            Sign in again
          </Button>
        }
      />
    );
  const failure = failureOf(error);
  return (
    <DeadEnd
      logo={bare}
      title={failure.title}
      words={failure.words}
      actions={
        <>
          <Button variant="primary" size="lg" onClick={reset}>
            Try again
          </Button>
          {failure.ours ? (
            <Button variant="tertiary" size="lg" href={ISSUES} trailing={ArrowUpRight}>
              Tell us
            </Button>
          ) : (
            <Button variant="tertiary" size="lg" href="/">
              Go home
            </Button>
          )}
        </>
      }
      note={
        failure.ours && seen
          ? `If you tell us, add ${seen}. It lets us find what broke.`
          : undefined
      }
      aside={
        <>
          <h2 className="type-heading-20 text-primary">What still works</h2>
          <p className="type-body-14 text-secondary">
            On your own machine, in any folder with git in it. It reads there and needs nothing from
            us until you share.
          </p>
          <Command text="npx commitscape" />
        </>
      }
    />
  );
}

/** An address with no page behind it. */
export function NotFound() {
  return (
    <InFrame>
      <Nothing />
    </InFrame>
  );
}

function Nothing() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const bare = useFrameKind() === "bare";
  const openSearch = useOpenSearch();
  return (
    <DeadEnd
      logo={bare}
      title="There is no page at this address"
      words="It may have moved, or the address may have a typo."
      actions={
        <>
          <Button variant="primary" size="lg" href="/">
            Go home
          </Button>
          <Button variant="tertiary" size="lg" icon={SearchMd} onClick={openSearch}>
            Search
          </Button>
        </>
      }
      note={<code className="type-code-12 break-all">{path}</code>}
    />
  );
}
