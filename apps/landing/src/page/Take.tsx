import type { ReactNode } from "react";
import { ChevronRight } from "@untitledui/icons";
import { PRODUCT } from "@commitscape/data";
import { CARD_SIZE, CARDS, sizeOf, type DrawnKind } from "@commitscape/ui/cards/kinds";
import { Logo } from "@commitscape/ui/components/Logo";
import { Avatar, Button } from "@commitscape/ui/ds";
import type { ShelfCard } from "../cards";
import { ACTION, APP_URL, HOW_TO_SHARE, app } from "../env";
import { Shelf } from "./Cards";

const HOST = new URL(APP_URL).host;

const CHOSEN = (Object.keys(CARDS) as DrawnKind[]).filter((kind) => sizeOf(kind) === CARD_SIZE);
const TEENS = ["Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const HOW_MANY = TEENS[CHOSEN.length - 13] ?? String(CHOSEN.length);

function Way({
  title,
  words,
  link,
  to,
  children,
}: {
  title: string;
  words: string;
  link: string;
  to: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-5 max-sm:gap-3.5">
      <div className="flex flex-col gap-1">
        <h3 className="type-heading-20 text-primary">{title}</h3>
        <p className="type-body-14 text-secondary max-sm:type-body-16">{words}</p>
      </div>
      {children}
      <a
        href={to}
        className="flex min-h-11 w-fit items-center gap-1 type-body-14 text-primary no-underline hov:underline sm:min-h-5.5"
      >
        {link}
        <ChevronRight size={16} className="text-tertiary" aria-hidden />
      </a>
    </div>
  );
}

function Terminal() {
  const line = (words: string, tone = "text-secondary") => (
    <span className={`${tone} min-h-4`}>{words}</span>
  );
  return (
    <div
      data-astryx-theme="commitscape"
      className="flex flex-1 flex-col gap-1.5 rounded-xl border border-line-strong bg-surface-canvas px-6 pt-5 pb-6 type-code-12 max-sm:px-4 max-sm:type-code-14 [color-scheme:dark]"
    >
      {line("$ npx commitscape", "text-primary")}
      {line("")}
      {line(`This uploads ledger’s Report to ${HOST}.`)}
      {line("It is locked with a key only the link holds.")}
      {line("Upload it? [Y/n] y", "text-primary")}
      {line("")}
      {line(`${HOST}/s/7qk2#Vb9mXe4TqLw8`, "text-primary break-all")}
      <span className="text-secondary max-sm:hidden">
        Whoever has the link can read it. It expires in 4 hours.
      </span>
    </div>
  );
}

function Who({ name, knows }: { name: string; knows: string }) {
  return (
    <span className="flex items-center gap-2">
      <Avatar login={null} name={name} size={20} />
      <span className="type-body-14-medium whitespace-nowrap text-primary max-sm:type-body-16-medium">
        {name}
      </span>
      <span className="min-w-0 truncate type-small-13 text-secondary">{knows}</span>
    </span>
  );
}

function Said({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex gap-4 border-t border-line-subtle px-6 py-3 max-sm:flex-col max-sm:gap-1 max-sm:px-4">
      <dt className="w-35 shrink-0 type-body-14 text-secondary">{title}</dt>
      <dd className="flex min-w-0 flex-1 flex-col gap-1.5 type-body-14 text-primary max-sm:type-body-16">
        {children}
      </dd>
    </div>
  );
}

function Comment() {
  return (
    <div className="flex flex-1 flex-col overflow-hidden rounded-xl border border-line-strong bg-surface-sheet">
      <div className="flex h-12 items-center gap-2 bg-surface-sunken px-6 max-sm:px-4">
        <Logo size={18} />
        <span className="type-body-14-medium whitespace-nowrap text-primary">{PRODUCT} review</span>
        <span className="min-w-0 truncate type-small-13 text-secondary">
          on #2852<span className="max-sm:hidden">, brought up to date 1 hour ago</span>
        </span>
      </div>
      <dl>
        <Said title="Could review it">
          <Who name="Maya Chen" knows="most commits in loaders.ts" />
          <Who name="Jordan Ellis" knows="most commits in read-body.ts" />
        </Said>
        <Said title="Hotspots touched">loaders.ts and actions.ts, 109 commits in 12 months</Said>
        <Said title="Usually changes with">form-state.ts, which this leaves alone</Said>
      </dl>
    </div>
  );
}

/** Where it goes with somebody: Cards, a terminal and a pull request. */
export function Take({ shelf }: { shelf: ShelfCard[] }) {
  return (
    <section aria-labelledby="take" className="overflow-hidden bg-data-amount-1">
      <div className="mx-auto flex w-full max-w-360 flex-col gap-11 pt-7 pb-12 sm:pt-10 sm:pb-22 max-sm:gap-8">
        <div className="flex flex-col gap-4 px-4 sm:px-8 lg:flex-row lg:items-end lg:justify-between lg:gap-10 xl:px-30">
          <div className="flex flex-col gap-2.5">
            <h2 id="take" className="type-title-28 text-primary sm:type-display-40">
              Take it with you
            </h2>
            <p className="max-w-160 type-body-16 text-secondary sm:type-body-18">
              {HOW_MANY} Cards for a README, a post or a talk. Each is drawn from the newest Report
              <span className="max-sm:hidden">, light or dark as the reader likes it</span>.
            </p>
          </div>
          <Button
            size="lg"
            href={app("/you")}
            trailing={ChevronRight}
            className="self-start lg:self-auto [&>span]:type-body-16-medium"
          >
            See every Card
          </Button>
        </div>
        <Shelf shelf={shelf} />
        <div className="grid gap-10 px-4 pt-3 sm:px-8 lg:grid-cols-2 xl:px-30">
          <Way
            title="On your own machine"
            words="In any folder with git in it, private code too. It asks before it sends anything."
            link="How it works"
            to={HOW_TO_SHARE}
          >
            <Terminal />
          </Way>
          <Way
            title="Under a pull request"
            words="A GitHub Action that you add. It keeps one comment and brings it up to date."
            link="Add the Action"
            to={ACTION}
          >
            <Comment />
          </Way>
        </div>
      </div>
    </section>
  );
}
