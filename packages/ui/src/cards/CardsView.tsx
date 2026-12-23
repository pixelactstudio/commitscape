import { useState } from "react";
import { ChevronRight, Copy01, Download01, File02 } from "@untitledui/icons";
import { Button } from "../ds/Button";
import { Choice } from "../ds/Choice";
import { Command } from "../ds/Command";
import { cx, ring, ringInside } from "../ds/cx";
import { NotReadYet } from "../ds/NotReadYet";
import { Pressable } from "../ds/Pressable";
import { SkeletonRow } from "../ds/SkeletonRow";
import { Swatch } from "../ds/Swatch";
import { Switch } from "../ds/Switch";
import type { Mode } from "../mode";
import { commitscapeTheme } from "../theme";
import { NARROW_SIZE, type CardShape, type DrawnKind } from "./kinds";
import { CARD_COLOURS, type CardColour } from "./palette";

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
  title: string;
  line: string;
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

type Theme = "light" | "dark";
type Picture = (form: CardForm, theme: Theme, narrow: boolean) => string;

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
  onSelect: (id: string) => void;
  onChange: (next: Partial<CardChoices>) => void;
  onCopy: () => void;
};

const SHAPES: Record<CardShape, string> = {
  card: "Card",
  strip: "Strip",
  preview: "Link preview",
};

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

function Thumb({ form, picture, mode }: { form: CardForm; picture: Picture; mode: Mode }) {
  const image = (
    <img
      src={picture(form, mode === "dark" ? "dark" : "light", false)}
      alt=""
      loading="lazy"
      width={form.width}
      height={form.height}
      className="block h-auto w-full"
    />
  );
  if (mode !== "system") return image;
  return (
    <picture>
      <source media="(prefers-color-scheme: dark)" srcSet={picture(form, "dark", false)} />
      {image}
    </picture>
  );
}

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
  return (
    <Pressable
      onClick={() => onSelect(entry.id)}
      aria-current={current || undefined}
      className={cx(
        "flex w-full cursor-pointer items-center text-left",
        phone
          ? "gap-3.5 border-b border-line-subtle px-4 py-3"
          : "gap-3 rounded-md py-1.5 pr-2 pl-1.5 hov:bg-surface-hover",
        current && !phone && "bg-surface-selected hov:bg-surface-selected",
        ringInside,
      )}
    >
      <span className={cx("shrink-0", phone ? "w-26" : "w-21")}>
        <Thumb form={entry.forms[0]!} picture={picture} mode={mode} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span
          className={cx(
            "truncate text-primary",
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

function grouped(entries: CardEntry[]): [string, CardEntry[]][] {
  const groups = new Map<string, CardEntry[]>();
  for (const e of entries) groups.set(e.group, [...(groups.get(e.group) ?? []), e]);
  return [...groups];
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
  narrow,
}: {
  theme: Theme;
  greeting: string;
  entry: CardEntry;
  form: CardForm;
  picture: Picture;
  narrow: boolean;
}) {
  const small = narrow && form.narrow;
  return (
    <figure
      data-astryx-theme={commitscapeTheme.name}
      className={cx(
        "flex flex-col overflow-hidden bg-surface-sheet sm:rounded-lg sm:border sm:border-line-default",
        theme === "dark" ? "scheme-dark" : "scheme-light",
      )}
    >
      <figcaption className="flex h-10 items-center gap-2 border-b border-line-default px-5 type-small-13 text-secondary max-sm:sr-only">
        <File02 size={16} aria-hidden />
        README.md<span className="sr-only">, {theme}</span>
      </figcaption>
      <div className="flex flex-col gap-4 p-6 max-sm:items-center max-sm:p-4">
        <span className="flex flex-col gap-2.5 max-sm:hidden">
          <span className="type-heading-20 text-primary">{greeting}</span>
          <Bars widths={["w-full", "w-2/3"]} />
        </span>
        <picture className="block w-full" style={{ maxWidth: form.width }}>
          {small && (
            <source
              media="(max-width: 639px)"
              srcSet={picture(form, theme, true)}
              width={NARROW_SIZE.width}
              height={NARROW_SIZE.height}
            />
          )}
          <img
            src={picture(form, theme, false)}
            alt={`${entry.alt}, in ${theme}`}
            width={form.width}
            height={form.height}
            className="mx-auto block h-auto w-full max-sm:max-w-86"
          />
        </picture>
        <span className="max-sm:hidden">
          <Bars widths={["w-11/12", "w-full", "w-1/2"]} />
        </span>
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

/** The Cards page: every Card to choose from, the chosen one where it will stand, and what of it can be changed and taken away. */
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
  onSelect,
  onChange,
  onCopy,
}: CardsViewProps) {
  const [all, setAll] = useState(false);
  const [more, setMore] = useState(false);
  const entry = entries.find((e) => e.id === selected) ?? entries[0]!;
  const form = entry.forms.find((f) => f.shape === choices.shape) ?? entry.forms[0]!;
  const rest = entries.filter((e) => e.id !== entry.id);
  const pick = (id: string) => {
    onSelect(id);
    window.scrollTo({ top: 0 });
  };
  return (
    <div className="flex min-w-0 flex-1 flex-col lg:flex-row">
      <nav
        aria-label="Cards"
        className="flex w-70 shrink-0 flex-col gap-4 border-r border-line-default p-3 max-lg:hidden"
      >
        {grouped(entries).map(([group, list]) => (
          <div key={group} className="flex flex-col gap-0.5">
            <h2 className="px-2 type-small-13 text-tertiary">{group}</h2>
            {list.map((e) => (
              <Row
                key={e.id}
                entry={e}
                picture={picture}
                mode={mode}
                current={e.id === entry.id}
                onSelect={onSelect}
              />
            ))}
          </div>
        ))}
      </nav>
      <div className="flex min-w-0 flex-1 flex-col xl:flex-row">
        <section aria-labelledby="card-title" className="flex min-w-0 flex-1 flex-col gap-4 sm:p-6">
          <header className="flex flex-col gap-1 max-sm:px-4 max-sm:pt-3">
            <h2 id="card-title" className="type-title-28 text-balance text-primary">
              {entry.title}
            </h2>
            <p className="type-body-14 text-secondary">
              {choices.both
                ? "On your README, for somebody who reads in light and somebody who reads in dark."
                : "On your README."}
            </p>
          </header>
          {(choices.both ? (["light", "dark"] as const) : (["light"] as const)).map((theme) => (
            <Readme
              key={theme}
              theme={theme}
              greeting={greeting}
              entry={entry}
              form={form}
              picture={picture}
              narrow={choices.narrow}
            />
          ))}
        </section>
        <section
          aria-label="Choices"
          className="flex shrink-0 flex-col gap-5 border-line-default p-6 max-xl:border-t max-sm:p-4 xl:w-85 xl:border-l"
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
          {(all ? rest : rest.slice(0, FIRST_ON_PHONE)).map((e) => (
            <Row
              key={e.id}
              entry={e}
              picture={picture}
              mode={mode}
              current={false}
              onSelect={pick}
              phone
            />
          ))}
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

/** The page while its Cards are still coming. */
export function CardsLoading() {
  return (
    <div aria-busy className="flex min-w-0 flex-1">
      <div className="w-70 shrink-0 border-r border-line-default max-lg:hidden">
        <SkeletonRow shape="two" />
        <SkeletonRow shape="two" />
        <SkeletonRow shape="two" />
        <SkeletonRow shape="two" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <SkeletonRow shape="two" />
        <SkeletonRow shape="chart" />
        <SkeletonRow shape="chart" />
      </div>
    </div>
  );
}
