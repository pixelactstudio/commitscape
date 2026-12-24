import type { ReactNode } from "react";
import type { ArchetypeCheck, Identity } from "@commitscape/data";
import { ArrowUpRight, Globe01 } from "@untitledui/icons";
import { Avatar, Button, cx, Fact } from "../../ds";
import { num } from "../../drawings/format";
import { Rings } from "../../drawings/Rings";
import { ringsSoftened } from "../../drawings/rings-geometry";
import { capital, monthAndYear, ready, site, siteHref, times, word, type Loaded } from "../words";
import {
  article,
  firstMet,
  missingWords,
  ringYears,
  WORKS_LIKE,
  type Twelve,
  type Year,
} from "./model";

export function loginLine(identity: Pick<Identity, "login" | "location">): string {
  return [`@${identity.login}`, identity.location].filter(Boolean).join(", ");
}

/** A person's picture, name and where to find them, in the column beside what they did. */
export function Portrait({
  identity,
  actions,
  children,
}: {
  identity: Identity;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const name = identity.name ?? identity.login;
  return (
    <div className="flex shrink-0 flex-col gap-6 border-line-default px-6 pt-7 pb-6 max-sm:gap-4 max-sm:px-4 max-sm:pt-4 max-sm:pb-0 lg:w-79 lg:border-r">
      <div className="flex flex-col gap-4 max-sm:flex-row max-sm:items-center">
        <Avatar login={identity.login} name={name} size={88} className="max-sm:hidden" />
        <Avatar login={identity.login} name={name} size={64} className="sm:hidden" />
        <div className="flex min-w-0 flex-col gap-1.5 max-sm:gap-0">
          <h2 className="type-title-28 break-words text-primary">{name}</h2>
          <p className="type-body-14 break-words text-secondary">{loginLine(identity)}</p>
          <p className="type-body-14 text-secondary max-sm:hidden">{`On GitHub since ${monthAndYear(identity.createdAt)}`}</p>
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 lg:-mr-3">{actions}</div>}
      {children}
    </div>
  );
}

/** The way to GitHub and to their own site. */
export function Elsewhere({ identity }: { identity: Identity }) {
  return (
    <>
      <Button
        size="sm"
        href={`https://github.com/${identity.login}`}
        trailing={ArrowUpRight}
        className="max-sm:hidden"
      >
        GitHub
      </Button>
      {identity.website && (
        <Button
          size="sm"
          variant="tertiary"
          href={siteHref(identity.website)}
          trailing={ArrowUpRight}
          className="max-w-full min-w-0 max-sm:hidden"
        >
          {site(identity.website)}
        </Button>
      )}
    </>
  );
}

export const Line = () => (
  <hr className="m-0 border-0 border-t border-line-default max-sm:hidden" />
);

/** Their years as rings with what they add up to under them. */
export function RingsSummary({
  years,
  contributions,
  joined,
  missing,
  phone = false,
}: {
  years: readonly Year[];
  contributions: number;
  joined: string;
  /** Years GitHub did not answer for. */
  missing?: readonly number[];
  phone?: boolean;
}) {
  if (years.length <= 1)
    return (
      <div className="flex items-center gap-4">
        <Rings years={ringYears(years)} size={88} label="Their first year, a ring" />
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="type-body-14-medium text-primary">The first ring</p>
          <p className="type-small-13 text-secondary">A ring is a year. This one is still open.</p>
        </div>
      </div>
    );
  const since = new Date(joined).getUTCFullYear();
  const softened = ringsSoftened(ringYears(years));
  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-center lg:justify-start">
        <Rings
          years={ringYears(years)}
          size={phone ? 296 : 206}
          label="Their contributions, a ring a year"
        />
      </div>
      <div className="flex flex-col gap-0.5 max-sm:gap-1">
        <p className="type-body-14-medium text-primary max-sm:type-heading-20">
          {`${capital(word(years.length))} years`}
          <span className="sm:hidden">{`, ${num(contributions)} contributions`}</span>
        </p>
        <p className="type-small-13 text-secondary max-sm:hidden">
          {`${times(contributions, "contribution")} since ${since}. A ring is a year, wide where it was busy.${softened ? " Widths are softened, so one huge month cannot hide the rest." : ""}${missingWords(missing)}`}
        </p>
        <p className="type-body-14 text-secondary sm:hidden">
          {`A ring is a year, wide where it was busy, the newest outside.${missingWords(missing)}`}
        </p>
      </div>
    </div>
  );
}

export function worksLike(checks: Loaded<ArchetypeCheck[]>): { value: string; detail?: string } {
  if (checks === "loading") return { value: "Reading" };
  if (checks === "failed") return { value: "Not read" };
  const met = ready(checks) ? firstMet(checks) : null;
  return met
    ? { value: article(met.title), detail: WORKS_LIKE[met.id] }
    : { value: "No Archetype yet" };
}

/** One name and its number on a phone, under a hairline. */
export function PhoneRowFact({
  name,
  value,
  detail,
}: {
  name: string;
  value: string;
  detail?: string;
}) {
  return (
    <div className="flex gap-4 border-t border-line-subtle py-3">
      <dt className="w-31 shrink-0 type-body-16 text-secondary">{name}</dt>
      <dd className="flex min-w-0 flex-col">
        <span className="type-body-16 text-primary">{value}</span>
        {detail !== undefined && <span className="type-body-14 text-tertiary">{detail}</span>}
      </dd>
    </div>
  );
}

/** The last twelve months in a list, a name and a number at a time. */
export function TwelveFacts({
  twelve,
  checks,
  inPrivate = 0,
  phone = false,
}: {
  twelve: Twelve;
  checks: Loaded<ArchetypeCheck[]>;
  /** Contributions in private they chose to have counted, in none of the other numbers. */
  inPrivate?: number;
  phone?: boolean;
}) {
  const works = worksLike(checks);
  const facts: { name: string; value: string; detail?: string }[] = [
    {
      name: phone ? "Contributions" : "12 months",
      value: phone ? num(twelve.contributions) : times(twelve.contributions, "contribution"),
      detail: inPrivate > 0 ? `and ${num(inPrivate)} more in private` : undefined,
    },
  ];
  if (twelve.commits !== null) facts.push({ name: "Commits", value: num(twelve.commits) });
  if (twelve.merged !== null)
    facts.push({
      name: "Merged",
      value: times(twelve.merged, "pull request"),
      detail: twelve.opened === null ? undefined : `of ${num(twelve.opened)} opened`,
    });
  if (twelve.reviews !== null)
    facts.push({ name: "Reviews", value: `${num(twelve.reviews)} given` });
  facts.push({ name: "Works like", value: works.value, detail: works.detail });
  const Row = phone ? PhoneRowFact : Fact;
  return (
    <dl className={cx("m-0 flex flex-col", !phone && "gap-3.5")}>
      {facts.map((f) => (
        <Row key={f.name} {...f} />
      ))}
    </dl>
  );
}

/** What every other person's page says, whatever they have. */
export function PublicOnly({
  words = "Public work only. It says the same on every profile.",
}: {
  words?: string;
}) {
  return (
    <p className="flex items-start gap-2 type-small-13 text-tertiary">
      <span className="flex h-4.5 items-center max-sm:h-5">
        <Globe01 size={14} className="shrink-0" aria-hidden />
      </span>
      {words}
    </p>
  );
}
