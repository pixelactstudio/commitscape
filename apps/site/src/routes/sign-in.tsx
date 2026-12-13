import { useState } from "react";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { CircleAlert, Eye, Gauge, Image as ImageIcon, type LucideIcon } from "lucide-react";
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

const FACTS: [LucideIcon, string, string][] = [
  [Eye, "It only reads", `${PRODUCT} never changes anything on GitHub.`],
  [
    Gauge,
    "Your own GitHub allowance",
    "It reads GitHub with your own allowance, so nobody slows you down.",
  ],
  [ImageIcon, "Cards stay open", "Cards, Shared Reports and Proof of Work open for anyone."],
];

function problemOf(code: string): { title: string; words: string } {
  if (code === "access_denied")
    return {
      title: "You cancelled signing in on GitHub",
      words: "Sign in again when you are ready.",
    };
  if (code === "PROVIDER_NOT_FOUND")
    return {
      title: "This Site cannot sign anyone in yet",
      words: "Signing in with GitHub is not set up here. Ask whoever runs it to add a GitHub App.",
    };
  if (code === "unreachable")
    return {
      title: "Signing in could not start",
      words: "The Site did not answer. Check your connection and try again.",
    };
  return {
    title: "GitHub did not sign you in",
    words:
      "Try again. If it keeps failing, check that commitscape is allowed in your GitHub settings, under Applications.",
  };
}

function where(next: string): string {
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
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="flex h-[72px] items-center gap-4 px-4 sm:px-10">
        <Link to="/sign-in" className="flex items-center gap-2.5 no-underline">
          <Logo size={28} />
          <span className="t-h1 text-[17px] text-ink">{PRODUCT}</span>
        </Link>
        <span className="flex-1" />
        <nav aria-label={`More about ${PRODUCT}`} className="flex items-center gap-4 sm:gap-6">
          <Link to="/privacy" className="t-body text-ink-2 no-underline hover:text-ink">
            What we keep
          </Link>
          {landing && (
            <a
              href={landing}
              className="hidden t-body text-ink-2 no-underline hover:text-ink sm:inline"
            >
              About {PRODUCT}
            </a>
          )}
        </nav>
      </header>
      <section
        aria-labelledby="sign-in-title"
        className={`flex flex-col items-center px-4 text-center ${words ? "gap-[22px] pt-9" : "gap-7 pt-14"}`}
      >
        <div className="flex flex-col items-center gap-3">
          <h1
            id="sign-in-title"
            tabIndex={-1}
            className="m-0 text-[32px] leading-10 font-semibold tracking-[-0.75px] text-ink outline-offset-4 sm:text-[44px] sm:leading-[52px] sm:tracking-[-1px]"
          >
            Sign in to {PRODUCT}
          </h1>
          <p className="m-0 max-w-[520px] text-[16px] leading-6 text-ink-2 text-pretty">
            {asked
              ? "Sign in with GitHub to open the page you asked for. You come straight back to it."
              : "See what you have built on GitHub, where you stand among the people you build with, and Cards to share it."}
          </p>
        </div>
        {words && (
          <div
            role="alert"
            className="flex w-full max-w-[420px] items-start gap-2.5 rounded-[10px] border border-presence-gone/30 bg-presence-gone-bg px-3.5 py-3 text-start"
          >
            <CircleAlert size={16} aria-hidden className="mt-0.5 shrink-0 text-presence-gone" />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="t-body-m text-presence-gone-ink">{words.title}</span>
              <span className="t-small text-presence-gone-ink text-pretty">{words.words}</span>
            </span>
          </div>
        )}
        <div className="flex flex-col items-center gap-3">
          <button
            type="button"
            onClick={() => void start()}
            disabled={starting}
            className="plain-button press focus-ring inline-flex h-12 w-[min(320px,calc(100vw-32px))] items-center justify-center gap-2.5 rounded-xl bg-inverse text-[14px] leading-5 font-medium text-(--color-text-inverse) shadow-raise transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-80"
          >
            {starting ? (
              <span
                aria-hidden
                className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent opacity-80"
              />
            ) : (
              <GitHubMark size={18} />
            )}
            {starting ? "Opening GitHub…" : words ? "Try again with GitHub" : "Sign in with GitHub"}
          </button>
          <span className="t-small text-ink-3">
            {asked
              ? `You come straight back to ${where(next)}.`
              : "New here? Signing in creates your Profile from GitHub."}
          </span>
        </div>
        <ul
          aria-label="What signing in means"
          className="m-0 grid list-none grid-cols-1 gap-6 p-0 pt-2 sm:grid-cols-3 sm:gap-10"
        >
          {FACTS.map(([Glyph, title, about]) => (
            <li key={title} className="flex w-[240px] flex-col items-center gap-2">
              <span className="grid size-9 place-items-center rounded-[10px] bg-brand-50 text-brand-600">
                <Glyph size={16} aria-hidden />
              </span>
              <span className="t-body-m text-ink">{title}</span>
              <span className="t-small text-ink-2 text-pretty">{about}</span>
            </li>
          ))}
        </ul>
      </section>
      <span className="min-h-10 flex-1" />
      <Showcase short={!!words} />
    </div>
  );
}

const LEVELS = ["bg-white/10", "bg-white/25", "bg-white/45", "bg-white/70", "bg-white"];

function level(i: number): number {
  const v = (Math.sin(i * 12.9898) * 43758.5453) % 1;
  const r = Math.abs(v);
  const weekend = i % 7 > 4;
  if (weekend) return r < 0.8 ? 0 : 1;
  return r < 0.25 ? 0 : r < 0.55 ? 1 : r < 0.8 ? 2 : r < 0.95 ? 3 : 4;
}

function Showcase({ short }: { short: boolean }) {
  return (
    <div
      aria-hidden
      className="flex items-end justify-center gap-6 overflow-hidden border-t border-brand-100 bg-brand-50 px-4 pt-10"
      style={{ height: short ? 300 : 344 }}
    >
      <div className="hidden h-[200px] w-[240px] shrink-0 flex-col justify-between rounded-t-2xl bg-inverse p-5 shadow-overlay md:flex">
        <span className="t-small-m text-ink-4">Longest streak</span>
        <span className="flex flex-col">
          <span className="text-[32px] leading-9 font-semibold tracking-[-0.5px] text-(--color-text-inverse)">
            46 days
          </span>
          <span className="t-small text-ink-4">your best run, day by day</span>
        </span>
      </div>
      <div
        className="flex w-[440px] max-w-full shrink-0 flex-col justify-between gap-5 overflow-hidden rounded-t-[18px] bg-[#623cdb] p-5 shadow-overlay sm:p-7"
        style={{ height: short ? 260 : 304 }}
      >
        <span className="flex items-center gap-2.5">
          <span className="grid size-8 place-items-center rounded-full bg-white/20">
            <Logo size={20} />
          </span>
          <span className="flex flex-col text-start">
            <span className="text-[15px] leading-5 font-semibold text-white">Your year</span>
            <span className="text-[12px] leading-4 text-white/85">
              last 12 months, a square a day
            </span>
          </span>
        </span>
        <span className="grid grid-flow-col grid-rows-7 gap-[3px] self-start">
          {Array.from({ length: 32 * 7 }, (_, i) => (
            <span key={i} className={`size-[9px] rounded-[2px] ${LEVELS[level(i)]}`} />
          ))}
        </span>
        <span className="flex justify-between text-start">
          {[
            ["48.2k", "lines still running"],
            ["184", "pull requests merged"],
            ["236", "reviews"],
          ].map(([n, l]) => (
            <span key={l} className="flex flex-col gap-0.5">
              <span className="text-[28px] leading-8 font-semibold tracking-[-0.5px] text-white">
                {n}
              </span>
              <span className="text-[11.5px] leading-[14px] text-white/85">{l}</span>
            </span>
          ))}
        </span>
      </div>
      <div className="hidden h-[200px] w-[240px] shrink-0 flex-col justify-between rounded-t-2xl border border-b-0 border-rule bg-canvas p-5 shadow-overlay md:flex">
        <span className="t-small-m text-ink-3">Standing in a repository</span>
        <span className="flex flex-col">
          <span className="text-[32px] leading-9 font-semibold tracking-[-0.5px] text-ink">#1</span>
          <span className="t-small text-ink-3">in reviews, of 48</span>
        </span>
      </div>
    </div>
  );
}
