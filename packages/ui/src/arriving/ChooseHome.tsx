import { useState } from "react";
import { ArrowUpRight, ChevronDown, Lock01 } from "@untitledui/icons";
import { Logo } from "../components/Logo";
import { SmallHill } from "../drawings/SmallHill";
import { Avatar } from "../ds/Avatar";
import { Button } from "../ds/Button";
import { Checkbox } from "../ds/Checkbox";
import { cx, ringInside } from "../ds/cx";
import { Pressable } from "../ds/Pressable";
import { RepositoryTile } from "../ds/RepositoryTile";
import { grouped } from "../format";
import { choiceGroups, shownChoices, type Choosable } from "./chooseGroups";

const FIRST_SHOWN = 9;

const weeksOf = (days: number[]) =>
  Array.from({ length: 52 }, (_, i) =>
    days
      .slice(days.length - (52 - i) * 7, days.length - (51 - i) * 7 || undefined)
      .reduce((a, b) => a + b, 0),
  );

function detailOf(r: Choosable, short: boolean): string {
  if (r.commits === null || r.yourCommits === null)
    return r.state === "ready" ? "No commits in 12 months" : "Not read yet";
  if (r.commits === 0) return "No commits in 12 months";
  if (r.yourCommits === r.commits)
    return short ? `${grouped(r.commits)} commits, only you` : "Only you";
  const words = `${grouped(r.yourCommits)} of ${grouped(r.commits)} commits`;
  return short ? words : `${words} are yours`;
}

function stateOf(r: Choosable, short: boolean): string {
  switch (r.state) {
    case "ready":
      return "Ready";
    case "reading":
      return r.progress === null ? "Being read" : `Reading, ${r.progress}%`;
    case "queued":
      return "Waiting its turn";
    case "failed":
      return "Could not be read";
    default:
      return short ? "First read" : "Needs a first read";
  }
}

function Row({
  r,
  checked,
  onChange,
}: {
  r: Choosable;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const only = r.commits !== null && r.commits > 0 && r.commits === r.yourCommits;
  return (
    <li className="flex min-h-16 items-center gap-4 border-t border-line-subtle px-4 py-3 lg:h-16 lg:px-6 lg:py-0">
      <Checkbox
        checked={checked}
        onChange={onChange}
        label={`Follow ${r.owner}/${r.name}`}
        hideLabel
        className="shrink-0"
      />
      <RepositoryTile weeks={r.days ? weeksOf(r.days) : null} size={36} className="lg:size-7" />
      <span className="flex min-w-0 flex-1 flex-col lg:w-50 lg:flex-none">
        <span className="truncate type-body-16 text-primary lg:type-body-14-medium">{r.name}</span>
        <span className="truncate type-body-14 text-secondary lg:hidden">{detailOf(r, true)}</span>
        <span className="truncate type-small-13 text-secondary max-lg:hidden">
          {detailOf(r, false)}
        </span>
      </span>
      <span className="flex-1 max-lg:hidden" />
      <span className="w-75 shrink-0 max-lg:hidden" aria-hidden={!r.days || r.commits === 0}>
        {r.commits === 0 ? null : r.days ? (
          <SmallHill
            days={r.days}
            mine={r.yours ?? undefined}
            you={only}
            height={40}
            width={300}
            label={`${r.name}: commits a day in 12 months, yours in blue`}
            still
          />
        ) : (
          <svg width="300" height="40" className="block" aria-hidden>
            <path
              d="M0 32.5H300"
              className="stroke-line-control"
              strokeWidth="1.25"
              strokeDasharray="3 5"
            />
          </svg>
        )}
      </span>
      <span
        className={cx(
          "shrink-0 text-right type-small-13 lg:w-28",
          r.state === "ready" ? "text-primary lg:text-secondary" : "text-tertiary lg:text-primary",
        )}
      >
        <span className="lg:hidden">{stateOf(r, true)}</span>
        <span className="max-lg:hidden">{stateOf(r, false)}</span>
      </span>
    </li>
  );
}

/** Choosing the repositories Home follows: each with a year of its commits, yours in blue. */
export function ChooseHome({
  name,
  login,
  repositories,
  install,
  saving = false,
  error,
  onFollow,
  onLater,
}: {
  name: string;
  login: string | null;
  repositories: Choosable[];
  install?: string | null | undefined;
  saving?: boolean;
  error?: string | null | undefined;
  onFollow: (chosen: Set<string>) => void;
  onLater: () => void;
}) {
  const [chosen, setChosen] = useState(
    () => new Set(repositories.filter((r) => r.followed).map((r) => r.id)),
  );
  const [all, setAll] = useState(false);
  const groups = choiceGroups(repositories, login);
  const listed = groups.reduce((n, g) => n + g.repositories.length, 0);
  const { groups: shown, hidden } = shownChoices(groups, chosen, all ? listed : FIRST_SHOWN);
  const count = chosen.size;
  const action =
    count === 0
      ? "Follow none of them"
      : `Follow ${count} ${count === 1 ? "repository" : "repositories"}`;
  const toggle = (id: string, on: boolean) =>
    setChosen((before) => {
      const next = new Set(before);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const lastAccount = shown.reduce((at, g, i) => (g.kind === "account" ? i : at), -1);
  const lock = install ? (
    <div className="flex min-h-16 items-center gap-4 border-t border-line-subtle bg-surface-sunken px-4 py-3 lg:px-6">
      <span className="flex w-4 shrink-0 justify-center">
        <Lock01 size={16} className="text-tertiary" aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="type-body-16 text-primary lg:type-body-14-medium">
          Private ones are not here
        </span>
        <span className="type-body-14 text-secondary max-lg:hidden lg:type-small-13">
          You decide on GitHub which of them commitscape may read.
        </span>
        <span className="type-body-14 text-secondary lg:hidden">You choose them on GitHub.</span>
      </span>
      <Button size="xs" href={install} trailing={ArrowUpRight} className="max-lg:hidden">
        Choose on GitHub
      </Button>
      <Pressable
        href={install}
        aria-label="Choose on GitHub"
        className={cx(
          "grid size-11 shrink-0 place-items-center text-tertiary lg:hidden",
          ringInside,
        )}
      >
        <ArrowUpRight size={16} aria-hidden />
      </Pressable>
    </div>
  ) : null;
  return (
    <div className="flex min-h-dvh flex-col bg-surface-canvas max-lg:bg-surface-sheet">
      <header className="flex h-15 shrink-0 items-center gap-2.5 px-4 lg:h-18 lg:px-16">
        <span className="flex items-center gap-2.5 type-heading-16 text-primary">
          <Logo size={24} />
          commitscape
        </span>
        <span className="flex-1" />
        <span className="type-body-14 text-primary max-lg:sr-only">{name}</span>
        <Avatar login={login} name={name} size={28} />
      </header>
      <div className="flex flex-1 flex-col pb-20 lg:flex-row lg:items-start lg:gap-16 lg:px-16 lg:pt-10 lg:pb-16">
        <div className="flex flex-col gap-3 px-4 pt-3 pb-4 lg:w-92 lg:shrink-0 lg:gap-7 lg:p-0">
          <div className="flex flex-col gap-2 lg:gap-3">
            <h1 tabIndex={-1} className="type-title-28 text-primary lg:type-title-36">
              What should Home follow?
            </h1>
            <p className="type-body-16 text-secondary lg:type-body-16">
              These are the repositories you work in or have opened. Home tells you what waits for
              you in the ones you choose.
            </p>
          </div>
          <div className="flex gap-3 max-lg:hidden">
            <Button
              variant="primary"
              size="lg"
              loading={saving}
              onClick={() => onFollow(chosen)}
              disabled={listed === 0}
            >
              {action}
            </Button>
            <Button variant="tertiary" size="lg" onClick={onLater}>
              Later
            </Button>
          </div>
          {error && (
            <p role="alert" className="type-body-14 text-act">
              {error}
            </p>
          )}
          <p className="type-body-14 text-tertiary max-lg:hidden">
            You can change this at any time under Repositories. Any other public one can be opened
            without following it.
          </p>
        </div>
        <div className="flex min-w-0 max-w-220 flex-1 flex-col overflow-hidden border-line-default lg:rounded-xl lg:border lg:bg-surface-sheet">
          {listed === 0 && (
            <div className="flex flex-col items-start gap-3 border-t border-line-default p-6">
              <h2 className="type-heading-16 text-primary">No repository yet</h2>
              <p className="type-body-14 text-secondary">
                Add the GitHub App to a repository, or open a public one, and it stands here.
              </p>
              {install && (
                <Button href={install} trailing={ArrowUpRight}>
                  Choose on GitHub
                </Button>
              )}
            </div>
          )}
          {shown.map((group, i) => (
            <section
              key={group.key}
              aria-labelledby={`choose-${group.key}`}
              className="border-t border-line-default first:border-t-0 max-lg:first:border-t"
            >
              <div className="flex h-13 items-center gap-2.5 px-4 max-lg:bg-surface-sunken lg:h-14 lg:px-6">
                <h2 id={`choose-${group.key}`} className="type-heading-16 text-primary">
                  {group.title}
                </h2>
                <span className="truncate type-body-14 text-secondary">{group.note}</span>
              </div>
              <ul className="list-none">
                {group.repositories.map((r) => (
                  <Row
                    key={r.id}
                    r={r}
                    checked={chosen.has(r.id)}
                    onChange={(on) => toggle(r.id, on)}
                  />
                ))}
              </ul>
              {i === lastAccount && lock}
            </section>
          ))}
          {lastAccount === -1 && listed > 0 && lock}
          {hidden > 0 && (
            <button
              type="button"
              onClick={() => setAll(true)}
              className={cx(
                "flex h-13 cursor-pointer items-center gap-1 border-t border-line-subtle px-4 type-body-14 text-primary hov:bg-surface-hover lg:px-6",
                ringInside,
              )}
            >
              Show the other {hidden}
              <ChevronDown size={16} className="text-tertiary" aria-hidden />
            </button>
          )}
        </div>
      </div>
      <div className="fixed inset-x-0 bottom-0 flex gap-2 border-t border-line-default bg-surface-sheet p-3 lg:hidden">
        <Button variant="tertiary" size="lg" onClick={onLater}>
          Later
        </Button>
        <div className="min-w-0 flex-1">
          <Button
            variant="primary"
            size="lg"
            full
            loading={saving}
            onClick={() => onFollow(chosen)}
            disabled={listed === 0}
          >
            {action}
          </Button>
        </div>
      </div>
    </div>
  );
}
