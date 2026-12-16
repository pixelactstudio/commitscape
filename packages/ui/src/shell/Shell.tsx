import { useState, type ComponentType, type ReactNode } from "react";
import {
  ChevronsUpDown,
  Lock,
  Menu,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Search,
  Star,
  X,
  type LucideProps,
} from "lucide-react";
import { Drawer, DrawerBackdrop, DrawerContent, DrawerTitle } from "@ui-sdk/react/drawer";
import {
  Menu as AccountMenuRoot,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import { Logo } from "../components/Logo";
import { Face } from "../components/Face";
import { Badge, Count, Kbd, Language, Swatch, cx } from "../sheet/atoms";
import { Meter } from "../sheet/marks";
import { repoTone } from "../sheet/tones";

type Icon = ComponentType<LucideProps>;

export type RailTileSpec = {
  id: string;
  label: string;
  mono: string;
  href: string;
  on?: boolean;
  progress?: number | null;
};
export type RailButtonSpec = { icon: Icon; label: string; href?: string; onClick?: () => void };

/** The rail: the logo, you, one tile per repository with a progress line while it builds, add, and the tools at the foot. A purple mark sits beside the space on view. */
export function Rail({
  home,
  you,
  tiles,
  add,
  buttons,
}: {
  home: string;
  you: { login: string | null; name: string; href: string; on: boolean } | null;
  tiles: readonly RailTileSpec[];
  add?: { href?: string; onClick?: () => void; label: string };
  buttons: readonly RailButtonSpec[];
}) {
  return (
    <nav
      aria-label="Spaces"
      className="sticky top-0 hidden h-dvh w-rail shrink-0 flex-col items-center justify-between bg-rail py-3.5 lg:flex"
    >
      <div className="flex min-h-0 flex-col items-center gap-1.5">
        <a
          href={home}
          aria-label="Commitscape, home"
          className="grid h-10 w-rail place-items-center no-underline"
        >
          <Logo size={28} />
        </a>
        {you && (
          <Slot on={you.on}>
            <a
              href={you.href}
              aria-label={`You: ${you.name}`}
              aria-current={you.on ? "page" : undefined}
              title={you.name}
              className={cx(
                "grid size-10 place-items-center rounded-full border-[1.5px] no-underline transition-colors",
                you.on ? "border-ink" : "border-transparent hover:border-rule-strong",
              )}
            >
              <Face login={you.login} name={you.name} size={32} decorative />
            </a>
          </Slot>
        )}
        <span aria-hidden className="my-1 h-px w-5 bg-rule-strong" />
        <div className="flex min-h-0 flex-col items-center gap-1.5 overflow-y-auto">
          {tiles.map((t) => (
            <Slot key={t.id} on={!!t.on}>
              <a
                href={t.href}
                title={t.label}
                aria-current={t.on ? "page" : undefined}
                className={cx(
                  "relative grid size-8 place-items-center rounded-lg text-[13px] leading-4 font-semibold no-underline transition-[background-color,box-shadow]",
                  t.on ? "bg-canvas text-ink shadow-raise" : "bg-tile text-ink-2 hover:text-ink",
                )}
              >
                <span aria-hidden>{t.mono}</span>
                <span className="sr-only">{t.label}</span>
                {typeof t.progress === "number" && (
                  <span
                    aria-hidden
                    className="absolute bottom-1 left-[5px] h-0.5 w-[22px] overflow-hidden rounded-[1px] bg-(--line-strong)"
                  >
                    <span
                      className="block h-full bg-data"
                      style={{ width: `${Math.max(4, Math.min(100, t.progress))}%` }}
                    />
                  </span>
                )}
              </a>
            </Slot>
          ))}
          {add && (
            <Slot on={false}>
              {add.href ? (
                <a
                  href={add.href}
                  aria-label={add.label}
                  title={add.label}
                  className="grid size-8 place-items-center rounded-lg border border-dashed border-(--color-text-disabled) text-ink-3 no-underline hover:text-ink"
                >
                  <Plus size={16} aria-hidden />
                </a>
              ) : (
                <button
                  type="button"
                  onClick={add.onClick}
                  aria-label={add.label}
                  title={add.label}
                  className="plain-button grid size-8 place-items-center rounded-lg border border-dashed border-(--color-text-disabled) text-ink-3 hover:text-ink"
                >
                  <Plus size={16} aria-hidden />
                </button>
              )}
            </Slot>
          )}
        </div>
      </div>
      <div className="flex flex-col items-center gap-1">
        {buttons.map((b) => (
          <RailButton key={b.label} {...b} />
        ))}
      </div>
    </nav>
  );
}

function Slot({ on, children }: { on: boolean; children: ReactNode }) {
  return (
    <div className="relative grid h-10 w-rail place-items-center">
      {on && (
        <span aria-hidden className="absolute top-3 left-0 h-4 w-[3px] rounded-e-[3px] bg-data" />
      )}
      {children}
    </div>
  );
}

/** A tool on the rail or in the panel's foot: an icon button with its name on hover. */
export function RailButton({ icon: I, label, href, onClick }: RailButtonSpec) {
  const cls =
    "plain-button focus-ring grid size-8 place-items-center rounded-lg text-ink-2 no-underline transition-colors hover:bg-hover hover:text-ink";
  return href ? (
    <a href={href} aria-label={label} title={label} className={cls}>
      <I size={18} strokeWidth={1.75} aria-hidden />
    </a>
  ) : (
    <button type="button" onClick={onClick} aria-label={label} title={label} className={cls}>
      <I size={18} strokeWidth={1.75} aria-hidden />
    </button>
  );
}

export type NavItemSpec = {
  id: string;
  icon?: Icon;
  label: ReactNode;
  href: string;
  on?: boolean;
  count?: number | string;
  end?: ReactNode;
  onClick?: () => void;
};
export type NavGroupSpec = { label?: string; items: readonly NavItemSpec[] };

/** One place in the panel: an icon and its name, raised when it is on view, with a count only where the count is a queue. */
export function NavItem({ icon: I, label, href, on, count, end, onClick }: NavItemSpec) {
  return (
    <a
      href={href}
      onClick={onClick}
      aria-current={on ? "page" : undefined}
      className={cx(
        "group flex h-[30px] items-center gap-[9px] rounded-md px-2 no-underline transition-colors",
        on ? "bg-canvas shadow-raise" : "hover:bg-hover",
      )}
    >
      {I && (
        <I
          size={16}
          strokeWidth={1.75}
          aria-hidden
          className={on ? "text-ink" : "text-ink-3 group-hover:text-ink-2"}
        />
      )}
      <span
        className={cx(
          "min-w-0 flex-1 truncate t-body-m",
          on ? "text-ink" : "text-ink-2 group-hover:text-ink",
        )}
      >
        {label}
      </span>
      {count !== undefined && <Count n={count} />}
      {end}
    </a>
  );
}

/** The panel's places in groups. */
export function Nav({
  groups,
  label,
  onPick,
}: {
  groups: readonly NavGroupSpec[];
  label: string;
  onPick?: () => void;
}) {
  return (
    <nav aria-label={label} className="flex flex-col gap-3.5">
      {groups.map((g, i) => (
        <div key={g.label ?? i} className="flex flex-col gap-px">
          {g.label && (
            <span className="px-2 pb-[5px] text-[11.5px] leading-4 font-medium text-ink-3">
              {g.label}
            </span>
          )}
          {g.items.map((it) => (
            <NavItem key={it.id} {...it} onClick={onPick ?? it.onClick} />
          ))}
        </div>
      ))}
    </nav>
  );
}

/** A repository in the panel's list: its colour, the owner in grey and the name, and how far its Build has got; on hover a pin replaces the progress and the lock, to unpin it. */
export function NavRepo({
  owner,
  name,
  href,
  on,
  progress,
  locked,
  onUnpin,
}: {
  owner: string;
  name: string;
  href: string;
  on?: boolean;
  progress?: number | null;
  locked?: boolean;
  onUnpin?: () => void;
}) {
  const end =
    typeof progress === "number" ? (
      <span className="t-micro text-brand-600 tabular-nums">{Math.round(progress)}%</span>
    ) : locked ? (
      <Lock size={12} aria-label="Private" className="text-ink-4" />
    ) : undefined;
  return (
    <div className="group/repo relative">
      <NavItem
        id={`${owner}/${name}`}
        href={href}
        on={on}
        label={
          <span className="flex min-w-0 items-center gap-2">
            <Swatch tone={repoTone(`${owner}/${name}`)} />
            <span className="truncate">
              <span className="font-normal text-ink-3">{owner} / </span>
              {name}
            </span>
          </span>
        }
        end={
          end && (
            <span
              className={cx(
                "flex",
                onUnpin && "group-hover/repo:invisible group-focus-within/repo:invisible",
              )}
            >
              {end}
            </span>
          )
        }
      />
      {onUnpin && (
        <button
          type="button"
          onClick={onUnpin}
          aria-label={`Unpin ${owner}/${name}`}
          title="Unpin"
          className="plain-button focus-ring absolute top-1/2 right-1 grid size-6 -translate-y-1/2 place-items-center rounded-md text-ink-3 opacity-0 group-hover/repo:opacity-100 hover:bg-hover hover:text-ink focus-visible:opacity-100"
        >
          <PinOff size={14} aria-hidden />
        </button>
      )}
    </div>
  );
}

/** The pin beside a repository: on (pinned, in purple), off (a quiet glyph); six at most, so it is disabled when six are pinned and this one is not. */
export function PinToggle({
  pinned,
  label,
  onToggle,
  disabled,
  busy,
}: {
  pinned: boolean;
  label: string;
  onToggle: () => void;
  disabled?: boolean;
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={pinned}
      aria-label={pinned ? `Unpin ${label}` : `Pin ${label} to the panel`}
      title={
        disabled
          ? "Six repositories are pinned. Unpin one first."
          : pinned
            ? "Unpin"
            : "Pin to the panel"
      }
      onClick={onToggle}
      disabled={disabled || busy}
      className={cx(
        "plain-button focus-ring grid size-[26px] shrink-0 place-items-center rounded-md transition-colors disabled:cursor-not-allowed disabled:opacity-40",
        pinned
          ? "bg-brand-50 text-brand-600 hover:bg-brand-100"
          : "text-ink-4 hover:bg-hover hover:text-ink-2",
        busy && "animate-pulse",
      )}
    >
      <Pin size={14} aria-hidden fill={pinned ? "currentColor" : "none"} />
    </button>
  );
}

/** The search field at the top of the panel; it opens the command menu. */
export function SearchField({
  onOpen,
  placeholder = "Search or jump to",
}: {
  onOpen: () => void;
  placeholder?: string;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="plain-button focus-ring flex h-8 w-full items-center gap-2 rounded-lg border border-rule bg-canvas ps-2.5 pe-2 shadow-xs transition-colors hover:border-rule-strong"
    >
      <Search size={16} strokeWidth={1.75} aria-hidden className="text-ink-3" />
      <span className="min-w-0 flex-1 truncate text-start t-body text-ink-3">{placeholder}</span>
      <Kbd>⌘K</Kbd>
    </button>
  );
}

/** The panel's identity for a repository: owner over name, then whether it is public, its language and its stars. */
export function RepoIdentity({
  owner,
  name,
  visibility,
  language,
  stars,
  href,
  ownerHref,
  onSwitch,
}: {
  owner: string;
  name: string;
  visibility?: string | null;
  language?: string | null;
  stars?: number | null;
  href?: string;
  ownerHref?: string;
  onSwitch?: () => void;
}) {
  return (
    <div className="flex flex-col gap-2 px-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 flex-col">
          {ownerHref ? (
            <a
              href={ownerHref}
              className="truncate t-small text-ink-3 no-underline hover:text-ink hover:underline"
            >
              {owner}
            </a>
          ) : (
            <span className="truncate t-small text-ink-3">{owner}</span>
          )}
          <a href={href} className="truncate t-figure-m text-ink no-underline">
            {name}
          </a>
        </span>
        {onSwitch && (
          <button
            type="button"
            onClick={onSwitch}
            aria-label="Switch repository"
            title="Switch repository"
            className="plain-button focus-ring grid size-6 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink"
          >
            <ChevronsUpDown size={16} aria-hidden />
          </button>
        )}
      </div>
      {(visibility || language || stars !== undefined) && (
        <div className="flex flex-wrap items-center gap-2 t-small text-ink-2">
          {visibility && <Badge outline>{visibility}</Badge>}
          {language && <Language name={language} />}
          {stars !== undefined && stars !== null && (
            <span className="inline-flex items-center gap-1">
              <Star size={12} aria-hidden className="text-ink-3" />
              <span className="tabular-nums">{stars.toLocaleString("en-US")}</span>
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** The panel's identity for a person: login over name. */
export function PersonIdentity({
  login,
  name,
  onSwitch,
}: {
  login: string | null;
  name: string;
  onSwitch?: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 px-1.5">
      <span className="flex min-w-0 flex-col">
        {login && <span className="truncate t-small text-ink-3">@{login}</span>}
        <span className="truncate t-figure-m text-ink">{name}</span>
      </span>
      {onSwitch && (
        <button
          type="button"
          onClick={onSwitch}
          aria-label="Switch"
          className="plain-button grid size-6 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink"
        >
          <ChevronsUpDown size={16} aria-hidden />
        </button>
      )}
    </div>
  );
}

export type BuildState = {
  state: "built" | "failed" | "running" | "queued" | "none";
  title: ReactNode;
  detail?: ReactNode;
  progress?: number | null;
  onRebuild?: () => void;
  rebuilding?: boolean;
};

/** The Build at the panel's foot: built (when and which commit, rebuild) or running (how far, what is left). */
export function BuildStatus({ state, title, detail, progress, onRebuild, rebuilding }: BuildState) {
  if (state === "running" || state === "queued")
    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 t-small-m text-ink">
            <Swatch tone="brand" shape="dot" size={6} className="animate-pulse" />
            {title}
          </span>
          {typeof progress === "number" && (
            <span className="t-small-m text-brand-600 tabular-nums">{Math.round(progress)}%</span>
          )}
        </div>
        <Meter value={progress ?? 0} max={100} label="Build progress" />
        {detail && <span className="t-micro text-ink-3">{detail}</span>}
      </div>
    );
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="flex items-center gap-1.5 t-small-m text-ink">
          <Swatch
            tone={state === "failed" ? "gone" : state === "none" ? "nobody" : "active"}
            shape="dot"
            size={6}
          />
          {title}
        </span>
        {detail && <span className="truncate t-micro text-ink-3">{detail}</span>}
      </span>
      {onRebuild && (
        <RailButton
          icon={RefreshCw}
          label={rebuilding ? "Building again" : "Build it again"}
          onClick={onRebuild}
        />
      )}
    </div>
  );
}

/** The viewer's GitHub allowance, refreshed on its own: what is left of it this hour and when it resets, amber when little is left, and "Needs sign-in" when GitHub no longer accepts their sign-in. */
export function Allowance({
  remaining,
  limit,
  resets,
  lost = false,
}: {
  remaining?: number;
  limit?: number;
  resets?: string;
  lost?: boolean;
}) {
  const known = !lost && limit !== undefined && limit > 0 && remaining !== undefined;
  const low = known && remaining / limit < 0.1;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="t-small text-ink-2">GitHub allowance</span>
        {lost ? (
          <span className="inline-flex items-center gap-1 t-micro text-ink-3">
            <Lock size={11} aria-hidden />
            Needs sign-in
          </span>
        ) : (
          low && (
            <span className="inline-flex items-center gap-1 t-micro text-presence-quiet-ink">
              <Swatch tone="quiet" shape="dot" size={6} />
              Low
            </span>
          )
        )}
      </div>
      <Meter
        value={known ? remaining : 0}
        max={known ? limit : 1}
        tone={low ? "quiet" : "brand"}
        label="GitHub allowance left"
      />
      {known ? (
        <span className="flex items-center justify-between gap-2 t-small text-ink-3">
          <span>
            <span className="t-small-m text-ink tabular-nums">
              {remaining.toLocaleString("en-US")}
            </span>{" "}
            of {limit.toLocaleString("en-US")} left
          </span>
          {resets && <span className="tabular-nums">resets {resets}</span>}
        </span>
      ) : (
        <span className="t-small text-ink-3">
          {lost ? "Sign in again to read it." : "Reading it from GitHub…"}
        </span>
      )}
    </div>
  );
}

export type AccountItem = {
  id: string;
  label: string;
  icon: Icon;
  href?: string;
  onSelect?: () => void;
};

/** The account row at the foot of the panel: the viewer's photo and login, opening the Account menu above it with their name, then Profile, Settings and Sign out. */
export function AccountRow({
  login,
  name,
  items,
}: {
  login: string | null;
  name: string;
  items: readonly AccountItem[];
}) {
  const last = items.at(-1);
  return (
    <AccountMenuRoot>
      <MenuTrigger className="plain-button focus-ring flex h-10 w-full items-center gap-2.5 rounded-lg px-2 text-start transition-colors hover:bg-hover data-open:bg-canvas data-open:shadow-raise">
        <Face login={login} name={name} size={24} decorative />
        <span className="min-w-0 flex-1 truncate t-body-m text-ink">{login ?? name}</span>
        <ChevronsUpDown size={14} aria-hidden className="text-ink-3" />
      </MenuTrigger>
      <MenuContent
        side="top"
        align="start"
        sideOffset={6}
        className="z-(--z-overlay) flex w-(--anchor-width) flex-col rounded-[10px] border border-rule bg-canvas p-1.5 shadow-overlay outline-none data-closed:hidden"
      >
        <div className="flex items-center gap-2.5 px-2 pt-1.5 pb-2.5">
          <Face login={login} name={name} size={32} decorative />
          <span className="flex min-w-0 flex-col">
            <span className="truncate t-body-m text-ink">{name}</span>
            {login && <span className="truncate t-small text-ink-3">@{login}</span>}
          </span>
        </div>
        <MenuSeparator className="mb-1 h-px bg-rule" />
        {items.map((it) => (
          <div key={it.id} className="contents">
            {it === last && items.length > 1 && <MenuSeparator className="my-1 h-px bg-rule" />}
            <MenuItem
              value={it.id}
              onSelect={it.onSelect}
              render={it.href ? <a href={it.href} /> : undefined}
              className="flex h-8 cursor-default items-center gap-2.5 rounded-md px-2 t-body text-ink-2 no-underline outline-none data-highlighted:bg-hover data-highlighted:text-ink"
            >
              <it.icon size={16} strokeWidth={1.75} aria-hidden />
              {it.label}
            </MenuItem>
          </div>
        ))}
      </MenuContent>
    </AccountMenuRoot>
  );
}

/** The panel beside the rail: search, the space's identity, its places, and a foot. */
export function Panel({
  search,
  identity,
  nav,
  foot,
  label,
}: {
  search?: ReactNode;
  identity?: ReactNode;
  nav: ReactNode;
  foot?: ReactNode;
  label: string;
}) {
  return (
    <div
      aria-label={label}
      className="flex h-full min-h-0 w-full flex-col justify-between gap-4 bg-panel px-3 pt-3 pb-3.5"
    >
      <div className="flex min-h-0 flex-col gap-4">
        {search}
        {identity}
        {identity && <span aria-hidden className="h-px bg-rule" />}
        <div className="min-h-0 overflow-y-auto">{nav}</div>
      </div>
      {foot && (
        <div className="flex flex-col gap-2.5 px-1.5">
          <span aria-hidden className="h-px bg-rule" />
          {foot}
        </div>
      )}
    </div>
  );
}

/** The top bar of the main area: the screen's title, the Window, and actions on the right. */
export function TopBar({
  title,
  window,
  actions,
  onMenu,
  wide = false,
}: {
  title: ReactNode;
  window?: ReactNode;
  actions?: ReactNode;
  onMenu?: () => void;
  wide?: boolean;
}) {
  return (
    <header className="sticky top-0 z-(--z-sticky) border-b border-rule bg-canvas/95 backdrop-blur-sm supports-[backdrop-filter]:bg-canvas/85">
      <div
        className={cx(
          "mx-auto flex min-h-[52px] w-full flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 sm:px-sheet-pad lg:flex-nowrap lg:py-0",
          !wide && "max-w-sheet",
        )}
      >
        {onMenu && (
          <button
            type="button"
            onClick={onMenu}
            aria-label="Open the navigation"
            className="plain-button focus-ring -ms-1.5 grid size-8 place-items-center rounded-lg text-ink-2 hover:bg-hover lg:hidden"
          >
            <Menu size={18} aria-hidden />
          </button>
        )}
        <h1 className="m-0 truncate t-h1 text-ink">{title}</h1>
        {window && (
          <>
            <span aria-hidden className="hidden h-5 w-px bg-rule md:block" />
            <div className="order-last w-full md:order-none md:w-auto">{window}</div>
          </>
        )}
        <span className="flex-1" />
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}

/** A space beside the rail: the panel (a drawer on narrow screens), a rule, and the main area with its top bar. Content is capped at the sheet's width and centred on wide screens. */
export function Space({
  panel,
  top,
  children,
  wide = false,
}: {
  panel: (close?: () => void) => ReactNode;
  top: (openMenu: () => void) => ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-h-dvh min-w-0 flex-1">
      <aside className="sticky top-0 hidden h-dvh w-panel-w shrink-0 border-e border-rule lg:block">
        {panel()}
      </aside>
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerBackdrop className="fixed inset-0 z-(--z-overlay) bg-(--color-bg-scrim)" />
        <DrawerContent className="fixed inset-y-0 left-0 z-(--z-overlay) w-[288px] max-w-[85vw] bg-panel shadow-overlay outline-none data-closed:hidden">
          <DrawerTitle className="sr-only">Navigation</DrawerTitle>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close the navigation"
            className="plain-button absolute top-3 right-3 z-10 grid size-7 place-items-center rounded-md text-ink-3 hover:bg-hover"
          >
            <X size={16} aria-hidden />
          </button>
          {panel(() => setOpen(false))}
        </DrawerContent>
      </Drawer>
      <main id="main" tabIndex={-1} className="flex min-w-0 flex-1 flex-col bg-canvas outline-none">
        {top(() => setOpen(true))}
        <div className={cx("flex w-full flex-1 flex-col", !wide && "mx-auto max-w-sheet")}>
          {children}
        </div>
      </main>
    </div>
  );
}
