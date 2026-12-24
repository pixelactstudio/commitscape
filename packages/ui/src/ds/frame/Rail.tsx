import { SearchMd } from "@untitledui/icons";
import { Logo } from "../Logo";
import { Avatar } from "../Avatar";
import { cx, ringInside } from "../cx";
import { Pressable } from "../Pressable";
import { RailPlace } from "../RailPlace";
import { RepositoryTile } from "../RepositoryTile";
import { topOf, type FrameNav, type NavEntry } from "./model";

const place = (entry: NavEntry) => (
  <RailPlace
    key={entry.id}
    label={entry.label}
    icon={entry.icon}
    lead={entry.lead}
    href={entry.href}
    current={entry.current}
    count={entry.count}
  />
);

/** Between a phone and a desktop the sidebar is a rail, every place keeping its name under its icon. */
export function Rail({ nav, className }: { nav: FrameNav; className?: string }) {
  const me = nav.account;
  return (
    <aside
      aria-label="Sidebar"
      className={cx(
        "w-21 shrink-0 flex-col items-center gap-0.5 overflow-y-auto px-1 py-3",
        className,
      )}
    >
      <Pressable
        href={nav.home}
        aria-label="commitscape, home"
        className={cx("grid h-11 w-19 shrink-0 place-items-center rounded-lg", ringInside)}
      >
        <Logo size={26} />
      </Pressable>
      {nav.onSearch && <RailPlace icon={SearchMd} label="Search" onClick={nav.onSearch} />}
      {topOf(nav).map(place)}
      {nav.switcher?.kind === "repository" && (
        <span className="grid w-19 shrink-0 place-items-center py-2.5">
          <RepositoryTile
            weeks={nav.switcher.weeks ?? []}
            size={36}
            label={`${nav.switcher.owner}/${nav.switcher.name}`}
          />
        </span>
      )}
      <nav aria-label="Pages" className="flex flex-col gap-0.5">
        {nav.groups.flatMap((group) => group.items.map(place))}
      </nav>
      <span className="min-h-5 flex-1" />
      {me && (
        <Pressable
          href={me.items[0]?.href}
          title={me.name}
          className={cx("shrink-0 rounded-full", ringInside)}
        >
          <span className="sr-only">You: {me.name}</span>
          <Avatar login={me.login} name={me.name} size={32} />
        </Pressable>
      )}
    </aside>
  );
}
