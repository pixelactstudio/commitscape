import type { RefObject } from "react";
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { COPY_WORDS, type CopyAsk } from "@commitscape/data";
import { addressOf, BADGE_TITLES, REPO_BADGES, type DrawnKind } from "@commitscape/ui";
import {
  DIALOG,
  PrivateSharePanel,
  SharePanel,
  VEIL,
  type ReadmeCard,
} from "@commitscape/ui/arriving";
import { imageMarkdownOf } from "#/lib/markdown";
import { shareCard } from "#/lib/share-card";

export type ShareBoxProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ask: CopyAsk;
  /** The page's query as it was when the dialog was opened. */
  here: string;
  closed: { owner: string; name: string } | undefined;
  field: RefObject<HTMLInputElement | null>;
  link: string | null;
  making: boolean;
  error: string | null;
  asSeen: boolean;
  onAsSeen: (asSeen: boolean) => void;
  onCopyAddress: (address: string) => void;
  onPress: (thenSend: boolean) => void;
};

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

/** The dialog behind the Share button: what the other person will see, the link, and the other ways to take it out. */
export function ShareBox({
  open,
  onOpenChange,
  ask,
  here,
  closed,
  field,
  link,
  making,
  error,
  asSeen,
  onAsSeen,
  onCopyAddress,
  onPress,
}: ShareBoxProps) {
  const title = (
    <DialogTitle className="m-0 type-heading-20 text-primary">Share this page</DialogTitle>
  );
  const pictures = picturesOf(ask, asSeen ? here : "");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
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
              onCopy={() => onCopyAddress(`${window.location.origin}/gh/${closed.owner}/${closed.name}${here}`)}
              onClose={() => onOpenChange(false)}
            />
          ) : (
            <SharePanel
              title={title}
              reason={
                ask.kind === "report"
                  ? "Whoever has the link reads this same Report, without an account."
                  : `Whoever has the link reads this ${COPY_WORDS[ask.kind]} as it is now, without an account.`
              }
              onClose={() => onOpenChange(false)}
              {...pictures}
              link={link}
              making={making}
              error={error}
              field={field}
              onCopy={() => onPress(false)}
              onSend={typeof navigator.share === "function" ? () => onPress(true) : undefined}
              asSeen={
                here
                  ? { checked: asSeen, detail: seenWords(here), onChange: onAsSeen }
                  : undefined
              }
            />
          ))}
      </DialogContent>
    </Dialog>
  );
}
