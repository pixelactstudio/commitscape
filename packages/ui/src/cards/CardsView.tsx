import { useState, type CSSProperties, type ReactNode } from "react";
import { ChevronRight, Copy01, Download01, File02, LinkExternal01 } from "@untitledui/icons";
import { Button } from "../ds/Button";
import { Choice } from "../ds/Choice";
import { Command } from "../ds/Command";
import { cx, ring, ringInside } from "../ds/cx";
import { NotReadYet } from "../ds/NotReadYet";
import { Pressable } from "../ds/Pressable";
import { Swatch } from "../ds/Swatch";
import { Switch } from "../ds/Switch";
import { WaitingPane } from "../ds/waiting";
import type { Mode } from "../mode";
import { commitscapeTheme } from "../theme";
import { NARROW_SIZE, type CardShape, type CardSubject, type DrawnKind } from "./kinds";
import { CARD_COLOURS, type CardColour } from "./palette";
import { SteadyImage } from "./SteadyImage";

export type CardForm = {
  shape: CardShape;
  kind: DrawnKind;
  base: string;
  narrow: boolean;
  width: number;
  height: number;
};

export type CardEntry = {
  id: string;
  group: string;
  subject: CardSubject;
  title: string;
  line: string;
  what: string;
  alt: string;
  href: string;
  photo: boolean;
  forms: CardForm[];
};

export type CardChoices = {
  colour: CardColour;
  shape: CardShape;
  both: boolean;
  narrow: boolean;
  photo: boolean;
};

/** What the Cards that are about something else are about: the one the address chose, or else the one the person works in most. */
export type CardAbout = {
  repository: { name: string; given: boolean } | null;
  organisation: { name: string; given: boolean } | null;
  versus: { name: string; given: boolean } | null;
};

export type CardSuggestions = {
  repositories: { value: string; label: string; hint?: string }[];
  organisations: { value: string; label: string; hint?: string }[];
  people: { value: string; label: string; hint?: string }[];
};

export type AboutKind = "repository" | "organisation" | "versus";

type Theme = "light" | "dark";
type Picture = (form: CardForm, theme: Theme, narrow: boolean) => string;
type Look = "card" | "phone" | "readme";

const THEMES: Theme[] = ["light", "dark"];

/** What a picture is of: the old one stays while only its colours change, never while it becomes another Card or shape. */
const pictured = (form: CardForm) => `${form.base}/${form.shape}`;

const ROOMY_ONLY = "hidden [@media(min-height:860px)_and_(min-width:1024px)]:block";
const ROOMY_HIDDEN = "[@media(min-height:860px)_and_(min-width:1024px)]:hidden";

export type CardsViewProps = {
  entries: CardEntry[];
  selected: string;
  choices: CardChoices;
  greeting: string;
  picture: Picture;
  mode: Mode;
  snippet: string;
  download: string;
  elsewhere: { label: string; text: string }[];
  about: CardAbout;
  /** The choice of what a group of Cards is about, drawn under its heading. */
  choosers: Record<AboutKind, ReactNode>;
  /** Where the page of a repository, organisation or person is, for when nothing of it is read yet. */
  pageOf: (what: AboutKind, name: string) => string;
  /** Whether the Cards of another choice are being read while these stay. */
  waiting?: boolean;
  onSelect: (id: string) => void;
  onChange: (next: Partial<CardChoices>) => void;
  onCopy: () => void;
};

const SHAPES: Record<CardShape, string> = {
  card: "Card",
  strip: "Strip",
  preview: "Link preview",
};

const SECTIONS: {
  id: "you" | AboutKind;
  title: string;
  subjects: CardSubject[];
  about?: AboutKind;
}[] = [
  { id: "you", title: "You", subjects: ["person"] },
  {
    id: "repository",
    title: "In a repository",
    subjects: ["place", "repository"],
    about: "repository",
  },
  { id: "versus", title: "With somebody", subjects: ["versus"], about: "versus" },
  {
    id: "organisation",
    title: "An organisation",
    subjects: ["organisation"],
    about: "organisation",
  },
];

const count = (n: number) =>
  [
    "No",
    "One",
    "Two",
    "Three",
    "Four",
    "Five",
    "Six",
    "Seven",
    "Eight",
    "Nine",
    "Ten",
    "Eleven",
    "Twelve",
    "Thirteen",
    "Fourteen",
    "Fifteen",
    "Sixteen",
    "Seventeen",
    "Eighteen",
    "Nineteen",
    "Twenty",
  ][n] ?? String(n);

const FIRST_ON_PHONE = 6;

/** Why a group has no Card, and what brings one. */
const NONE: Record<AboutKind, { before: (name: string) => string; open: string; after: string }> = {
  repository: {
    before: (name) => `Nothing public is read of ${name} yet.`,
    open: "Open it",
    after: ", and its Cards appear here once it is read.",
  },
  organisation: {
    before: (name) => `No public repository of ${name} is read yet.`,
    open: "Open one of them",
    after: ", and its Card appears here once that is read.",
  },
  versus: {
    before: (name) => `There is nothing to put beside ${name} yet.`,
    open: "Open their Profile",
    after: ", and the Card appears here once it is read.",
  },
};

function Row({
  entry,
  picture,
  mode,
  current,
  onSelect,
  phone = false,
}: {
  entry: CardEntry;
  picture: Picture;
  mode: Mode;
  current: boolean;
  onSelect: (id: string) => void;
  phone?: boolean;
}) {
  const form = entry.forms[0]!;
  return (
    <Pressable
      onClick={() => onSelect(entry.id)}
      aria-current={current || undefined}
      className={cx(
        "flex w-full cursor-pointer items-center text-left",
        phone
          ? "gap-3.5 border-b border-line-subtle px-4 py-3"
          : "gap-3 rounded-md p-2 hov:bg-surface-hover",
        current && !phone && "bg-surface-selected hov:bg-surface-selected",
        ringInside,
      )}
    >
      <span
        className={cx(
          "block shrink-0 overflow-hidden rounded-sm border border-line-default bg-surface-sunken",
          phone ? "w-32" : "w-34",
        )}
      >
        <SteadyImage
          src={picture(form, mode === "dark" ? "dark" : "light", false)}
          alt=""
          width={form.width}
          height={form.height}
          lazy
        />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span
          className={cx(
            "text-primary",
            phone ? "type-body-16-medium" : current ? "type-body-14-medium" : "type-body-14",
          )}
        >
          {entry.title}
        </span>
        <span className="truncate type-small-13 text-secondary">{entry.line}</span>
      </span>
      {phone && <ChevronRight size={20} className="shrink-0 text-tertiary" aria-hidden />}
    </Pressable>
  );
}

function Sections({
  entries,
  current,
  about,
  choosers,
  pageOf,
  render,
}: {
  entries: CardEntry[];
  current: string | null;
  about: CardAbout;
  choosers: Record<AboutKind, ReactNode>;
  pageOf: (what: AboutKind, name: string) => string;
  render: (entry: CardEntry) => ReactNode;
}) {
  return SECTIONS.map((section) => {
    const list = entries.filter((e) => section.subjects.includes(e.subject));
    if (list.length === 0 && !section.about) return null;
    const named = section.about ? about[section.about] : null;
    return (
      <section
        key={section.id}
        aria-labelledby={`cards-${section.id}`}
        className="flex flex-col gap-1"
      >
        <h2 id={`cards-${section.id}`} className="px-2 pt-1 type-small-13-medium text-tertiary">
          {section.title}
        </h2>
        {section.about && <div className="px-2 pb-1">{choosers[section.about]}</div>}
        {list.map((e) => (
          <div key={e.id} data-current={e.id === current || undefined}>
            {render(e)}
          </div>
        ))}
        {section.about && list.length === 0 && (
          <p className="px-2 pb-2 type-small-13 text-secondary">
            {named ? (
              <>
                {NONE[section.about].before(named.name)}{" "}
                <a
                  href={pageOf(section.about, named.name)}
                  className="inline-flex items-center gap-1 text-primary underline"
                >
                  {NONE[section.about].open}
                  <LinkExternal01 size={12} aria-hidden />
                </a>
                {NONE[section.about].after}
              </>
            ) : (
              "Choose one, and its Cards appear here."
            )}
          </p>
        )}
      </section>
    );
  });
}

function Bars({ widths }: { widths: string[] }) {
  return (
    <span aria-hidden className="flex flex-col gap-2.5">
      {widths.map((w) => (
        <span key={w} className={cx("h-2 rounded-full bg-data-track", w)} />
      ))}
    </span>
  );
}

function Readme({
  theme,
  greeting,
  entry,
  form,
  picture,
}: {
  theme: Theme;
  greeting: string;
  entry: CardEntry;
  form: CardForm;
  picture: Picture;
}) {
  return (
    <figure
      data-astryx-theme={commitscapeTheme.name}
      className={cx(
        "flex max-w-160 flex-col overflow-hidden rounded-lg border border-line-default bg-surface-sheet",
        theme === "dark" ? "scheme-dark" : "scheme-light",
      )}
    >
      <figcaption className="flex h-10 items-center gap-2 border-b border-line-default px-5 type-small-13 text-secondary">
        <File02 size={16} aria-hidden />
        README.md
      </figcaption>
      <div className="flex flex-col gap-4 p-6">
        <span className="flex flex-col gap-2.5">
          <span className="type-heading-20 text-primary">{greeting}</span>
          <Bars widths={["w-full", "w-2/3"]} />
        </span>
        <SteadyImage
          key={pictured(form)}
          src={picture(form, theme, false)}
          alt={`${entry.alt}, in ${theme}`}
          width={form.width}
          height={form.height}
          className="w-full"
        />
        <Bars widths={["w-11/12", "w-full", "w-1/2"]} />
      </div>
    </figure>
  );
}

function Setting({
  title,
  about,
  checked,
  onChange,
}: {
  title: string;
  about: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-start gap-3">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="type-body-14 text-primary">{title}</span>
        <span className="type-small-13 text-secondary">{about}</span>
      </span>
      <Switch checked={checked} onChange={onChange} label={title} hideLabel />
    </div>
  );
}

/** The Cards page: every Card to choose from, the chosen one drawn large where there is room, and what of it can be changed and taken away. */
export function CardsView({
  entries,
  selected,
  choices,
  greeting,
  picture,
  mode,
  snippet,
  download,
  elsewhere,
  about,
  choosers,
  pageOf,
  waiting = false,
  onSelect,
  onChange,
  onCopy,
}: CardsViewProps) {
  const [all, setAll] = useState(false);
  const [more, setMore] = useState(false);
  const [look, setLook] = useState<Look>("card");
  const [theme, setTheme] = useState<Theme>(mode === "dark" ? "dark" : "light");
  const entry = entries.find((e) => e.id === selected) ?? entries[0]!;
  const form = entry.forms.find((f) => f.shape === choices.shape) ?? entry.forms[0]!;
  const small = form.narrow && choices.narrow;
  const seen: Look = look === "phone" && !small ? "card" : look;
  const rest = entries.filter((e) => e.id !== entry.id);
  const pick = (id: string) => {
    onSelect(id);
    window.scrollTo({ top: 0 });
  };
  const looks: { value: Look; label: string }[] = [
    { value: "card", label: "The Card" },
    ...(small ? [{ value: "phone" as const, label: "On a phone" }] : []),
    { value: "readme", label: "In a README" },
  ];
  return (
    <div className="flex min-w-0 flex-1 flex-col lg:flex-row">
      <nav
        aria-label="Cards"
        className="flex w-84 shrink-0 flex-col gap-5 border-r border-line-default p-3 max-lg:hidden"
      >
        <Sections
          entries={entries}
          current={entry.id}
          about={about}
          choosers={choosers}
          pageOf={pageOf}
          render={(e) => (
            <Row
              entry={e}
              picture={picture}
              mode={mode}
              current={e.id === entry.id}
              onSelect={onSelect}
            />
          )}
        />
      </nav>
      <div className="flex min-w-0 flex-1 flex-col min-[1440px]:flex-row">
        <section
          aria-labelledby="card-title"
          className="flex min-w-0 flex-col gap-4 sm:p-6 min-[1440px]:flex-1"
        >
          <header className="flex flex-col gap-1 max-sm:px-4 max-sm:pt-3">
            <h2 id="card-title" className="type-title-28 text-balance text-primary">
              {entry.title}
            </h2>
            <p className="type-body-14 text-secondary">{entry.what}</p>
          </header>
          <div className="flex flex-wrap items-center justify-between gap-3 max-sm:px-4">
            <Choice label="How it is shown" value={seen} options={looks} onChange={setLook} />
            <div className={cx(seen === "card" && ROOMY_HIDDEN)}>
              <Choice
                label="Light or dark"
                value={theme}
                options={[
                  { value: "light", label: "Light" },
                  { value: "dark", label: "Dark" },
                ]}
                onChange={setTheme}
              />
            </div>
          </div>
          <div className="flex min-w-0 flex-col items-start gap-4 max-sm:px-4">
            {seen === "card" &&
              THEMES.map((t) => (
                <div
                  key={t}
                  className={cx(
                    "w-full max-w-[min(100%,calc((100dvh_-_15rem)*var(--ratio)))] overflow-hidden rounded-xl",
                    "[@media(min-height:860px)_and_(min-width:1024px)]:max-w-[min(100%,calc((100dvh_-_17rem)/2*var(--ratio)))]",
                    t === "dark" ? "scheme-dark" : "scheme-light",
                    t !== theme && ROOMY_ONLY,
                  )}
                  style={{ "--ratio": form.width / form.height } as CSSProperties}
                >
                  <SteadyImage
                    key={pictured(form)}
                    src={picture(form, t, false)}
                    alt={`${entry.alt}, in ${t}`}
                    width={form.width}
                    height={form.height}
                    deferred={t !== theme}
                  />
                </div>
              ))}
            {seen === "phone" && (
              <div className="w-full" style={{ maxWidth: NARROW_SIZE.width * 1.4 }}>
                <SteadyImage
                  key={pictured(form)}
                  src={picture(form, theme, true)}
                  alt={`${entry.alt}, in ${theme}, smaller`}
                  width={NARROW_SIZE.width}
                  height={NARROW_SIZE.height}
                />
              </div>
            )}
            {seen === "readme" && (
              <Readme
                theme={theme}
                greeting={greeting}
                entry={entry}
                form={form}
                picture={picture}
              />
            )}
            <p
              role="status"
              className={cx("type-small-13 text-secondary", !waiting && "invisible")}
            >
              Reading the Cards of the other choice. These stay until they are there.
            </p>
          </div>
        </section>
        <section
          aria-label="Choices"
          className="flex shrink-0 flex-col gap-5 border-line-default p-6 max-[1440px]:border-t max-sm:p-4 min-[1440px]:w-85 min-[1440px]:border-l"
        >
          <div className="flex flex-col gap-2">
            <h3 className="type-body-14-medium text-primary">Colour</h3>
            <div className="flex gap-2" role="group" aria-label="Colour">
              {CARD_COLOURS.map((colour) => (
                <Swatch
                  key={colour}
                  ramp={colour}
                  chosen={choices.colour === colour}
                  onClick={() => onChange({ colour })}
                  className="max-sm:h-11 max-sm:flex-1 max-sm:justify-center"
                />
              ))}
            </div>
          </div>
          {entry.forms.length > 1 && (
            <div className="flex flex-col items-start gap-2 max-sm:hidden">
              <h3 className="type-body-14-medium text-primary">Shape</h3>
              <Choice
                label="Shape"
                value={form.shape}
                options={entry.forms.map((f) => ({ value: f.shape, label: SHAPES[f.shape] }))}
                onChange={(shape) => onChange({ shape })}
              />
            </div>
          )}
          <hr className="border-t border-line-default max-sm:hidden" />
          <div className="max-sm:hidden">
            <Setting
              title="Light and dark"
              about="The page of the reader decides which one shows."
              checked={choices.both}
              onChange={(both) => onChange({ both })}
            />
          </div>
          {form.narrow && (
            <div className="max-sm:hidden">
              <Setting
                title="A smaller Card on a phone"
                about="Fewer words, and none of them small."
                checked={choices.narrow}
                onChange={(narrow) => onChange({ narrow })}
              />
            </div>
          )}
          {entry.photo && (
            <Setting
              title="Your photo"
              about="Without it your name starts at the edge."
              checked={choices.photo}
              onChange={(photo) => onChange({ photo })}
            />
          )}
          <hr className="border-t border-line-default max-sm:hidden" />
          <div className="flex flex-col gap-2">
            <h3 className="type-body-14-medium text-primary max-sm:sr-only">For your README</h3>
            <Command
              text={snippet}
              label="Copy for README"
              className="max-h-52 max-w-none items-start overflow-y-auto max-sm:hidden"
            />
            <div className="flex gap-2">
              <Button
                variant="primary"
                size="md"
                icon={Copy01}
                onClick={onCopy}
                className="max-sm:h-11 max-sm:flex-1"
              >
                Copy for README
              </Button>
              <Button
                size="md"
                icon={Download01}
                href={download}
                download
                className="max-sm:size-11 max-sm:px-0"
              >
                <span className="max-sm:sr-only">Image</span>
              </Button>
            </div>
          </div>
          <p className="type-small-13 text-tertiary">
            It is drawn again after six hours, from public work only, whoever looks at it. GitHub
            keeps a copy too, so a change can take some hours to show.
          </p>
          <div className="flex flex-col items-start gap-3 max-sm:hidden">
            <Pressable
              onClick={() => setMore(!more)}
              aria-expanded={more}
              className={cx("flex cursor-pointer items-center gap-1 rounded-sm", ring)}
            >
              <span className="type-body-14 text-primary">Use it somewhere else</span>
              <ChevronRight
                size={16}
                className={cx("text-tertiary", more && "rotate-90")}
                aria-hidden
              />
            </Pressable>
            {more &&
              elsewhere.map((e) => (
                <div key={e.label} className="flex w-full flex-col gap-1">
                  <span className="type-small-13 text-secondary">{e.label}</span>
                  <Command text={e.text} label={`Copy: ${e.label}`} className="max-w-none" />
                </div>
              ))}
          </div>
        </section>
      </div>
      {rest.length > 0 && (
        <section aria-label="More Cards" className="border-t border-line-default lg:hidden">
          <h2 className="px-4 pt-5 pb-2 type-heading-20 text-primary">{count(rest.length)} more</h2>
          <div className="flex flex-col gap-3 pb-3">
            <Sections
              entries={all ? rest : rest.slice(0, FIRST_ON_PHONE)}
              current={null}
              about={about}
              choosers={choosers}
              pageOf={pageOf}
              render={(e) => (
                <Row
                  entry={e}
                  picture={picture}
                  mode={mode}
                  current={false}
                  onSelect={pick}
                  phone
                />
              )}
            />
          </div>
          {!all && rest.length > FIRST_ON_PHONE && (
            <Pressable
              onClick={() => setAll(true)}
              className={cx(
                "flex min-h-11 cursor-pointer items-center gap-1 px-4 py-3 type-body-16 text-primary",
                ringInside,
              )}
            >
              The other {count(rest.length - FIRST_ON_PHONE).toLowerCase()}
              <ChevronRight size={16} className="text-tertiary" aria-hidden />
            </Pressable>
          )}
        </section>
      )}
    </div>
  );
}

/** The page while there is no Card to choose: what is happening, or why there is none. */
export function CardsMessage({ title, reason }: { title: string; reason: string }) {
  return (
    <div className="flex flex-col gap-6 p-6 max-sm:p-4" role="status">
      <div className="flex flex-col gap-1">
        <h2 className="type-heading-20 text-balance text-primary">{title}</h2>
        <p className="type-body-14 text-secondary">{reason}</p>
      </div>
      <NotReadYet shape="hills" className="max-w-120" />
    </div>
  );
}

/** The page while its Cards are still coming, in the shape it will have. */
export function CardsLoading() {
  return (
    <div aria-busy className="flex min-w-0 flex-1">
      <div className="w-84 shrink-0 border-r border-line-default max-lg:hidden">
        <WaitingPane height={720} rows={7} words="Reading the Cards" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <WaitingPane height={560} chart rows={3} words="Reading the Cards" />
      </div>
    </div>
  );
}
