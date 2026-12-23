import { ChevronRight, Download01 } from "@untitledui/icons";
import { Logo } from "../../components/Logo";
import { Button, cx, Pressable, ringInside } from "../../ds";
import { HowToReadIt, ProofDoc, type ProofDocProps } from "./ProofDoc";

/** A Proof of Work as whoever has the link gets it: the page, and what its words mean beside it. */
export function SharedProofPage({
  pdf,
  markdown,
  ...doc
}: ProofDocProps & { pdf: string; markdown: string }) {
  const counted = doc.items.filter((i) => i.repo === "").length;
  const home = cx("rounded-sm no-underline", ringInside);
  const about = (
    <>
      <HowToReadIt name={doc.name} counted={counted} />
      <div className="flex flex-col gap-2 border-t border-line-default pt-4">
        <Pressable
          href="/"
          className={cx("inline-flex w-fit items-center gap-1 type-body-14 text-primary", home)}
        >
          What is commitscape?
          <ChevronRight size={16} className="text-tertiary" aria-hidden />
        </Pressable>
        <a
          href={markdown}
          download
          className={cx("w-fit type-small-13 text-secondary max-sm:type-body-14", home)}
        >
          The same as Markdown
        </a>
      </div>
    </>
  );
  return (
    <div className="flex min-h-dvh w-full flex-col bg-surface-canvas">
      <header className="flex h-15 items-center justify-between gap-4 px-8 max-sm:border-b max-sm:border-line-default max-sm:px-4">
        <Pressable
          href="/"
          className={cx("flex items-center gap-2.5 type-heading-16 text-primary", home)}
        >
          <Logo size={22} />
          commitscape
        </Pressable>
        <Button icon={Download01} href={pdf} className="max-sm:h-11">
          PDF
        </Button>
      </header>
      <div className="mx-auto flex w-full max-w-288 flex-1 items-start gap-10 px-8 pt-5 pb-14 max-lg:flex-col max-sm:gap-0 max-sm:p-0">
        <div className="w-full min-w-0 flex-1">
          <ProofDoc {...doc} />
        </div>
        <aside className="flex w-63 shrink-0 flex-col gap-4 max-lg:w-full max-sm:hidden">
          <h2 className="type-heading-16 text-primary">How to read it</h2>
          {about}
        </aside>
        <details className="w-full border-t border-line-default bg-surface-sheet p-4 sm:hidden">
          <summary className="flex min-h-11 cursor-pointer items-center type-body-16-medium text-primary">
            How to read it
          </summary>
          <div className="flex flex-col gap-4 pt-2">{about}</div>
        </details>
      </div>
    </div>
  );
}
