import { useEffect, useState } from "react";
import { useParams, useRouterState, type ErrorComponentProps } from "@tanstack/react-router";
import { ArrowUpRight, SearchMd } from "@untitledui/icons";
import { DeadEnd, failureOf } from "@commitscape/ui/arriving";
import { Button, Command, PageLoading } from "@commitscape/ui/ds";
import { InFrame, useFrameKind, useOpenSearch } from "#/components/Frame";
import { signIn } from "#/lib/auth-client";
import { report } from "#/lib/monitoring";
import { isTokenLost, TOKEN_LOST } from "#/lib/token-lost";

function readingOf(params: Record<string, string | undefined>): string {
  if (params.a && params.b) return `Reading ${params.a} and ${params.b} from GitHub`;
  if (params.login) return `Reading ${params.login} from GitHub`;
  if (params.owner) return `Reading ${params.owner} from GitHub`;
  return "Still reading";
}

/** What a page shows when its data takes longer than 400 ms: the frame's final shape, with a spinner, and after two seconds what is being read. */
export function PageSkeleton() {
  const params = useParams({ strict: false }) as Record<string, string | undefined>;
  return (
    <InFrame>
      <PageLoading now words={readingOf(params)} />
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
    const at = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    let gone = false;
    void report(error).then((event) => {
      if (!gone) setSeen(event && `${at} and ${event.slice(0, 4)}`);
    });
    return () => {
      gone = true;
    };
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
