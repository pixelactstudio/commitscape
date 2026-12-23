import { useState, type ReactNode } from "react";
import type { WorkItem, WorkMore } from "@commitscape/data";
import { ArrowUpRight, ChevronDown, Lock01 } from "@untitledui/icons";
import { Logo } from "../../components/Logo";
import { Avatar, cx, ring, rowRing, Stretch } from "../../ds";
import { num } from "../../drawings/format";
import { SmallYear } from "../../drawings/SmallYear";
import { firstName, SECONDS_A_DAY, word } from "../words";
import { proofNote, proofOf, proofTitle, repositoriesWords, type Proof } from "./model";

const ROWS = 6;
const ROWS_ON_A_PHONE = 4;

const written = (iso: string, year: boolean) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    ...(year ? { year: "numeric" as const } : {}),
    timeZone: "UTC",
  }).format(new Date(iso));

export type ProofDocProps = {
  login: string;
  name: string;
  from: string;
  to: string;
  /** When it was counted, in seconds. */
  at: number;
  /** The items as somebody with the link gets them. */
  items: readonly WorkItem[];
  more: WorkMore | null;
  /** Whether the reviews they gave are on it. */
  reviews: boolean;
  capped: string | null;
};

/** The small year of a Proof of Work: a post for each piece of work, and a line where a release went out. */
export function ProofPosts({
  items,
  proof,
  from,
  label,
  height,
  releases = false,
  width,
}: {
  items: readonly WorkItem[];
  proof: Proof;
  from: string;
  label: string;
  height: number;
  releases?: boolean;
  width: number;
}) {
  return (
    <SmallYear
      posts={items.map((i, n) => ({
        id: i.url || `private:${n}`,
        day: Math.floor(Date.parse(i.at) / 1000 / SECONDS_A_DAY) - proof.firstDay,
        repository: i.repo || "Private work",
        lines: Math.max(1, (i.additions ?? 0) + (i.deletions ?? 0)),
      }))}
      start={from}
      days={proof.days}
      label={label}
      height={height}
      width={width}
      names={false}
      releases={releases ? proof.releases : []}
    />
  );
}

const SHADES = [
  "bg-data-amount-5",
  "bg-data-amount-4",
  "bg-data-amount-3",
  "bg-data-amount-2",
  "bg-data-amount-1",
];

function Kinds({ kinds }: { kinds: Proof["kinds"] }) {
  return (
    <ul className="m-0 flex list-none gap-0.75 p-0 max-sm:hidden">
      {kinds.map((k, i) => (
        <li
          key={k.words}
          style={{ flexGrow: k.count }}
          className="flex min-w-18 basis-0 flex-col gap-2"
        >
          <span
            aria-hidden
            className={cx("h-3.5 rounded-xs", SHADES[Math.min(i, SHADES.length - 1)])}
          />
          <span className="type-body-14 text-secondary">
            <span className="type-body-14-medium text-primary">{num(k.count)}</span> {k.words}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Figures({ figures }: { figures: { value: number; words: string }[] }) {
  return (
    <dl className="m-0 grid grid-cols-3 divide-x divide-line-default max-sm:hidden">
      {figures.map((f) => (
        <div key={f.words} className="flex flex-col px-5 first:pl-0">
          <dt className="order-last type-small-13 text-secondary">{f.words}</dt>
          <dd className="m-0 type-title-28 text-primary">{num(f.value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function Row({
  item,
  year,
  released,
  complete,
  phoneHidden,
  hidden,
}: {
  item: WorkItem;
  year: boolean;
  released: string | null;
  complete: boolean;
  phoneHidden: boolean;
  hidden: boolean;
}) {
  const day = written(item.at, year);
  const out = released ? `Released in ${released}` : complete ? "Not released yet" : null;
  const number = item.number === null ? (item.sha ?? "").slice(0, 7) : `#${item.number}`;
  return (
    <li
      className={cx(
        "relative flex gap-4 border-b border-line-subtle py-3 last:border-b-0",
        phoneHidden && "max-sm:hidden",
        hidden && "sm:hidden",
        rowRing,
      )}
    >
      <span className="w-26 shrink-0 type-small-13 text-tertiary max-sm:hidden">{day}</span>
      <span className="flex min-w-0 flex-1 flex-col">
        <Stretch
          href={item.url}
          className="type-body-14 break-words text-primary max-sm:type-body-16"
        >
          {item.title}
        </Stretch>
        <span className="type-small-13 text-tertiary max-sm:hidden">{out}</span>
        <span className="type-body-14 text-tertiary sm:hidden">
          {[day, out].filter(Boolean).join(". ")}
        </span>
      </span>
      <span className="flex h-5 shrink-0 items-center gap-1 type-small-13 text-secondary tabular-nums max-sm:type-body-14">
        {number}
        <ArrowUpRight size={14} aria-hidden className="text-tertiary" />
      </span>
    </li>
  );
}

function Repository({
  name,
  items,
  pieces,
  proof,
  year,
}: {
  name: string;
  items: readonly WorkItem[];
  pieces: number;
  proof: Proof;
  year: boolean;
}) {
  const [open, setOpen] = useState(false);
  const more = (shown: number, className: string) =>
    items.length > shown && (
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cx(
          "w-fit cursor-pointer items-center gap-1 rounded-sm type-body-14 text-primary hov:underline max-sm:min-h-11 max-sm:type-body-16-medium",
          ring,
          className,
        )}
      >
        {open ? "Show fewer" : `Show the other ${num(items.length - shown)}`}
        <ChevronDown size={16} aria-hidden className={cx("text-tertiary", open && "rotate-180")} />
      </button>
    );
  return (
    <section
      aria-label={name}
      className="flex flex-col gap-2 border-t border-line-default pt-6 max-sm:pt-5"
    >
      <div className="flex items-baseline justify-between gap-4 max-sm:flex-col max-sm:items-start max-sm:gap-0">
        <h3 className="type-heading-16 break-words text-primary max-sm:type-heading-20">{name}</h3>
        <span className="type-body-14-medium text-primary tabular-nums max-sm:hidden">
          {num(items.length)}
        </span>
        <span className="type-body-14 text-tertiary sm:hidden">{`${num(items.length)} of the ${num(pieces)}.`}</span>
      </div>
      <ul className="m-0 flex list-none flex-col p-0">
        {items.map((item, i) => (
          <Row
            key={item.url}
            item={item}
            year={year}
            released={proof.released(item)}
            complete={proof.complete}
            phoneHidden={!open && i >= ROWS_ON_A_PHONE}
            hidden={!open && i >= ROWS}
          />
        ))}
      </ul>
      {more(ROWS, "inline-flex max-sm:hidden")}
      {more(ROWS_ON_A_PHONE, "inline-flex sm:hidden")}
    </section>
  );
}

/** A Proof of Work as the page others get: what was finished and when, its kinds, what went out, and every line a way to the change itself. */
export function ProofDoc({
  login,
  name,
  from,
  to,
  at,
  items,
  more,
  reviews,
  capped,
}: ProofDocProps) {
  const proof = proofOf(items, from, to, more);
  const first = firstName(name);
  const year = from.slice(0, 4) !== to.slice(0, 4);
  const period = `${written(from, year)} to ${written(to, true)}`;
  const label = `${name}: a post for each piece of work, on the day it was finished`;
  const counted = proof.counted > 0;
  const figures = [
    ...(reviews && more && more.reviews.pulls > 0
      ? [
          {
            value: more.reviews.pulls,
            words: `pull requests of others ${first} reviewed, in repositories read here`,
          },
        ]
      : []),
    ...(proof.topReleases
      ? [
          {
            value: proof.topReleases.count,
            words: `${proof.topReleases.count === 1 ? "release" : "releases"} of ${proof.topReleases.name} ${proof.topReleases.count === 1 ? "carries" : "carry"} it`,
          },
        ]
      : []),
    ...(proof.repositories.length > 0
      ? [{ value: proof.repositories.length, words: repositoriesWords(proof) }]
      : []),
  ];
  const footer = (
    <>
      {`Counted by commitscape from the history on GitHub, ${written(new Date(at * 1000).toISOString(), true)}. A number with an arrow opens the change itself.`}
      {counted && " The private work is only counted, so there is nothing to open."}
      {capped && ` ${capped}`}
    </>
  );
  return (
    <article className="flex min-w-0 flex-col gap-7 rounded-lg border border-line-default bg-surface-sheet p-12 max-lg:p-6 max-sm:gap-5 max-sm:rounded-none max-sm:border-0 max-sm:p-4">
      <header className="flex items-center gap-3.5">
        <Avatar login={login} name={name} size={44} />
        <p className="flex min-w-0 flex-1 flex-col">
          <span className="truncate type-body-16-medium text-primary">{name}</span>
          <span className="type-small-13 text-secondary max-sm:hidden">Proof of work</span>
          <span className="type-body-14 text-secondary sm:hidden">{`Proof of work, ${period}`}</span>
        </p>
        <span className="type-body-14 text-secondary max-sm:hidden">{period}</span>
      </header>
      <div className="flex flex-col gap-2">
        <h2 className="type-title-28 text-balance text-primary">{proofTitle(proof)}</h2>
        <p className="type-body-14 text-pretty text-secondary">{proofNote(proof)}</p>
      </div>
      {proof.pieces > 0 && (
        <>
          <div className="max-sm:hidden">
            <ProofPosts
              items={items}
              proof={proof}
              from={from}
              label={label}
              height={150}
              releases
              width={720}
            />
          </div>
          <div className="sm:hidden">
            <ProofPosts
              items={items}
              proof={proof}
              from={from}
              label={label}
              height={72}
              width={358}
            />
          </div>
          {proof.kinds.length > 0 && <Kinds kinds={proof.kinds} />}
          {figures.length > 0 && <Figures figures={figures} />}
        </>
      )}
      {proof.repositories.map((r) => (
        <Repository
          key={r.repo}
          name={r.name}
          items={r.items}
          pieces={proof.pieces}
          proof={proof}
          year={year}
        />
      ))}
      {counted && (
        <section
          aria-label="Private work"
          className="flex items-baseline gap-3 border-t border-line-default pt-6 max-sm:flex-col max-sm:gap-0 max-sm:pt-5"
        >
          <h3 className="flex items-center gap-2 type-heading-16 text-primary max-sm:type-heading-20">
            <Lock01 size={16} aria-hidden className="text-tertiary" />
            Private work
          </h3>
          <p className="min-w-0 flex-1 type-body-14 text-secondary max-sm:hidden">
            its names and titles are left out
          </p>
          <span className="type-body-14-medium text-primary tabular-nums max-sm:hidden">
            {num(proof.counted)}
          </span>
          <span className="type-body-14 text-tertiary sm:hidden">
            {`${num(proof.counted)} of the ${num(proof.pieces)}. Its names and titles are left out.`}
          </span>
        </section>
      )}
      <footer className="flex items-start gap-2.5 border-t border-line-default pt-4">
        <span className="shrink-0 max-sm:hidden">
          <Logo size={16} />
        </span>
        <p className="type-small-13 text-tertiary max-sm:type-body-14">{footer}</p>
      </footer>
    </article>
  );
}

function Said({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="type-body-14-medium text-primary">{title}</h3>
      <p className="type-small-13 text-secondary max-sm:type-body-14">{children}</p>
    </div>
  );
}

/** What the words on a Proof of Work mean, for somebody who has not used GitHub. */
export function HowToReadIt({ name, counted }: { name: string; counted: number }) {
  return (
    <div className="flex flex-col gap-4">
      <Said title="A piece of work">
        A change that was taken in: a pull request that was merged after others could read it, or a
        commit made directly.
      </Said>
      <Said title="Released">
        It went out in a version of the product, so whoever uses that version has it.
      </Said>
      <Said title="Is it real?">
        {`Nothing here was typed in by ${firstName(name)}. Open a line and you see the change itself.`}
        {counted > 0 &&
          ` The ${counted === 1 ? "one" : word(counted)} in private work ${counted === 1 ? "is" : "are"} counted the same way, but cannot be opened.`}
      </Said>
      <Said title="Not on it">
        Meetings, plans, help and everything else that leaves no trace in the code.
      </Said>
    </div>
  );
}
