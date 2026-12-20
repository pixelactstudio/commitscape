import { useState } from "react";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { CircleAlert, Info, KeyRound } from "lucide-react";
import { PRODUCT } from "@commitscape/data";
import { Logo } from "@commitscape/ui";
import { GitHubMark } from "@commitscape/ui/sheet";
import { HOME, returnTo } from "#/lib/access";
import { signIn } from "#/lib/auth-client";
import { track } from "#/lib/analytics";

type Search = { next?: string; error?: string };

const text = (value: unknown, max: number) =>
  typeof value === "string" && value.length <= max ? value : undefined;

export const Route = createFileRoute("/sign-in")({
  staticData: { frame: "bare" },
  validateSearch: (s: Record<string, unknown>): Search => {
    const next = text(s.next, 2000);
    const error = text(s.error, 80);
    return { ...(next ? { next } : {}), ...(error ? { error } : {}) };
  },
  beforeLoad: ({ context, search }) => {
    if (context.user) throw redirect({ href: returnTo(search.next) });
  },
  head: () => ({
    meta: [{ title: `Sign in · ${PRODUCT}` }, { name: "robots", content: "noindex" }],
  }),
  component: SignIn,
});

type Problem = { title: string; words: string; tone: "quiet" | "warn" | "error" };

function problemOf(code: string): Problem {
  if (code === "expired")
    return {
      title: "GitHub no longer accepts your old sign-in",
      words: "Old sessions and access revoked on GitHub both end it.",
      tone: "warn",
    };
  if (code === "access_denied")
    return {
      title: "You cancelled signing in on GitHub",
      words: "Nothing changed. Sign in again when you are ready.",
      tone: "quiet",
    };
  if (code === "PROVIDER_NOT_FOUND")
    return {
      title: "This Site cannot sign anyone in yet",
      words: "Signing in with GitHub is not set up here. Ask whoever runs it to add a GitHub App.",
      tone: "error",
    };
  if (code === "unreachable")
    return {
      title: "Signing in could not start",
      words: "The Site did not answer. Check your connection and try again.",
      tone: "error",
    };
  return {
    title: "GitHub did not sign you in",
    words:
      "Try again. If it keeps failing, check that commitscape is allowed in your GitHub settings, under Applications.",
    tone: "error",
  };
}

const NOTICE: Record<Problem["tone"], { box: string; icon: string; Glyph: typeof Info }> = {
  quiet: { box: "border-rule bg-sunken text-ink", icon: "text-ink-2", Glyph: Info },
  warn: {
    box: "border-presence-quiet/30 bg-presence-quiet-bg text-presence-quiet-ink",
    icon: "",
    Glyph: KeyRound,
  },
  error: {
    box: "border-presence-gone/30 bg-presence-gone-bg text-presence-gone-ink",
    icon: "text-presence-gone",
    Glyph: CircleAlert,
  },
};

function where(next: string): string {
  if (next === HOME) return "Home";
  const path = next.split(/[?#]/)[0] ?? next;
  const repo = path.match(/^\/gh\/([^/]+)\/([^/]+)/);
  if (repo) return `${repo[1]}/${repo[2]}`;
  const person = path.match(/^\/u\/([^/]+)/);
  if (person) return `@${person[1]}`;
  return "that page";
}

function SignIn() {
  const search = Route.useSearch();
  const { public: settings } = Route.useRouteContext();
  const [starting, setStarting] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const next = returnTo(search.next);
  const problem = failed ?? search.error ?? null;
  const landing = settings?.PUBLIC_LANDING_URL;
  const asked = next !== HOME;
  const start = async () => {
    setStarting(true);
    setFailed(null);
    track("sign in started", { next });
    const code = await signIn(next);
    if (code) {
      track("sign in failed", { code });
      setFailed(code);
      setStarting(false);
    }
  };
  const words = problem ? problemOf(problem) : null;
  const expired = problem === "expired";
  const notice = words ? NOTICE[words.tone] : null;
  return (
    <div className="flex min-h-dvh bg-canvas">
      <div className="flex min-h-dvh w-full flex-col px-4 py-6 sm:px-20 sm:py-9 lg:w-[640px] lg:shrink-0">
        <Link to="/sign-in" className="flex items-center gap-2.5 self-start no-underline">
          <Logo size={28} />
          <span className="t-h1 text-[17px] text-ink">{PRODUCT}</span>
        </Link>
        <section
          aria-labelledby="sign-in-title"
          className="flex w-full max-w-[420px] flex-1 flex-col justify-center gap-7 py-12"
        >
          <div className="flex flex-col gap-3">
            <h1
              id="sign-in-title"
              tabIndex={-1}
              className="m-0 text-[32px] leading-10 font-semibold tracking-[-0.75px] text-ink outline-offset-4 sm:text-[44px] sm:leading-[52px] sm:tracking-[-1px]"
            >
              {expired ? "Sign in again" : `Sign in to ${PRODUCT}`}
            </h1>
            <p className="m-0 text-[16px] leading-6 text-ink-2 text-pretty">
              {expired
                ? "Your session ended. Nothing was lost."
                : asked
                  ? `${where(next)} needs you signed in with GitHub.`
                  : "See what you built on GitHub, where you stand among the people you build with, and Cards to share it."}
            </p>
          </div>
          {words && notice && (
            <div
              role="alert"
              className={`flex w-full items-start gap-2.5 rounded-[10px] border px-3.5 py-3 ${notice.box}`}
            >
              <notice.Glyph size={16} aria-hidden className={`mt-0.5 shrink-0 ${notice.icon}`} />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="t-body-m">{words.title}</span>
                <span className="t-small text-pretty opacity-90">{words.words}</span>
              </span>
            </div>
          )}
          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={() => void start()}
              disabled={starting}
              className="plain-button press focus-ring inline-flex h-12 w-full items-center justify-center gap-2.5 rounded-xl bg-inverse text-[14px] leading-5 font-medium text-(--color-text-inverse) shadow-raise transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-80"
            >
              {starting ? (
                <span
                  aria-hidden
                  className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent opacity-80"
                />
              ) : (
                <GitHubMark size={18} />
              )}
              {starting
                ? "Opening GitHub…"
                : expired
                  ? "Sign in again with GitHub"
                  : words
                    ? "Try again with GitHub"
                    : "Sign in with GitHub"}
            </button>
            <span className="t-small text-ink-3">
              {asked || expired
                ? `You come straight back to ${where(next)}.`
                : "It only reads GitHub, with your own GitHub allowance."}
            </span>
          </div>
        </section>
        <nav aria-label={`More about ${PRODUCT}`} className="flex items-center gap-6">
          <Link to="/privacy" className="t-small text-ink-3 no-underline hover:text-ink">
            What we keep
          </Link>
          {landing && (
            <a href={landing} className="t-small text-ink-3 no-underline hover:text-ink">
              About {PRODUCT}
            </a>
          )}
        </nav>
      </div>
      <Showcase />
    </div>
  );
}

const SAMPLE = "gaearon";

/** Real Cards, as anyone can make them, beside the sign-in. */
function Showcase() {
  return (
    <aside
      aria-label={`Cards made for @${SAMPLE}`}
      className="hidden min-h-dvh flex-1 items-center justify-center border-l border-rule bg-brand-50 p-10 lg:flex"
    >
      <div className="flex w-full max-w-[520px] flex-col gap-5">
        {[
          { file: "calendar", alt: `@${SAMPLE}’s last year, a square a day`, w: 855, h: 236 },
          { file: "totals", alt: `@${SAMPLE}’s totals`, w: 600, h: 236 },
        ].map((c) => (
          <picture key={c.file}>
            <source
              media="(prefers-color-scheme: dark)"
              srcSet={`/api/cards/u/${SAMPLE}/${c.file}.svg?theme=dark`}
            />
            <img
              src={`/api/cards/u/${SAMPLE}/${c.file}.svg`}
              alt={c.alt}
              width={c.w}
              height={c.h}
              decoding="async"
              className="block h-auto w-full rounded-2xl shadow-overlay"
              style={{ aspectRatio: `${c.w} / ${c.h}` }}
            />
          </picture>
        ))}
      </div>
    </aside>
  );
}
