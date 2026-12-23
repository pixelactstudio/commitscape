import { useMemo, type ReactNode } from "react";
import { ChevronRight, Scales01 } from "@untitledui/icons";
import type { PartLand, PersonParts, PullList } from "@commitscape/data";
import {
  Avatar,
  Button,
  cx,
  Fact,
  Key,
  PaneHeader,
  Path,
  Person,
  Presence,
  Pressable,
  ringInside,
  rowRing,
  Stretch,
} from "../../ds";
import { AmongAll, FilesLand, type LandFile } from "../../drawings";
import { date, grouped, short } from "../../format";
import { ago, firstName, fraction, inWindow, percent, windowName } from "../people/words";
import type { Reviewing } from "../people/ReviewsPane";
import { changeBands, latelyTitle, looksAfter, without, type Subject } from "./words";

export type Merged = { mine: PullList; all: number } | "failed" | null;

export type PersonViewProps = {
  parts: PersonParts;
  repo: string;
  window: string;
  anchor: number;
  login: string | null;
  you: boolean;
  readerLogin: string | null;
  readerId: number | null;
  reviews: Reviewing;
  merged: Merged;
  others: ReadonlyMap<string, { name: string; id: number }>;
  showAll: boolean;
  onShowAll: () => void;
  links: {
    person: (id: number) => string | undefined;
    commits: string | undefined;
    terrain: string | undefined;
    risk: string | undefined;
    pullsBy: (login: string) => string | undefined;
    pull: (number: number) => string | undefined;
    folder: (path: string) => string | undefined;
    onFile: (path: string) => void;
  };
  worksWith?: ReactNode;
};

const PHONE_PARTS = 5;

const PHONE_HEADER = "max-sm:[&_a]:hidden";

const longDate = (seconds: number) =>
  new Date(seconds * 1000).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

const STATE_WORD = { active: "Active", quiet: "Quiet", gone: "Gone" } as const;

function Head(p: PersonViewProps) {
  const { parts, you, login, readerLogin, anchor } = p;
  const name = you ? "You" : parts.person.name;
  const last = parts.last === null ? "" : `, last commit ${ago(parts.last, anchor, date)}`;
  return (
    <div className="flex flex-col gap-4 px-6 pt-7 max-lg:order-1 max-lg:px-4 max-lg:pt-4 max-lg:pb-4">
      <div className="flex flex-col gap-4 max-lg:flex-row max-lg:items-center">
        <Avatar login={login} name={parts.person.name} size={88} className="max-lg:hidden" />
        <Avatar login={login} name={parts.person.name} size={64} className="lg:hidden" />
        <div className="flex min-w-0 flex-col gap-1.5 max-lg:gap-0">
          <h2 className="type-title-28 [overflow-wrap:anywhere] text-primary">{name}</h2>
          <p className="flex items-center gap-1.5 type-body-14 text-secondary">
            <Presence state={parts.state} word={false} />
            {STATE_WORD[parts.state]}
            {last}
          </p>
        </div>
      </div>
      {login && (
        <div className="flex gap-2 max-lg:[&>*]:min-h-11">
          {readerLogin && !you && (
            <Button href={`/vs/${readerLogin}/${login}`} icon={Scales01} className="max-lg:flex-1">
              Compare with you
            </Button>
          )}
          <Button href={`/u/${login}`}>Profile</Button>
        </div>
      )}
    </div>
  );
}

function Facts({ parts, window, merged, reviews, login }: PersonViewProps) {
  const listed =
    reviews !== null && reviews !== "failed" && reviews.read && reviews.pairs.length > 0
      ? reviews
      : null;
  const readers = [...(listed?.people ?? [])].sort((a, b) => b.reviewed - a.reviewed);
  const at = readers.findIndex((p) => p.login.toLowerCase() === login?.toLowerCase());
  const given = at < 0 ? 0 : readers[at]!.reviewed;
  const span = inWindow(window);
  return (
    <div className="flex flex-col max-lg:order-5 max-lg:border-t max-lg:border-line-default max-lg:px-4 max-lg:pt-6 max-lg:pb-4">
      <h3 className="mb-3 type-heading-20 text-primary lg:sr-only">
        {window === "all" ? "Everything" : windowName(window)}
      </h3>
      <dl className="flex flex-col gap-4 max-lg:gap-0 lg:mx-6 lg:border-t lg:border-line-default lg:pt-6 max-lg:[&>div]:border-b max-lg:[&>div]:border-line-subtle max-lg:[&>div]:py-3.5">
        <Fact
          name="Commits"
          value={
            <>
              {grouped(parts.in_window)}
              <span className="max-sm:hidden"> {span}</span>
            </>
          }
          detail={
            <>
              {percent(parts.share)} of all<span className="max-sm:hidden"> commits</span>
            </>
          }
          className="max-lg:order-1"
        />
        {parts.first !== null && (
          <Fact
            name="Since"
            value={longDate(parts.first)}
            detail={`${grouped(parts.commits)} ${parts.commits === 1 ? "commit" : "commits"}`}
            className="max-lg:order-4"
          />
        )}
        {merged && merged !== "failed" && merged.mine.read && merged.all > 0 && (
          <Fact
            name="Merged"
            value={`${grouped(merged.mine.total)} ${merged.mine.total === 1 ? "pull request" : "pull requests"}`}
            detail={
              <>
                of {grouped(merged.all)}
                <span className="max-sm:hidden"> {span}</span>
              </>
            }
            className="max-lg:order-2"
          />
        )}
        {listed && login && (
          <Fact
            name="Reviews"
            value={`${grouped(given)} given`}
            detail={at === 0 && given > 0 ? "more than anybody" : undefined}
            className="max-lg:order-3"
          />
        )}
      </dl>
    </div>
  );
}

function Reviewed({
  login,
  you,
  reviews,
  window,
  readerLogin,
  readerId,
  others,
  links,
  parts,
}: PersonViewProps) {
  if (!login || reviews === null) return null;
  if (reviews !== "failed" && reviews.read && reviews.pairs.length === 0) return null;
  const whose = you ? "your" : "their";
  const title = `Who reviews ${whose} work`;
  const theirLogin = login.toLowerCase();
  const body = () => {
    if (reviews === "failed")
      return <p className="type-body-14 text-secondary">The reviews could not be read just now.</p>;
    if (!reviews.read)
      return <p className="type-body-14 text-secondary">Its pull requests are not read yet.</p>;
    const by = reviews.pairs
      .filter((p) => p.author.toLowerCase() === theirLogin)
      .sort((a, b) => b.pulls - a.pulls)
      .slice(0, 3);
    const back =
      readerLogin && !you
        ? reviews.pairs.find(
            (p) =>
              p.reviewer.toLowerCase() === theirLogin && p.author.toLowerCase() === readerLogin,
          )?.pulls
        : undefined;
    if (by.length === 0)
      return (
        <p className="type-body-14 text-secondary">
          Nobody has reviewed {whose} pull requests{window === "all" ? "" : ` ${inWindow(window)}`}.
        </p>
      );
    return (
      <>
        <ul className="flex flex-col gap-2">
          {by.map((p) => {
            const known = others.get(p.reviewer.toLowerCase());
            const mine = p.reviewer.toLowerCase() === readerLogin;
            return (
              <li key={p.reviewer} className="flex items-center gap-2">
                <span className="min-w-0 flex-1">
                  <Person
                    name={known?.name ?? p.reviewer}
                    login={p.reviewer}
                    who={mine || (known && known.id === readerId) ? "you" : "somebody"}
                    size={20}
                    href={known ? links.person(known.id) : `/u/${p.reviewer}`}
                  />
                </span>
                <span className="type-body-14 text-primary">{grouped(p.pulls)}</span>
              </li>
            );
          })}
        </ul>
        <p className="type-small-13 text-tertiary">
          {window === "all" ? "All reviews." : `Reviews ${inWindow(window)}.`}
          {back ? ` ${firstName(parts.person.name)} reviewed ${grouped(back)} of yours.` : ""}
        </p>
      </>
    );
  };
  return (
    <section aria-label={title} className="flex flex-col gap-3 px-6 max-lg:hidden">
      <div className="border-t border-line-default pt-6">
        <h3 className="type-heading-16 text-primary">{title}</h3>
      </div>
      {body()}
    </section>
  );
}

function MergedLast({ merged, anchor, login, links, you }: PersonViewProps) {
  if (!login || merged === null || (merged !== "failed" && !merged.mine.read)) return null;
  const rows = merged === "failed" ? [] : merged.mine.rows.slice(0, 4);
  if (merged !== "failed" && rows.length === 0) return null;
  return (
    <section aria-label="Merged last" className="flex flex-col gap-3 px-6 max-lg:hidden">
      <div className="border-t border-line-default pt-6">
        <h3 className="type-heading-16 text-primary">Merged last</h3>
      </div>
      {merged === "failed" ? (
        <p className="type-body-14 text-secondary">The pull requests could not be read just now.</p>
      ) : (
        <>
          <ul className="flex flex-col gap-3">
            {rows.map((r) => (
              <li key={r.number} className={cx("relative flex flex-col rounded-sm", rowRing)}>
                <Stretch href={links.pull(r.number)} className="truncate type-body-14 text-primary">
                  {r.title}
                </Stretch>
                <span className="type-small-13 text-tertiary">
                  #{r.number}
                  {r.mergedAt === null ? "" : `, ${ago(r.mergedAt, anchor, date)}`}
                </span>
              </li>
            ))}
          </ul>
          <Pressable
            href={links.pullsBy(login)}
            className={cx(
              "flex items-center gap-1 rounded-sm type-body-14 text-primary no-underline hov:underline",
              ringInside,
            )}
          >
            {merged.mine.total === 1
              ? `${you ? "Your" : "Their"} pull requests`
              : `All ${grouped(merged.mine.total)} pull requests`}
            <ChevronRight size={16} className="text-tertiary" aria-hidden />
          </Pressable>
        </>
      )}
    </section>
  );
}

const FEW_FILES = 40;

function PartsLand({
  parts,
  repo,
  window,
  links,
  subject,
}: PersonViewProps & { subject: Subject }) {
  const files = useMemo(
    () =>
      parts.parts.flatMap(({ part, land }) =>
        land.map((f): LandFile => ({ id: f.path, folder: part.folder, lines: f.lines })),
      ),
    [parts.parts],
  );
  const facts = useMemo(
    () => new Map(parts.parts.flatMap((p) => p.land.map((f) => [f.path, f]))),
    [parts.parts],
  );
  const lines = useMemo(
    () => new Map(parts.parts.map((p) => [p.part.folder, p.part.lines])),
    [parts.parts],
  );
  const bands = useMemo(
    () => changeBands(Math.max(0, ...[...facts.values()].map((f) => f.commits))),
    [facts],
  );
  const span = inWindow(window);
  const cut = parts.parts.some((p) => p.land_total > p.land.length);
  const which =
    parts.parts.length < parts.parts_total
      ? `${grouped(parts.parts.length)} of those parts`
      : parts.parts_total === 1
        ? "that part"
        : "those parts";
  const drawn =
    files.length > 0
      ? ` The drawing shows the ${cut ? "longest files" : "files"} of ${which}: a column is a file, taller has more lines.`
      : "";
  const owner =
    parts.parts_total > 0 ? `${subject.you ? "You are" : "They are"} the main owner of ` : "";
  const owns =
    parts.files > 0
      ? `${owner}${grouped(parts.files)} of ${grouped(parts.files_all)} ${parts.files_all === 1 ? "file" : "files"}, ${fraction(parts.lines_all > 0 ? parts.lines / parts.lines_all : 0)} of the code.`
      : "A part is a folder in which one person is the main owner of most of the code.";
  const draw = (height: number, small: boolean) => (
    <FilesLand
      label={`The files of ${subject.you ? "your" : "their"} parts`}
      files={files}
      height={height}
      maxCell={small ? 24 : 32}
      nameSize={small ? "small" : "body"}
      tone={(column, land) => {
        const commits = land.columns[column]!.files.reduce(
          (n, i) => n + (facts.get(files[i]!.id)?.commits ?? 0),
          0,
        );
        return bands.find((b) => commits <= b.upTo)!.tone;
      }}
      describe={(column, land) => {
        const first = files[land.columns[column]!.files[0]!]!;
        const known = facts.get(first.id)!;
        return {
          title: first.id,
          detail: `${grouped(known.lines)} lines, ${grouped(known.commits)} ${known.commits === 1 ? "commit" : "commits"} ${span}`,
        };
      }}
      names={(island, land) => {
        const folder = land.islands[island]!.name;
        return { name: folder, detail: short(lines.get(folder) ?? 0) };
      }}
      onSelect={(picked) => links.onFile(files[picked[0]!]!.id)}
    />
  );
  return (
    <section
      aria-label="What they look after"
      className={cx(
        "flex flex-col max-lg:order-2 max-lg:border-t max-lg:border-line-default",
        files.length === 0 && "pb-7",
      )}
    >
      <div className="flex flex-col gap-1 px-6 pt-7 max-lg:px-4 max-lg:pt-6">
        <h2 className="type-title-28 text-balance text-primary max-lg:type-heading-20">
          {looksAfter(subject, parts.parts_total, parts.files, repo)}
        </h2>
        <p className="type-body-14 text-secondary">
          {owns}
          {drawn}
        </p>
      </div>
      {files.length > 0 && (
        <>
          <div className="max-sm:hidden">{draw(files.length < FEW_FILES ? 280 : 500, false)}</div>
          <div className="sm:hidden">{draw(files.length < FEW_FILES ? 240 : 440, true)}</div>
          <div className="flex min-h-10 flex-wrap items-center gap-x-4.5 gap-y-1 border-t border-line-subtle px-6 py-2 max-sm:px-4">
            <span className="type-label-12-medium text-primary">Commits {span}</span>
            {bands.map((b) => (
              <span
                key={b.words}
                className="flex items-center gap-1.5 type-label-12 text-secondary"
              >
                <span aria-hidden className={cx("size-2.5 rounded-[2px]", b.swatch)} />
                {b.words}
              </span>
            ))}
            <span className="flex-1" />
            {links.terrain && (
              <Pressable
                href={links.terrain}
                className={cx(
                  "flex items-center gap-1 rounded-sm type-body-14 text-primary no-underline hov:underline max-sm:min-h-11",
                  ringInside,
                )}
              >
                Open in Terrain
                <ChevronRight size={16} className="text-tertiary" aria-hidden />
              </Pressable>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function Year({ parts, links, subject }: PersonViewProps & { subject: Subject }) {
  const starts = useMemo(
    () => parts.periods.starts.map((t) => new Date(t * 1000).toISOString().slice(0, 10)),
    [parts.periods],
  );
  const step = parts.periods.step === "week" ? "week" : "month";
  const who = subject.you ? "You" : firstName(subject.name);
  const most = Math.max(0, ...parts.everybody);
  return (
    <section
      aria-label="Their commits over time"
      className="flex flex-col gap-5 border-t border-line-default p-6 max-lg:order-4 max-lg:p-4 max-lg:py-6"
    >
      <PaneHeader
        title={latelyTitle(subject, parts.lately)}
        className={PHONE_HEADER}
        note={
          <>
            <span className="max-sm:hidden">{`Commits a ${step}, up to ${grouped(most)}.`}</span>
            <span className="sm:hidden">{`Commits a ${step}, everybody’s behind.`}</span>
          </>
        }
        link={
          links.commits && parts.in_window > 0
            ? { label: `All ${grouped(parts.in_window)} commits`, href: links.commits }
            : undefined
        }
      />
      <div className="max-sm:hidden">
        <AmongAll
          label={`${who} and everybody, commits a ${step}`}
          name={who}
          mine={parts.counts}
          all={parts.everybody}
          starts={starts}
          step={step}
          you={subject.you}
        />
      </div>
      <div className="sm:hidden">
        <AmongAll
          label={`${who} and everybody, commits a ${step}`}
          name={who}
          mine={parts.counts}
          all={parts.everybody}
          starts={starts}
          step={step}
          you={subject.you}
          height={120}
        />
      </div>
      <div className="flex gap-4 max-sm:hidden">
        <Key tone={subject.you ? "you" : "amount"}>{who}</Key>
        <Key tone="rest">Everyone</Key>
      </div>
    </section>
  );
}

function Shares({
  part,
  next,
  you,
  phone,
}: {
  part: PartLand["part"];
  next: boolean;
  you: boolean;
  phone?: boolean;
}) {
  const theirs = Math.round(part.share * 100);
  const theirNext = part.next ? Math.round(part.next.share * 100) : 0;
  return (
    <span aria-hidden className={cx("flex h-2 gap-0.5", phone ? "w-full" : "min-w-25 flex-1")}>
      <span
        className={cx("rounded-[1.5px]", you ? "bg-data-you" : "bg-data-amount-4")}
        style={{ width: `${theirs}%` }}
      />
      {part.next && (
        <span
          className={cx("rounded-[1.5px]", next ? "bg-data-you" : "bg-data-amount-6")}
          style={{ width: `${theirNext}%`, minWidth: 3 }}
        />
      )}
      <span className="min-w-0 flex-1 rounded-[1.5px] bg-data-track" />
    </span>
  );
}

function Without(p: PersonViewProps & { subject: Subject }) {
  const { parts, subject, readerId, links, showAll, onShowAll } = p;
  if (parts.parts.length === 0) return null;
  const nextIsYou = readerId !== null && parts.next?.person.id === readerId;
  const title = without(
    subject,
    parts.state === "active",
    parts.parts,
    parts.parts_total,
    parts.next,
    nextIsYou,
  );
  const who = subject.you ? "You" : firstName(subject.name);
  const note = `Commits in each part since it began: ${subject.you ? "your" : `${who}’s`} share, then the Active person who comes next.`;
  const phone = showAll ? parts.parts : parts.parts.slice(0, PHONE_PARTS);
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-4 border-t border-line-default p-6 max-lg:order-3 max-lg:p-4 max-lg:py-6 lg:col-span-2"
    >
      <PaneHeader
        title={title}
        className={PHONE_HEADER}
        note={
          <>
            <span className="max-sm:hidden">
              {parts.parts_total > parts.parts.length
                ? `${note} The ${parts.parts.length} largest.`
                : note}
            </span>
            <span className="sm:hidden">
              Who made the commits in each part since it began.
              {parts.parts.length > PHONE_PARTS ? " The five largest." : ""}
            </span>
          </>
        }
        link={links.risk ? { label: "Open Risk", href: links.risk } : undefined}
      />
      <table className="w-full table-fixed max-sm:hidden">
        <thead>
          <tr className="h-7.5 border-b border-line-default type-small-13 text-tertiary">
            <th scope="col" className="w-55 text-left font-normal max-lg:w-40">
              Part
            </th>
            <th scope="col" className="w-18 text-right font-normal max-lg:hidden">
              Lines
            </th>
            <th scope="col" className="w-20 text-right font-normal max-lg:hidden">
              Changes
            </th>
            <th scope="col" className="pl-4 text-left font-normal">
              Who made its commits
            </th>
            <th scope="col" className="w-16 text-right font-normal">
              {who}
            </th>
            <th scope="col" className="w-55 pl-4 text-left font-normal max-lg:w-40">
              Next
            </th>
          </tr>
        </thead>
        <tbody>
          {parts.parts.map(({ part }) => (
            <tr
              key={part.folder}
              className={cx("relative h-11 border-b border-line-subtle", rowRing)}
            >
              <th scope="row" className="text-left">
                <Stretch href={links.folder(part.folder)} className="flex min-w-0">
                  <Path path={part.folder} strong />
                </Stretch>
              </th>
              <td className="text-right type-small-13 text-secondary max-lg:hidden">
                {grouped(part.lines)}
              </td>
              <td className="text-right type-small-13 text-secondary max-lg:hidden">
                {grouped(part.commits)}
              </td>
              <td className="pl-4">
                <span className="flex">
                  <Shares part={part} you={subject.you} next={part.next?.person.id === readerId} />
                </span>
              </td>
              <td className="text-right type-body-14 text-primary">
                {Math.round(part.share * 100)}%
              </td>
              <td className="relative pl-4">
                {part.next ? (
                  <span className="flex items-center gap-2">
                    <span className="min-w-0 flex-1">
                      <Person
                        name={part.next.person.name}
                        login={part.next.person.login}
                        who={part.next.person.id === readerId ? "you" : "somebody"}
                        size={20}
                        href={links.person(part.next.person.id)}
                      />
                    </span>
                    <span className="type-body-14 text-primary">
                      {Math.round(part.next.share * 100)}%
                    </span>
                  </span>
                ) : (
                  <span className="type-body-14 text-tertiary">Nobody else Active</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="flex flex-col gap-4 sm:hidden">
        {phone.map(({ part }) => {
          const mine = part.next?.person.id === readerId;
          return (
            <li
              key={part.folder}
              className={cx("relative flex flex-col gap-1.5 rounded-sm", rowRing)}
            >
              <div className="flex items-baseline gap-2">
                <Stretch
                  href={links.folder(part.folder)}
                  className="min-w-0 flex-1 type-body-16 text-primary"
                >
                  <span dir="rtl" className="block truncate text-left">
                    <bdi>{part.folder}</bdi>
                  </span>
                </Stretch>
                <span className="type-body-14 text-secondary">
                  {who} {Math.round(part.share * 100)}%
                </span>
                {part.next && (
                  <span className={cx("type-body-14-medium", mine ? "text-you" : "text-primary")}>
                    {mine ? "You" : firstName(part.next.person.name)}{" "}
                    {Math.round(part.next.share * 100)}%
                  </span>
                )}
              </div>
              <Shares part={part} you={subject.you} next={mine} phone />
            </li>
          );
        })}
      </ul>
      {!showAll && parts.parts.length > PHONE_PARTS && (
        <Pressable
          onClick={onShowAll}
          className={cx(
            "flex min-h-11 cursor-pointer items-center gap-1 type-body-16-medium text-primary sm:hidden",
            ringInside,
          )}
        >
          All {parts.parts.length}
          <ChevronRight size={16} className="text-tertiary" aria-hidden />
        </Pressable>
      )}
    </section>
  );
}

/** One person in a repository: what they look after, who knows it next, their weeks, their reviews and who reads their work. */
export function PersonView(props: PersonViewProps) {
  const subject: Subject = { name: props.parts.person.name, you: props.you };
  return (
    <div className="flex flex-col border-b border-line-default lg:grid lg:grid-cols-[316px_minmax(0,1fr)]">
      <div className="max-lg:contents lg:flex lg:flex-col lg:gap-6 lg:border-r lg:border-line-default lg:pb-6">
        <Head {...props} />
        <Facts {...props} />
        <Reviewed {...props} />
        <MergedLast {...props} />
        {props.worksWith}
      </div>
      <div className="max-lg:contents lg:flex lg:flex-col">
        <PartsLand {...props} subject={subject} />
        <Year {...props} subject={subject} />
      </div>
      <Without {...props} subject={subject} />
    </div>
  );
}
