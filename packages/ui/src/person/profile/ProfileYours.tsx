import type {
  Achievement,
  ArchetypeCheck,
  Identity,
  PersonDays,
  PrivateShow,
  Profile,
} from "@commitscape/data";
import { FileCheck02, Image01, QrCode02, Share07 } from "@untitledui/icons";
import { Avatar, Button, IconButton } from "../../ds";
import { num } from "../../drawings/format";
import { dayWords, monthAndYear, ready, site, siteHref, times, type Loaded } from "../words";
import { privateWork, yearsOf, type Calendar, type Twelve } from "./model";
import { loginLine, worksLike } from "./Portrait";
import { HowTheyWork, LanguagesPane, OnlyYou, StillRunsPane, type StillRuns } from "./panes";
import { Repositories } from "./Repositories";
import { Years } from "./Years";

export type ProfileYoursProps = {
  identity: Identity;
  calendar: Calendar;
  years: Profile["years"];
  now: number;
  twelve: Twelve;
  checks: Loaded<ArchetypeCheck[]>;
  achievements: Loaded<Achievement[]>;
  runs: Loaded<StillRuns>;
  days: Loaded<PersonDays>;
  privateShow: PrivateShow | undefined;
  built: (owner: string, name: string) => boolean;
  onShow: () => void;
  onShare: () => void;
  onRetry?: () => void;
};

function Head({
  identity,
  onShow,
  onShare,
}: {
  identity: Identity;
  onShow: () => void;
  onShare: () => void;
}) {
  const name = identity.name ?? identity.login;
  const proof = `/u/${identity.login}/work`;
  const card = `/u/${identity.login}/cards`;
  return (
    <div className="flex flex-wrap items-center gap-5 px-6 pt-7 pb-6 max-sm:gap-4 max-sm:border-b-0 max-sm:px-4 max-sm:pt-4 max-sm:pb-0">
      <Avatar login={identity.login} name={name} size={72} className="max-sm:hidden" />
      <Avatar login={identity.login} name={name} size={64} className="sm:hidden" />
      <div className="flex min-w-0 flex-1 flex-col gap-1 max-sm:gap-0">
        <h2 className="type-title-36 break-words text-primary max-sm:type-title-28">{name}</h2>
        <p className="type-body-14 break-words text-secondary sm:hidden">{loginLine(identity)}</p>
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 type-body-14 text-secondary max-sm:hidden">
          <span>@{identity.login}</span>
          {identity.location && <span>{identity.location}</span>}
          {identity.website && (
            <a
              href={siteHref(identity.website)}
              rel="noopener noreferrer nofollow"
              target="_blank"
              className="rounded-sm text-secondary no-underline hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"
            >
              {site(identity.website)}
            </a>
          )}
          <span>{`On GitHub since ${monthAndYear(identity.createdAt)}`}</span>
        </p>
      </div>
      <div className="flex gap-2 max-sm:hidden">
        <Button size="sm" icon={FileCheck02} href={proof}>
          Proof of work
        </Button>
        <Button size="sm" variant="primary" icon={Image01} href={card}>
          Make a Card
        </Button>
      </div>
      <div className="flex w-full gap-2 sm:hidden">
        <Button size="lg" variant="primary" icon={QrCode02} onClick={onShow} className="flex-1">
          Show it to somebody
        </Button>
        <IconButton
          icon={Share07}
          label="Share"
          size="touch"
          variant="secondary"
          onClick={onShare}
        />
      </div>
    </div>
  );
}

function PhoneRowFact({ name, value, detail }: { name: string; value: string; detail?: string }) {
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

function PhoneFacts({
  twelve,
  checks,
  days,
  now,
}: {
  twelve: Twelve;
  checks: Loaded<ArchetypeCheck[]>;
  days: Loaded<PersonDays>;
  now: number;
}) {
  const works = worksLike(checks);
  const hidden = ready(days) ? privateWork(days).total : 0;
  return (
    <div className="flex flex-col gap-3 p-4 sm:hidden">
      <h2 className="type-heading-20 text-primary">12 months</h2>
      <dl className="m-0 flex flex-col">
        <PhoneRowFact
          name="Contributions"
          value={num(twelve.contributions)}
          detail={hidden > 0 ? `${num(hidden)} of them private` : undefined}
        />
        {twelve.reviews !== null && (
          <PhoneRowFact name="Reviews" value={`${num(twelve.reviews)} given`} />
        )}
        {twelve.merged !== null && (
          <PhoneRowFact
            name="Merged"
            value={times(twelve.merged, "pull request")}
            detail={twelve.opened === null ? undefined : `of ${num(twelve.opened)} opened`}
          />
        )}
        {twelve.streak && (
          <PhoneRowFact
            name="Longest streak"
            value={times(twelve.streak.days, "day")}
            detail={`until ${dayWords(twelve.streak.to, now)}`}
          />
        )}
        <PhoneRowFact name="Works like" value={works.value} detail={works.detail} />
      </dl>
    </div>
  );
}

/** Your own profile: what your years added up to, and what others see of them. */
export function ProfileYours(props: ProfileYoursProps) {
  const { identity, calendar, years, now, twelve, checks, achievements, runs, days } = props;
  const rings = yearsOf(calendar);
  const contributions = rings.reduce((n, y) => n + y.total, 0);
  return (
    <div className="flex flex-col divide-y divide-line-default">
      <Head identity={identity} onShow={props.onShow} onShare={props.onShare} />
      <Years
        years={rings}
        achievements={achievements}
        joined={identity.createdAt}
        contributions={contributions}
      />
      <div className="flex flex-col divide-line-default max-lg:divide-y max-sm:hidden lg:flex-row lg:divide-x">
        <div className="p-6 lg:w-150 lg:shrink-0">
          <HowTheyWork
            twelve={twelve}
            checks={checks}
            calendar={calendar}
            self
            now={now}
            onRetry={props.onRetry}
          />
        </div>
        <div className="min-w-0 flex-1 p-6">
          <StillRunsPane runs={runs} self onRetry={props.onRetry} />
        </div>
      </div>
      <PhoneFacts twelve={twelve} checks={checks} days={days} now={now} />
      <div className="p-6 max-sm:hidden">
        <LanguagesPane years={years} />
      </div>
      <div className="p-6 pb-3 max-sm:p-4">
        <Repositories
          id="standings"
          days={days}
          self
          first={identity.name ?? identity.login}
          login={identity.login}
          built={props.built}
          onRetry={props.onRetry}
        />
      </div>
      <OnlyYou days={days} privateShow={props.privateShow} />
    </div>
  );
}
