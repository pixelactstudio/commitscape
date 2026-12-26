import { useRef, useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { Share07 } from "@untitledui/icons";
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { COPY_WORDS, type CopyAsk } from "@commitscape/data";
import { addressOf, BADGE_TITLES, REPO_BADGES, type DrawnKind } from "@commitscape/ui";
import {
  DIALOG,
  PrivateSharePanel,
  SharePanel,
  VEIL,
  type ReadmeCard,
  reasonOf,
} from "@commitscape/ui/arriving";
import { Button, useNotify } from "@commitscape/ui/ds";
import { shareCopy } from "#/functions/copies";
import { useSignedIn } from "#/components/Account";
import { imageMarkdownOf } from "#/lib/markdown";
import { shareCard } from "#/lib/share-card";

export type Sharing = {
  /** Makes the Copy, or asks to sign in first and makes it afterwards. */
  share: () => void;
  /** The whole address of the Copy, once it is made. */
  link: string | null;
  making: boolean;
  error: string | null;
};

/** Shares what is on screen as a Copy anybody with its link can open. `search` opens it as it is seen now, on this screen and Window. */
export function useShareCopy(
  ask: CopyAsk,
  options: { search?: string; onLink?: (link: string) => void } = {},
): Sharing {
  const making = useMutation({
    mutationFn: async (wanted: { ask: CopyAsk; search: string }) => {
      const { path } = await shareCopy({ data: wanted.ask });
      return `${window.location.origin}${path}${wanted.search}`;
    },
    onSuccess: (link) => options.onLink?.(link),
  });
  const share = useSignedIn<{ ask: CopyAsk; search: string }>(`share:${ask.kind}`, (wanted) =>
    making.mutate(wanted),
  );
  return {
    share: () => share({ ask, search: options.search ?? "" }),
    link: making.data ?? null,
    making: making.isPending,
    error: making.error ? reasonOf(making.error) : null,
  };
}

const SITE_PICTURE = "/api/cards/site/preview.png";

const REPO_CARDS: readonly (readonly [DrawnKind, string])[] = [
  ["people", "Who made it"],
  ["repository", "A year of it"],
  ["land", "From the air"],
  ["age", "How old it is"],
  ["release", "Latest release"],
  ["repo-numbers", "In numbers"],
  ["repo-strip", "Strip"],
];

type Pictures = {
  preview: { src: string; alt: string };
  image: string | null;
  readme: ReadmeCard[];
  pdf: string | null;
};

function cardsOf(
  base: string,
  page: string,
  about: string,
  kinds: { id: string; label: string }[],
): ReadmeCard[] {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return kinds.map((k) => ({
    id: k.id,
    label: k.label,
    image: `${base}/${k.id}.svg`,
    markdown: imageMarkdownOf(
      `${origin}${base}/${k.id}`,
      `${about}: ${k.label.toLowerCase()}`,
      `${origin}${page}`,
    ),
  }));
}

function picturesOf(ask: CopyAsk, search: string): Pictures {
  const none = { image: null, readme: [], pdf: null };
  if (ask.kind === "report") {
    const about = `${ask.owner}/${ask.repo}`;
    const base = `/api/cards/gh/${about}`;
    const card = shareCard(search);
    const src = `${base}/${card.file}`;
    const words = REPO_CARDS.find(([kind]) => kind === card.kind)?.[1] ?? "";
    return {
      preview: { src, alt: `${about}: ${words.toLowerCase()} Card` },
      image: src,
      readme: cardsOf(base, `/gh/${about}`, about, [
        ...REPO_CARDS.map(([kind, label]) => ({ id: addressOf(kind), label })),
        ...REPO_BADGES.map((id) => ({ id, label: BADGE_TITLES[id].title })),
      ]),
      pdf: null,
    };
  }
  if (ask.kind === "profile") {
    const base = `/api/cards/u/${ask.login}`;
    return {
      preview: { src: `${base}/preview.png`, alt: `@${ask.login}: Profile Card` },
      image: `${base}/preview.png`,
      readme: cardsOf(base, `/u/${ask.login}`, `@${ask.login}`, [
        { id: "strip", label: "Strip" },
        { id: "years", label: "Every year" },
        { id: "year", label: "This year" },
        { id: "days", label: "Every day" },
        { id: "numbers", label: "In numbers" },
      ]),
      pdf: null,
    };
  }
  if (ask.kind === "versus") {
    const base = `/api/cards/vs/${ask.a}/${ask.b}`;
    const about = `@${ask.a} versus @${ask.b}`;
    return {
      preview: { src: `${base}/versus.png`, alt: `${about}: Card` },
      image: `${base}/versus.png`,
      readme: cardsOf(base, `/vs/${ask.a}/${ask.b}`, about, [{ id: "versus", label: "Versus" }]),
      pdf: null,
    };
  }
  if (ask.kind === "org") {
    const base = `/api/cards/org/${ask.owner}`;
    return {
      preview: { src: `${base}/projects.png`, alt: `${ask.owner}: projects Card` },
      image: `${base}/projects.png`,
      readme: cardsOf(base, `/org/${ask.owner}`, ask.owner, [
        { id: "projects", label: "Projects" },
      ]),
      pdf: null,
    };
  }
  const preview = { src: SITE_PICTURE, alt: "The picture of commitscape" };
  if (ask.kind === "work")
    return {
      ...none,
      preview,
      pdf: `/api/work/u/${ask.login}/proof.pdf?${new URLSearchParams({ from: ask.from, to: ask.to })}`,
    };
  return { ...none, preview };
}

const SEEN: Record<string, string> = {
  "30d": "these 30 days",
  "90d": "these 90 days",
  "1y": "these 12 months",
  all: "all of it",
};

function seenWords(search: string): string {
  const words = SEEN[new URLSearchParams(search).get("window") ?? ""];
  return words
    ? `With ${words}. Otherwise it opens the way they like it.`
    : "With the page you are on. Otherwise it opens the way they like it.";
}

const copyKeys = () => (/Mac|iP/.test(navigator.platform) ? "⌘ C" : "Ctrl C");

/** The Share button of a page and its dialog: what the other person will see, a link to a copy of it, and the other ways to take it out. A private repository gets its own two ways. */
export function ShareCopy({
  ask,
  search,
  label = "Share",
  private: closed,
  trigger,
}: {
  ask: CopyAsk;
  search?: string;
  label?: string;
  private?: { owner: string; name: string } | undefined;
  trigger?: (open: () => void) => ReactNode;
}) {
  const notify = useNotify();
  const [open, setOpen] = useState(false);
  const [asSeen, setAsSeen] = useState(true);
  const [here, setHere] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const toSend = useRef(false);
  const full = (base: string) => `${base}${asSeen ? here : ""}`;
  const copy = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link);
      setOpen(false);
      notify({
        text: "Link copied",
        action: { label: "Open it", onClick: () => window.open(link, "_blank", "noopener") },
      });
    } catch {
      setOpen(true);
      requestAnimationFrame(() => field.current?.select());
      notify({
        kind: "failed",
        text: `Could not copy here. The link is selected: press ${copyKeys()}.`,
      });
    }
  };
  const send = (link: string) =>
    navigator.share({ url: link }).catch((e: Error) => {
      if (e.name !== "AbortError") void copy(link);
    });
  const { share, link, making, error } = useShareCopy(ask, {
    onLink: (base) => {
      const wanted = full(base);
      if (toSend.current) void send(wanted);
      else void copy(wanted);
      toSend.current = false;
    },
  });
  const press = (thenSend: boolean) => {
    toSend.current = thenSend;
    if (!link) share();
    else if (thenSend) void send(full(link));
    else void copy(full(link));
  };
  const title = (
    <DialogTitle className="m-0 type-heading-20 text-primary">Share this page</DialogTitle>
  );
  const opening = () => {
    setHere(search ?? window.location.search);
    setOpen(true);
  };
  const pictures = picturesOf(ask, asSeen ? here : "");
  return (
    <>
      {trigger ? (
        trigger(opening)
      ) : (
        <Button icon={Share07} onClick={opening}>
          {label}
        </Button>
      )}
      <Dialog open={open} onOpenChange={(next: boolean) => setOpen(next)}>
        <DialogBackdrop className={VEIL} />
        <DialogContent className={`${DIALOG} sm:w-[min(560px,calc(100vw-2rem))]`}>
          <span
            aria-hidden
            className="mt-2 h-1 w-9 shrink-0 self-center rounded-[2px] bg-line-strong sm:hidden"
          />
          {open &&
            (closed ? (
              <PrivateSharePanel
                title={title}
                name={closed.name}
                owner={closed.owner}
                address={`${window.location.origin}/gh/${closed.owner}/${closed.name}${here}`}
                field={field}
                onCopy={() =>
                  void copy(`${window.location.origin}/gh/${closed.owner}/${closed.name}${here}`)
                }
                onClose={() => setOpen(false)}
              />
            ) : (
              <SharePanel
                title={title}
                reason={
                  ask.kind === "report"
                    ? "Whoever has the link reads this same Report, without an account."
                    : `Whoever has the link reads this ${COPY_WORDS[ask.kind]} as it is now, without an account.`
                }
                onClose={() => setOpen(false)}
                {...pictures}
                link={link ? full(link) : null}
                making={making}
                error={error}
                field={field}
                onCopy={() => press(false)}
                onSend={typeof navigator.share === "function" ? () => press(true) : undefined}
                asSeen={
                  here
                    ? { checked: asSeen, detail: seenWords(here), onChange: setAsSeen }
                    : undefined
                }
              />
            ))}
        </DialogContent>
      </Dialog>
    </>
  );
}
