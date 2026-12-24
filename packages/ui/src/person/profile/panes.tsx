import type { ArchetypeCheck, PersonDays, PrivateShow, Profile } from "@commitscape/data";
import { Clock, EyeOff, HomeLine, Lock01 } from "@untitledui/icons";
import { num } from "../../drawings/format";
import { Languages } from "../../drawings/Languages";
import { WhatStillRuns } from "../../drawings/WhatStillRuns";
import { Failed, Head, More, Waiting } from "../parts";
import { dayWords, joined, ready, times, word, type Loaded } from "../words";
import {
  alsoFits,
  howFinding,
  languagesByYear,
  languagesFinding,
  privateWork,
  type Calendar,
  type Twelve,
} from "./model";

function Bar({ label, value, of }: { label: string; value: number | null; of: number }) {
  return (
    <div className="flex h-9 items-center gap-4">
      <dt className="w-38 shrink-0 type-body-14 text-secondary">{label}</dt>
      <dd className="flex min-w-0 flex-1 items-center gap-4">
        <span
          aria-hidden
          className="relative h-2 w-full max-w-xl overflow-hidden rounded-xs bg-data-track"
        >
          {value !== null && of > 0 && (
            <span
              style={{ width: `${(value / of) * 100}%` }}
              className="absolute inset-y-0 left-0 rounded-xs bg-data-you"
            />
          )}
        </span>
        <span className="ml-auto shrink-0 type-body-14 text-primary tabular-nums">
          {value === null ? <span className="text-tertiary">Not read</span> : num(value)}
        </span>
      </dd>
    </div>
  );
}

function Row({ name, value }: { name: string; value: string }) {
  return (
    <div className="flex gap-4">
      <dt className="w-38 shrink-0 type-body-14 text-secondary">{name}</dt>
      <dd className="min-w-0 type-body-14 text-primary">{value}</dd>
    </div>
  );
}

/** How somebody works: what they review against what they open, and how often they are at it. */
export function HowTheyWork({
  twelve,
  checks,
  calendar,
  self,
  now,
  inPrivate = 0,
  onRetry,
}: {
  twelve: Twelve;
  checks: Loaded<ArchetypeCheck[]>;
  calendar: Calendar;
  self: boolean;
  now: number;
  /** How many of the contributions were in private. */
  inPrivate?: number;
  onRetry?: () => void;
}) {
  const known = ready(checks) ? checks : [];
  const finding = howFinding(twelve, checks, self);
  const also = alsoFits(known, self ? null : calendar);
  const most = Math.max(1, twelve.reviews ?? 0, twelve.opened ?? 0, twelve.merged ?? 0);
  return (
    <div className="flex flex-col gap-4">
      <Head title={finding.title} note={finding.note} />
      {checks === "failed" && (
        <Failed words="The Archetypes could not be read." onRetry={onRetry} />
      )}
      <dl className="m-0 flex flex-col">
        <Bar label="Reviews given" value={twelve.reviews} of={most} />
        <Bar label="Pull requests opened" value={twelve.opened} of={most} />
        <Bar label="Of those, merged" value={twelve.merged} of={most} />
      </dl>
      <hr className="m-0 border-0 border-t border-line-subtle" />
      <dl className="m-0 flex flex-col gap-2.5">
        <Row
          name="Contributions"
          value={
            inPrivate > 0
              ? `${num(Math.max(0, twelve.contributions - inPrivate))} in public and ${num(inPrivate)} in private`
              : num(twelve.contributions)
          }
        />
        <Row name="Active days" value={`${num(twelve.activeDays)} of ${num(twelve.days)}`} />
        <Row
          name="Longest streak"
          value={
            twelve.streak
              ? `${times(twelve.streak.days, "day")}, until ${dayWords(twelve.streak.to, now)}`
              : "None yet"
          }
        />
        {also && <Row name={also.name} value={also.value} />}
      </dl>
    </div>
  );
}

export type StillRuns = {
  surviving: number | null;
  added: number | null;
  years: readonly [year: number, lines: number][] | null;
  repositories: number;
  counting: number;
  /** Lines that still run in private repositories, in none of the sums. */
  inPrivate?: number;
};

/** How much of what somebody wrote is still in the code, in the repositories where it is counted. */
export function StillRunsPane({
  runs,
  self,
  onRetry,
}: {
  runs: Loaded<StillRuns>;
  self: boolean;
  onRetry?: () => void;
}) {
  const yours = self ? "you" : "they";
  if (!ready(runs))
    return (
      <div className="flex flex-col gap-5">
        <Head title="What still runs" note="Lines that blame still gives to them." />
        {runs === "loading" ? (
          <Waiting height={200} label="Counting the lines that still run" />
        ) : (
          <Failed words="The lines could not be counted." onRetry={onRetry} height={200} />
        )}
      </div>
    );
  const { surviving, added, years, repositories, counting, inPrivate = 0 } = runs;
  const share =
    surviving !== null && added !== null && added > 0 && surviving <= added
      ? `${Math.round((surviving / added) * 100)}% of what ${yours} wrote still runs`
      : null;
  const left =
    surviving === null
      ? null
      : `${times(surviving, "line")} of ${self ? "yours" : "theirs"} still ${surviving === 1 ? "runs" : "run"}`;
  const title =
    share ?? left ?? (counting > 0 ? "The lines are being counted" : "No lines counted yet");
  const where = repositories === 1 ? "one repository" : `${word(repositories)} repositories`;
  const apart =
    inPrivate > 0
      ? ` ${times(inPrivate, "more line")} ${inPrivate === 1 ? "runs" : "run"} in private repositories.`
      : "";
  const note =
    left === null
      ? `Counted in the repositories commitscape has read.${apart}`
      : `${share ? `${left}, in` : "Counted in"} ${where}.${years ? " A column is the year a line was written." : " The years are not kept yet."}${apart}${counting > 0 ? " Some are still being counted." : ""}`;
  return (
    <div className="flex flex-col gap-5">
      <Head title={title} note={note} />
      {years && years.length > 0 && (
        <WhatStillRuns
          years={years.map(([year, left]) => ({ year, left }))}
          label="Lines still running, by the year they were written"
          you={self}
          height={178}
          width={550}
          widest={150}
          spread
        />
      )}
    </div>
  );
}

/** What somebody writes in and how it changed. */
export function LanguagesPane({ years }: { years: Profile["years"] }) {
  const by = languagesByYear(years);
  return (
    <div className="flex flex-col gap-5">
      <Head
        title={languagesFinding(years)}
        note="Commits a year, by the main language of the repository."
      />
      {by.languages.length > 0 && (
        <Languages
          languages={by.languages}
          years={by.years}
          label="Commits a year by language"
          height={190}
          width={1150}
        />
      )}
    </div>
  );
}

const SEEN: Record<PrivateShow, string> = {
  hidden: "Others see no hint of them.",
  counts: "Others see how much, not where.",
  named: "Others who can open the repository see its name.",
};

function Only({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof Lock01;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-1 items-start gap-3">
      <span className="flex h-5 items-center">
        <Icon size={16} className="text-secondary" aria-hidden />
      </span>
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="type-body-14-medium text-primary">{title}</p>
        <div className="flex flex-col gap-1.5 type-small-13 text-secondary">{children}</div>
      </div>
    </div>
  );
}

/** What only the owner of a profile sees of it: their private work, their hours, what waits for them. */
export function OnlyYou({
  days,
  privateShow,
}: {
  days: Loaded<PersonDays>;
  privateShow: PrivateShow | undefined;
}) {
  const own = ready(days) ? privateWork(days) : null;
  return (
    <div className="flex flex-col gap-4.5 border-t border-line-default bg-surface-sunken px-6 pt-6 pb-7 max-sm:hidden">
      <h2 className="flex items-center gap-2 type-heading-16 text-primary">
        <EyeOff size={16} className="text-secondary" aria-hidden />
        Only you see this
      </h2>
      <div className="flex flex-col gap-8 lg:flex-row">
        <Only
          icon={Lock01}
          title={
            own === null
              ? "Your private work"
              : own.total === 0
                ? "No private work in 12 months"
                : `${times(own.total, "contribution")} in private`
          }
        >
          <p>
            {own && own.total > 0
              ? `${own.names.length > 0 ? `In ${joined(own.names)}. ` : "GitHub counts them and does not say where. "}${SEEN[privateShow ?? "hidden"]}`
              : "Private repositories count only for you, unless you choose otherwise."}
          </p>
          <More href="/me">Change what others see</More>
        </Only>
        <Only icon={Clock} title="The hours you work">
          <p>Nobody else sees them, in no repository and on no Card.</p>
        </Only>
        <Only icon={HomeLine} title="What waits for you">
          <p>What Home lists is yours alone, and so is what you marked as done.</p>
        </Only>
      </div>
    </div>
  );
}
