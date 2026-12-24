import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  Building07,
  Check,
  ChevronRight,
  Eye,
  Plus,
  Terminal,
  User01,
} from "@untitledui/icons";
import { COPY_WORDS, type MyCopy, type PersonDays, type PrivateShow } from "@commitscape/data";
import { Avatar } from "../ds/Avatar";
import { Button } from "../ds/Button";
import { cx, ringInside } from "../ds/cx";
import { Menu } from "../ds/Menu";
import { Modal } from "../ds/Modal";
import { Notice } from "../ds/Notice";
import { Option } from "../ds/Option";
import { RepositoryTile } from "../ds/RepositoryTile";
import { SkeletonRow } from "../ds/SkeletonRow";
import { Switch } from "../ds/Switch";
import { WindowButton } from "../ds/WindowButton";
import { Rings } from "../drawings/Rings";
import { weeksOfDays } from "./repositories";
import { repositoriesOf, ringOf, totalOf } from "./seen";
import { dateWords, inSentence, whenWords } from "./words";

const SETTINGS_SECTIONS = [
  ["privacy", "What others see"],
  ["reading", "How it opens"],
  ["email", "Mail"],
  ["repositories", "What we may read"],
  ["command-line", "Command line and tools"],
  ["shared-links", "Links you made"],
  ["account", "Your account"],
] as const;

const READING_LINE = 120;

/** The section being read: the last whose top has passed under the bar; at the end of the page, the one the address names when it cannot rise that far. */
function useCurrentSection() {
  const [current, setCurrent] = useState<string>(SETTINGS_SECTIONS[0][0]);
  useEffect(() => {
    const read = () => {
      const placed = SETTINGS_SECTIONS.flatMap(([id]) => {
        const box = document.getElementById(id)?.getBoundingClientRect();
        return box ? [{ id: id as string, box }] : [];
      });
      const last = placed.at(-1);
      if (!last) return;
      const passed = placed.filter((s) => s.box.top <= READING_LINE).at(-1);
      const end = placed[0]!.box.top < 0 && last.box.bottom <= window.innerHeight + 1;
      const named = placed.find(
        (s) => s.id === window.location.hash.slice(1) && s.box.top > READING_LINE,
      );
      setCurrent(end ? (named ?? last).id : (passed ?? placed[0]!).id);
    };
    read();
    const on = { capture: true, passive: true };
    window.addEventListener("scroll", read, on);
    window.addEventListener("hashchange", read);
    return () => {
      window.removeEventListener("scroll", read, on);
      window.removeEventListener("hashchange", read);
    };
  }, []);
  return current;
}

/** The Settings page: where to go on the left, staying in view, and every setting down the right. */
export function SettingsLayout({ saved, children }: { saved: boolean; children: ReactNode }) {
  const current = useCurrentSection();
  return (
    <div className="@container flex min-w-0">
      <nav
        aria-label="Settings"
        className="sticky top-13 flex w-53 shrink-0 flex-col gap-0.5 self-start px-3 pt-6 pb-3 @max-4xl:hidden"
      >
        {SETTINGS_SECTIONS.map(([id, label]) => (
          <a
            key={id}
            href={`#${id}`}
            aria-current={current === id ? "location" : undefined}
            className={cx(
              "flex h-8 items-center rounded-md px-2.5 type-body-14 text-secondary no-underline hov:text-primary",
              "aria-[current]:bg-surface-selected aria-[current]:type-body-14-medium aria-[current]:text-primary",
              ringInside,
            )}
          >
            {label}
          </a>
        ))}
      </nav>
      <div className="flex min-w-0 flex-1 flex-col border-l border-line-default @max-4xl:border-l-0">
        {children}
      </div>
      <p role="status" className="sr-only">
        {saved ? "Saved" : ""}
      </p>
    </div>
  );
}

/** One group of settings: its name and what it is about, then its lines. */
export function SettingsSection({
  id,
  title,
  note,
  children,
}: {
  id: string;
  title: string;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="flex scroll-mt-14 gap-8 border-t border-line-default px-6 pt-7 pb-4 @max-2xl:flex-col @max-2xl:gap-3 max-sm:px-4 max-sm:pt-5"
    >
      <div className="flex w-55 shrink-0 flex-col gap-1 @max-2xl:w-full">
        <h2 id={`${id}-title`} className="type-heading-16 text-primary max-sm:type-heading-20">
          {title}
        </h2>
        {note && <p className="type-small-13 text-secondary">{note}</p>}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
    </section>
  );
}

/** One setting: what it is, why, and the control at the end of the line. */
export function SettingsLine({
  title,
  note,
  saved = false,
  icon,
  children,
}: {
  title: ReactNode;
  note?: ReactNode;
  saved?: boolean;
  icon?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-h-13 items-center gap-4 border-t border-line-subtle py-3 max-sm:gap-3">
      {icon && <span className="flex shrink-0 text-tertiary">{icon}</span>}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="type-body-14 text-primary">{title}</span>
        {note && <span className="type-small-13 text-secondary">{note}</span>}
      </div>
      {saved && (
        <span aria-hidden className="flex items-center gap-1.5 type-small-13 text-secondary">
          <Check size={14} />
          Saved
        </span>
      )}
      {children}
    </div>
  );
}

/** A choice of a few: the given control on a desk, and on a phone the chosen one, which opens a sheet with the others. */
export function SettingsPick<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
  children,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const chosen = options.find((o) => o.value === value)?.label ?? value;
  return (
    <>
      <span className="max-sm:hidden">{children}</span>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`${label}: ${chosen}`}
        disabled={disabled}
        onClick={() => setOpen(true)}
        className={cx(
          "flex min-h-11 cursor-pointer items-center gap-2 rounded-md type-body-16 text-secondary disabled:text-disabled sm:hidden",
          ringInside,
        )}
      >
        {chosen}
        <ChevronRight size={16} aria-hidden />
      </button>
      <Modal open={open} onOpenChange={setOpen} title={label}>
        <fieldset className="flex flex-col gap-2">
          <legend className="sr-only">{label}</legend>
          {options.map((option) => (
            <Option
              key={option.value}
              name={label}
              title={option.label}
              checked={option.value === value}
              onChange={() => {
                onChange(option.value);
                setOpen(false);
              }}
              className="max-w-none"
            />
          ))}
        </fieldset>
      </Modal>
    </>
  );
}

/** A choice behind a button on a desk: the current one is ticked. */
export function SettingsMenu<T extends string>({
  label,
  value,
  options,
  onChange,
  trigger,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  trigger: { kind: "window"; label: string; since?: string } | { kind: "button"; label: string };
}) {
  const [open, setOpen] = useState(false);
  return (
    <Menu
      open={open}
      onOpenChange={setOpen}
      label={label}
      items={options.map((o) => ({
        id: o.value,
        label: o.label,
        icon: o.value === value ? Check : undefined,
        onSelect: () => onChange(o.value),
      }))}
      trigger={
        trigger.kind === "window" ? (
          <WindowButton label={trigger.label} since={trigger.since} />
        ) : (
          <Button size="xs" aria-label={`Change ${label.toLowerCase()}`}>
            {trigger.label}
          </Button>
        )
      }
    />
  );
}

/** One thing to do at the end of a line: a button on a desk, a chevron to press on a phone. */
export function SettingsAction({
  label,
  name = label,
  quiet = false,
  loading = false,
  onClick,
}: {
  label: string;
  name?: string;
  /** Only the chevron on a phone, where the line already says what it does. */
  quiet?: boolean;
  loading?: boolean;
  onClick: () => void;
}) {
  return (
    <>
      <Button size="xs" onClick={onClick} loading={loading} className="max-sm:hidden">
        {label}
      </Button>
      <button
        type="button"
        aria-label={name}
        disabled={loading}
        onClick={onClick}
        className={cx(
          "flex min-h-11 min-w-11 cursor-pointer items-center justify-end gap-2 rounded-md type-body-16 text-secondary disabled:text-disabled sm:hidden",
          ringInside,
        )}
      >
        {!quiet && label}
        <ChevronRight size={16} aria-hidden />
      </button>
    </>
  );
}

const SHOWS: { value: PrivateShow; title: string; reason: string }[] = [
  { value: "hidden", title: "Leave it out", reason: "Nobody learns that it exists." },
  { value: "counts", title: "Count it", reason: "The number, without names and titles." },
  {
    value: "named",
    title: "Name it",
    reason: "Repositories by name, never a title, and only for people who could open them anyway.",
  },
];

export type PrivacyChoice = "versus" | "listed" | "showLocation" | "hidden";

/** What others see of a person, with the page as they see it beside it. */
export function SettingsPrivacy({
  show,
  onShow,
  values,
  onChoice,
  saved,
  preview,
  error,
}: {
  show: PrivateShow;
  onShow: (show: PrivateShow) => void;
  values: Record<PrivacyChoice, boolean>;
  onChoice: (key: PrivacyChoice, value: boolean) => void;
  saved: string | null;
  preview: ReactNode;
  error?: string | null;
}) {
  const [looking, setLooking] = useState(false);
  const lines: [PrivacyChoice, string, string, boolean][] = [
    ["versus", "Take part in Versus", "Anybody signed in can put their year beside yours.", false],
    [
      "listed",
      "Stand in lists of people",
      "Your place in a repository, by commits and by reviews.",
      false,
    ],
    ["showLocation", "Say where you live", "As your page on GitHub says it.", false],
    [
      "hidden",
      "Stay out altogether",
      "Your profile is hidden from others, and you are in no Versus and no Standings.",
      true,
    ],
  ];
  return (
    <section id="privacy" aria-labelledby="privacy-title" className="flex scroll-mt-14">
      <div className="flex min-w-0 flex-1 flex-col gap-5 px-6 pt-7 pb-6 max-sm:px-4 max-sm:pt-4">
        <div className="flex flex-col gap-1">
          <h2 id="privacy-title" className="type-title-28 text-balance text-primary">
            What others see of you
          </h2>
          <p className="type-body-14 text-secondary">
            Your profile and your Cards follow this at once.
          </p>
        </div>
        {error && <Notice kind="failed">{error}</Notice>}
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 type-body-14-medium text-primary">Private work</legend>
          {SHOWS.map((option) => (
            <Option
              key={option.value}
              name="private-work"
              title={option.title}
              reason={option.reason}
              checked={show === option.value}
              onChange={() => onShow(option.value)}
              className="max-w-none"
            />
          ))}
          {saved === "privateShow" && (
            <span aria-hidden className="flex items-center gap-1.5 type-small-13 text-secondary">
              <Check size={14} />
              Saved
            </span>
          )}
        </fieldset>
        <div className="flex flex-col">
          {lines.map(([key, title, note, harm]) => (
            <SettingsLine key={key} title={title} note={note} saved={saved === key}>
              <Switch
                label={title}
                hideLabel
                checked={values[key]}
                onChange={(next) => onChoice(key, next)}
                disabled={!harm && values.hidden}
              />
            </SettingsLine>
          ))}
        </div>
        <Button full icon={Eye} onClick={() => setLooking(true)} className="@4xl:hidden">
          See your page as others see it
        </Button>
        <Modal open={looking} onOpenChange={setLooking} title="As somebody else sees it now">
          {preview}
        </Modal>
      </div>
      <aside
        aria-label="As somebody else sees it now"
        className="flex w-106 shrink-0 flex-col gap-3.5 border-l border-line-default bg-surface-sunken px-6 py-7 @max-4xl:hidden @max-6xl:w-90"
      >
        <p className="flex items-center gap-2 type-body-14-medium text-primary">
          <Eye size={16} className="text-secondary" aria-hidden />
          As somebody else sees it now
        </p>
        {preview}
      </aside>
    </section>
  );
}

/** The person's page as somebody else sees it, then what they see of themselves. */
export function AsOthersSee({
  name,
  login,
  theirs,
  yours,
  between,
}: {
  name: string;
  login: string;
  theirs: PersonDays | null;
  yours: PersonDays | null;
  between: string | null;
}) {
  if (!theirs)
    return (
      <div className="flex flex-col rounded-lg border border-line-default bg-surface-sheet">
        <SkeletonRow shape="two" />
        <SkeletonRow shape="two" />
        <SkeletonRow shape="two" />
      </div>
    );
  const total = totalOf(theirs);
  const repositories = repositoriesOf(theirs);
  const top = theirs.repositories.slice(0, 4);
  const most = Math.max(1, ...top.map((r) => r.total));
  const ring = ringOf(theirs);
  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-col gap-4 rounded-lg border border-line-default bg-surface-sheet p-5">
        <div className="flex items-center gap-3.5">
          <Avatar name={name} login={login} size={44} />
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate type-heading-16 text-primary">{name}</span>
            <span className="truncate type-small-13 text-secondary">@{login}</span>
          </div>
          {ring.total > 0 && (
            <Rings years={[ring]} size={64} label="Your last 12 months as a ring" />
          )}
        </div>
        <div className="flex flex-col">
          <span className="type-title-28 text-primary tabular-nums">
            {total.toLocaleString("en-US")}
          </span>
          <span className="type-body-14 text-secondary">
            {total === 1 ? "contribution" : "contributions"} in 12 months, in{" "}
            {repositories.toLocaleString("en-US")}{" "}
            {repositories === 1 ? "repository" : "repositories"}
          </span>
        </div>
        {top.length > 0 && (
          <ul className="flex flex-col">
            {top.map((r) => (
              <li
                key={`${r.owner}/${r.name}`}
                className="flex h-8.5 items-center gap-2.5 border-t border-line-subtle"
              >
                <RepositoryTile
                  weeks={weeksOfDays(r.made.map((n, i) => n + (r.reviewed[i] ?? 0)))}
                  size={18}
                />
                <a
                  href={`/gh/${r.owner}/${r.name}`}
                  className="w-26 truncate type-body-14 text-primary no-underline hov:underline"
                >
                  {r.name}
                </a>
                <span aria-hidden className="flex min-w-0 flex-1 items-center">
                  <span
                    className="h-1.5 rounded-[2px] bg-data-amount-4"
                    style={{ width: `${Math.max(1, (100 * r.total) / most)}%` }}
                  />
                </span>
                <span className="w-12 text-right type-small-13 text-secondary tabular-nums">
                  {r.total.toLocaleString("en-US")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {yours && (
        <div className="flex flex-col gap-1.5">
          <p className="type-body-14 text-primary">
            You see {totalOf(yours).toLocaleString("en-US")} in{" "}
            {repositoriesOf(yours).toLocaleString("en-US")}{" "}
            {repositoriesOf(yours) === 1 ? "repository" : "repositories"}.
          </p>
          {between && <p className="type-small-13 text-secondary">{between}</p>}
        </div>
      )}
    </div>
  );
}

export type ReadAccount = {
  account: string;
  own: boolean;
  repositories: number;
  private: number;
  manage: string | null;
};

const readWords = (r: ReadAccount) => {
  const count = `${r.repositories} ${r.repositories === 1 ? "repository" : "repositories"}`;
  return r.private === 0 ? count : `${count}, ${r.private} private`;
};

const OUT = cx(
  "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-line-control px-2.5 type-body-14-medium text-primary no-underline hov:bg-surface-hover max-sm:h-11 max-sm:border-0 max-sm:px-1",
  ringInside,
);

/** The accounts the GitHub App reads for a person, each changed on GitHub. */
export function SettingsReads({
  accounts,
  install,
}: {
  accounts: readonly ReadAccount[];
  install: string | null;
}) {
  return (
    <>
      {accounts.map((r) => (
        <SettingsLine
          key={r.account}
          icon={r.own ? <User01 size={16} aria-hidden /> : <Building07 size={16} aria-hidden />}
          title={r.own ? "Your own" : r.account}
          note={readWords(r)}
        >
          {r.manage && (
            <a href={r.manage} target="_blank" rel="noopener noreferrer" className={OUT}>
              <span className="max-sm:sr-only">Change on GitHub</span>
              <span className="sr-only">, {r.account}</span>
              <ArrowUpRight size={16} aria-hidden />
            </a>
          )}
        </SettingsLine>
      ))}
      {accounts.length === 0 && (
        <SettingsLine
          title="No repository yet"
          note="Install the GitHub App and choose what it may read."
        >
          {install && (
            <a href={install} className={OUT}>
              Install on GitHub
            </a>
          )}
        </SettingsLine>
      )}
    </>
  );
}

export type TokenLine = {
  id: string;
  name: string;
  createdAt: number;
  usedAt: number | null;
};

const madeWords = (t: TokenLine, now: number) => {
  const sameYear =
    new Date(t.createdAt * 1000).getUTCFullYear() === new Date(now * 1000).getUTCFullYear();
  const made = `Made ${sameYear ? "on" : "in"} ${dateWords(t.createdAt, now)}`;
  return t.usedAt === null
    ? `${made}, never used`
    : `${made}, last used ${inSentence(whenWords(t.usedAt, now))}`;
};

/** The person's tokens, each revoked on its own, and the way to make one. */
export function SettingsTokens({
  tokens,
  now,
  revoking,
  onRevoke,
  onMake,
  error,
}: {
  tokens: readonly TokenLine[] | null;
  now: number;
  revoking: string | null;
  onRevoke: (token: TokenLine) => void;
  onMake: () => void;
  error?: string | null;
}) {
  return (
    <>
      {error && <Notice kind="failed">{error}</Notice>}
      {tokens === null && <SkeletonRow shape="two" />}
      {tokens?.map((t) => (
        <SettingsLine
          key={t.id}
          icon={<Terminal size={16} aria-hidden />}
          title={<span className="break-words">{t.name}</span>}
          note={madeWords(t, now)}
        >
          <Button
            size="xs"
            variant="tertiary"
            onClick={() => onRevoke(t)}
            disabled={revoking === t.id}
            aria-label={`Revoke ${t.name}`}
          >
            Revoke
          </Button>
        </SettingsLine>
      ))}
      {tokens?.length === 0 && (
        <p className="border-t border-line-subtle py-3 type-body-14 text-secondary">
          No token yet.
        </p>
      )}
      <div className="border-t border-line-subtle pt-3 pb-2">
        <Button icon={Plus} onClick={onMake} className="max-sm:w-full max-sm:justify-center">
          Make a token
        </Button>
      </div>
    </>
  );
}

/** What the person shared with a link, each deleted on its own. */
export function SettingsCopies({
  copies,
  now,
  deleting,
  onDelete,
  error,
}: {
  copies: readonly MyCopy[] | null;
  now: number;
  deleting: string | null;
  onDelete: (copy: MyCopy) => void;
  error?: string | null;
}) {
  return (
    <>
      {error && <Notice kind="failed">{error}</Notice>}
      {copies === null && !error && <SkeletonRow shape="two" />}
      {copies?.map((c) => (
        <SettingsLine
          key={c.id}
          title={
            c.ended ? (
              c.title
            ) : (
              <a href={c.path} className="break-words text-primary no-underline hov:underline">
                {c.title}
              </a>
            )
          }
          note={`${COPY_WORDS[c.kind]}, ${inSentence(whenWords(c.at, now))}${
            c.ended ? ", opens nothing: no longer public" : ""
          }`}
        >
          <Button
            size="xs"
            variant="tertiary"
            onClick={() => onDelete(c)}
            disabled={deleting === c.id}
            aria-label={`Delete the link to ${c.title}`}
          >
            Delete
          </Button>
        </SettingsLine>
      ))}
      {copies?.length === 0 && (
        <p className="border-t border-line-subtle py-3 type-body-14 text-secondary">
          You have shared nothing with a link.
        </p>
      )}
    </>
  );
}

/** The Settings page before the settings have arrived. */
export function SettingsSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading" className="flex flex-col">
      {Array.from({ length: 8 }, (_, i) => (
        <SkeletonRow key={i} shape="two" />
      ))}
    </div>
  );
}
