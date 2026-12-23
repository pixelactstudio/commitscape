import { useState, type ReactNode } from "react";
import { SwitchHorizontal01, ChevronDown, ChevronRight } from "@untitledui/icons";
import { Avatar } from "../ds/Avatar";
import { Button } from "../ds/Button";
import { cx, ringInside } from "../ds/cx";
import { Fact } from "../ds/Fact";
import { PaneHeader } from "../ds/PaneHeader";
import { Path } from "../ds/Path";
import { Person } from "../ds/Person";
import { Prose } from "../code/Prose";
import { grouped, many } from "../format";
import { EntityLink, PersonLink } from "../entityLink";
import * as to from "../to";
import { BuildUp } from "./BuildUp";
import { leadOf } from "./description";
import { BUILD_KINDS, BUILD_TONES, type NoteGroup } from "./model";

export type ReleasePerson = {
  id: number;
  name: string;
  login: string | null;
  commits: number;
  you: boolean;
};

export type ReleaseViewProps = {
  tag: string;
  title: string;
  released: string;
  compare: { base: string; href: string } | null;
  commits: number;
  days: number | null;
  rows: readonly (readonly number[])[];
  from: number | null;
  to: number;
  fromWords: string;
  toWords: string;
  kinds: readonly number[];
  sha: string | null;
  onTrunk: string | null;
  before: { tag: string; date: string } | null;
  yours: number;
  breaking: number;
  description?: string | null;
  groups: readonly NoteGroup[];
  empty: string;
  left: number;
  people: readonly ReleasePerson[];
  firsts: readonly { id: number; name: string; login: string | null; pull: number | null }[];
  folders: readonly { name: string; commits: number }[];
  copy?: ReactNode;
  share?: ReactNode;
};

const PEOPLE_SHOWN = 7;
const PEOPLE_ON_PHONE = 5;
const NOTES_SHOWN = [5, 4, 2];
const NOTES_ON_PHONE = [3, 2, 2];
const FIRST_WORDS: Record<string, string> = { New: "Feature", Fixed: "Fix", Faster: "Speed" };

/** One release as a document: what it was, what went into it, who made it and where it changed. */
export function ReleaseView(p: ReleaseViewProps) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [everyone, setEveryone] = useState(false);
  const grow = (title: string) => setOpen((o) => new Set(o).add(title));
  const span =
    p.days === null
      ? many(p.commits, "commit", "commits")
      : `${many(p.commits, "commit", "commits")} in ${many(p.days, "day", "days")}`;
  const summary = `${p.released}. ${span}${p.yours > 0 ? `, ${grouped(p.yours)} of them yours` : ""}.`;
  const legend = (size: "desktop" | "phone") => (
    <ul className={cx("flex flex-col", size === "phone" ? "gap-2" : "gap-1.5")}>
      {BUILD_KINDS.map((k, i) => (
        <li
          key={k}
          className={cx(
            "flex items-center gap-2",
            size === "phone" ? "h-6 gap-2.5" : "type-small-13",
          )}
        >
          <span
            aria-hidden
            className={cx(
              "shrink-0 rounded-[2px]",
              size === "phone" ? "size-3" : "size-2",
              BUILD_TONES[i],
            )}
          />
          <span
            className={cx(
              "min-w-0 flex-1",
              size === "phone" ? "type-body-16 text-primary" : "text-secondary",
            )}
          >
            {k}
          </span>
          <span className={cx("text-primary", size === "phone" && "type-body-16")}>
            {grouped(p.kinds[i] ?? 0)}
          </span>
        </li>
      ))}
    </ul>
  );
  const you = p.people.find((x) => x.you);
  const listed = everyone
    ? p.people
    : p.people
        .slice(0, PEOPLE_SHOWN)
        .concat(you && p.people.indexOf(you) >= PEOPLE_SHOWN ? [you] : []);
  const hidden = p.people.filter((x) => !listed.includes(x));
  const kindOf = (pull: number) => {
    const title = p.groups.find((g) => g.items.some((i) => i.pull === pull))?.title;
    return title === undefined ? "" : `${FIRST_WORDS[title] ?? title}, `;
  };
  return (
    <div className="@container flex min-h-full w-full flex-col">
      <div className="flex flex-col gap-3.5 px-4 pt-3 pb-5 sm:hidden">
        <h2 className="type-title-28 text-primary">{p.tag}</h2>
        <p className="type-heading-20 text-primary">{p.title}</p>
        <p className="type-body-16 text-secondary">{summary}</p>
        {(p.copy || p.share) && (
          <div className="flex items-center gap-2 pt-0.5 [&_button]:min-h-11 [&>*:first-child]:flex-1 [&>*:first-child_button]:w-full">
            {p.copy && <div>{p.copy}</div>}
            {p.share && <div>{p.share}</div>}
          </div>
        )}
      </div>
      <div className="flex flex-col @5xl:flex-row">
        <aside
          aria-label="In figures"
          className="flex shrink-0 flex-col gap-6 px-6 pt-8 pb-6 max-sm:hidden @5xl:w-79 @5xl:border-r @5xl:border-line-default @max-5xl:border-b @max-5xl:border-line-default"
        >
          <div className="flex flex-col gap-1">
            <h2 className="type-title-36 break-words text-primary">{p.tag}</h2>
            <p className="type-body-14 text-secondary">{p.released}</p>
          </div>
          {p.compare && (
            <div>
              <Button icon={SwitchHorizontal01} href={p.compare.href}>
                Compare with {p.compare.base}
              </Button>
            </div>
          )}
          <hr className="m-0 border-t border-line-default" />
          <div className="flex flex-col gap-3.5">
            <h3 className="type-heading-16 text-primary">{span}</h3>
            <BuildUp rows={p.rows} from={p.from} to={p.to} />
            {legend("desktop")}
          </div>
          <hr className="m-0 border-t border-line-default" />
          <dl className="flex flex-col gap-4">
            <Fact
              name="Tag"
              value={p.sha ? `${p.tag} at ${p.sha.slice(0, 7)}` : p.tag}
              detail={p.onTrunk === null ? undefined : `On ${p.onTrunk}`}
            />
            {p.before && <Fact name="Before it" value={p.before.tag} detail={p.before.date} />}
            {p.yours > 0 && (
              <Fact
                name="Yours"
                value={many(p.yours, "commit", "commits")}
                detail={`${Math.max(1, Math.round((p.yours * 100) / Math.max(1, p.commits)))}% of it`}
              />
            )}
            <Fact
              name="Breaking"
              value={
                p.breaking === 0
                  ? "No commit says so"
                  : `${many(p.breaking, "commit says", "commits say")} so`
              }
              detail="Read from the commit messages"
            />
          </dl>
        </aside>
        <article className="flex min-w-0 flex-1 flex-col gap-9 px-12 pt-8 pb-10 max-sm:gap-0 max-sm:p-0">
          <div className="flex flex-col gap-2.5 max-sm:hidden">
            <h2 className="type-title-28 text-primary">{p.title}</h2>
            {p.description && <Description key={p.tag} text={p.description} />}
          </div>
          {p.groups.length === 0 && (
            <p className="type-body-14 text-secondary max-sm:border-t max-sm:border-line-default max-sm:px-4 max-sm:py-6">
              {p.empty}
            </p>
          )}
          {p.groups.map((g, n) => {
            const shown = open.has(g.title) ? g.items : g.items.slice(0, NOTES_SHOWN[n] ?? 2);
            const rest = g.items.length - shown.length;
            const onPhone = open.has(g.title) ? g.items.length : (NOTES_ON_PHONE[n] ?? 2);
            const restOnPhone = Math.max(0, g.items.length - onPhone);
            const more = (count: number) => {
              if (g.title === "New") return many(count, "more feature", "more features");
              if (g.title === "Fixed") return many(count, "more fix", "more fixes");
              return `${grouped(count)} more`;
            };
            return (
              <section
                key={g.title}
                aria-label={g.title}
                className="flex flex-col gap-4 max-sm:border-t max-sm:border-line-default max-sm:px-4 max-sm:py-6"
              >
                <h3 className="flex flex-wrap items-baseline gap-2 type-heading-20 text-primary max-sm:flex-col max-sm:gap-1">
                  {g.title}
                  <span className="type-body-14 text-tertiary">
                    {g.count}
                    {n === 0 && p.breaking === 0 && (
                      <span className="sm:hidden">. No commit says that it breaks something.</span>
                    )}
                  </span>
                </h3>
                <ul className="flex flex-col gap-4">
                  {shown.map((i, at) => (
                    <li
                      key={at}
                      className={cx("flex flex-col gap-0.5", at >= onPhone && "max-sm:hidden")}
                    >
                      <span className="type-body-14-medium text-primary max-sm:type-body-16">
                        {i.title}
                      </span>
                      {i.words && (
                        <span className="type-body-14 text-pretty text-secondary max-sm:type-body-16">
                          {i.words}
                        </span>
                      )}
                      {(i.pull !== null || i.by) && (
                        <span className="type-small-13 text-tertiary">
                          {i.pull !== null && (
                            <EntityLink to={to.pull(i.pull)}>#{i.pull}</EntityLink>
                          )}
                          {i.by ? ` by ${i.by}` : ""}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
                {restOnPhone > 0 && (
                  <button
                    type="button"
                    onClick={() => grow(g.title)}
                    className={cx(
                      rest === 0 && "sm:hidden",
                      "flex min-h-5 cursor-pointer items-center gap-1 self-start rounded-sm type-body-14 text-primary max-sm:min-h-12 max-sm:type-body-16-medium",
                      ringInside,
                    )}
                  >
                    <span className="max-sm:hidden">{more(rest)}</span>
                    <span className="sm:hidden">{more(restOnPhone)}</span>
                    <ChevronDown size={16} className="text-tertiary max-sm:hidden" aria-hidden />
                    <ChevronRight size={18} className="text-tertiary sm:hidden" aria-hidden />
                  </button>
                )}
              </section>
            );
          })}
          {p.left > 0 && (
            <p className="type-small-13 text-tertiary max-sm:px-4 max-sm:pb-4">
              {many(p.left, "more commit is", "more commits are")} left out past the notes’ cap.
            </p>
          )}
        </article>
        <aside
          aria-label="Who made it"
          className="flex shrink-0 flex-col gap-3.5 px-6 pt-8 pb-6 max-sm:hidden @5xl:w-75 @5xl:border-l @5xl:border-line-default @max-5xl:border-t @max-5xl:border-line-default"
        >
          <PaneHeader
            title={
              p.people.length === 0
                ? "Only bots made it"
                : `${many(p.people.length, "person", "people")} made it`
            }
          />
          <ul className="flex flex-col gap-3.5">
            {listed.map((x) => (
              <PersonRow key={x.id} person={x} size={24} />
            ))}
          </ul>
          {hidden.length > 0 && (
            <button
              type="button"
              onClick={() => setEveryone(true)}
              className={cx("flex h-6 cursor-pointer items-center gap-3 rounded-sm", ringInside)}
            >
              <span className="flex -space-x-1.5">
                {hidden.slice(0, 4).map((x) => (
                  <Avatar
                    key={x.id}
                    login={x.login}
                    name={x.name}
                    size={24}
                    className="ring-2 ring-surface-sheet"
                  />
                ))}
              </span>
              <span className="min-w-0 flex-1 text-left type-body-14 text-primary">
                {many(hidden.length, "other", "others")}
              </span>
              <span className="type-body-14 text-primary">
                {grouped(hidden.reduce((n, x) => n + x.commits, 0))}
              </span>
            </button>
          )}
          {p.firsts.length > 0 && (
            <>
              <hr className="m-0 border-t border-line-default" />
              <h3 className="type-heading-16 text-primary">
                {p.firsts.length === 1
                  ? "First commit"
                  : `${grouped(p.firsts.length)} first commits`}
              </h3>
              <ul className="flex flex-col gap-3">
                {p.firsts.slice(0, 4).map((x) => (
                  <li key={x.id} className="flex items-center gap-3">
                    <Avatar login={x.login} name={x.name} size={24} />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate type-body-14 text-primary">
                        <PersonLink id={x.id}>{x.name}</PersonLink>
                      </span>
                      {x.pull !== null && (
                        <span className="type-small-13 text-tertiary">
                          {kindOf(x.pull)}
                          <EntityLink to={to.pull(x.pull)}>#{x.pull}</EntityLink>
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
              {p.firsts.length > 4 && (
                <p className="type-small-13 text-tertiary">
                  and {grouped(p.firsts.length - 4)} more
                </p>
              )}
            </>
          )}
          {p.folders.length > 0 && (
            <>
              <hr className="m-0 border-t border-line-default" />
              <h3 className="type-heading-16 text-primary">Where it changed most</h3>
              <ul className="flex flex-col gap-3.5">
                {p.folders.map((f) => (
                  <li key={f.name} className="flex flex-col gap-1.5">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 flex-1 truncate type-body-14 text-primary">
                        {f.name === "the root" ? (
                          f.name
                        ) : (
                          <EntityLink to={to.folder(`${f.name}/`)}>
                            <Path path={f.name} />
                          </EntityLink>
                        )}
                      </span>
                      <span className="shrink-0 type-small-13 whitespace-nowrap text-secondary">
                        {many(f.commits, "commit", "commits")}
                      </span>
                    </span>
                    <span aria-hidden className="h-1 w-full rounded-[2px] bg-data-track">
                      <span
                        className="block h-full rounded-[2px] bg-data-amount-4"
                        style={{
                          width: `${(f.commits * 100) / Math.max(1, p.folders[0]?.commits ?? 1)}%`,
                        }}
                      />
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </aside>
      </div>
      <div className="flex flex-col sm:hidden">
        <section className="flex flex-col gap-4 border-t border-line-default px-4 py-6">
          <PaneHeader
            title="How it was built up"
            note={`Commits a day from ${p.fromWords} to ${p.toWords}, by kind.`}
          />
          <BuildUp rows={p.rows} from={p.from} to={p.to} height={112} />
          {legend("phone")}
        </section>
        <section className="flex flex-col gap-3.5 border-t border-line-default px-4 py-6">
          <PaneHeader
            title={
              p.people.length === 0
                ? "Only bots made it"
                : `${many(p.people.length, "person", "people")} made it`
            }
          />
          <ul className="flex flex-col gap-3.5">
            {(everyone ? p.people : p.people.slice(0, PEOPLE_ON_PHONE)).map((x) => (
              <PersonRow key={x.id} person={x} size={32} />
            ))}
          </ul>
          {!everyone && p.people.length > PEOPLE_ON_PHONE && (
            <button
              type="button"
              onClick={() => setEveryone(true)}
              className={cx(
                "flex min-h-12 cursor-pointer items-center gap-1.5 self-start rounded-sm type-body-16-medium text-primary",
                ringInside,
              )}
            >
              The other {grouped(p.people.length - PEOPLE_ON_PHONE)}
              <ChevronRight size={18} className="text-tertiary" aria-hidden />
            </button>
          )}
        </section>
      </div>
    </div>
  );
}

function Description({ text }: { text: string }) {
  const [whole, setWhole] = useState(false);
  const { lead, more } = leadOf(text);
  if (!lead && !more) return null;
  return (
    <>
      {(whole || lead) && <Prose text={whole ? text : lead} />}
      {more && (
        <button
          type="button"
          aria-expanded={whole}
          onClick={() => setWhole(!whole)}
          className={cx(
            "flex min-h-5 cursor-pointer items-center gap-1 self-start rounded-sm type-body-14 text-primary",
            ringInside,
          )}
        >
          {whole ? "Show less of the description" : "Read the whole description"}
          <ChevronDown
            size={16}
            className={cx("text-tertiary", whole && "rotate-180")}
            aria-hidden
          />
        </button>
      )}
    </>
  );
}

function PersonRow({ person: x, size }: { person: ReleasePerson; size: 24 | 32 }) {
  return (
    <li className="flex items-center gap-3">
      <span className="min-w-0 flex-1">
        <PersonLink id={x.id}>
          <Person name={x.name} login={x.login} who={x.you ? "you" : "somebody"} size={size} />
        </PersonLink>
      </span>
      <span className="type-body-14 text-primary">{grouped(x.commits)}</span>
    </li>
  );
}
