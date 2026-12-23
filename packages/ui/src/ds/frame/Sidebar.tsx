import { SearchMd } from "@untitledui/icons";
import { Logo } from "../../components/Logo";
import { cx, ringInside } from "../cx";
import { Pressable } from "../Pressable";
import { ReasonToSignIn } from "../ReasonToSignIn";
import { SidebarItem } from "../SidebarItem";
import { WhatIsThis } from "../WhatIsThis";
import { AccountRow, ReadState } from "./Account";
import { topOf, type FrameNav, type NavEntry } from "./model";
import { RepositorySwitcher } from "./RepositorySwitcher";

const item = (entry: NavEntry) => (
  <SidebarItem
    key={entry.id}
    label={entry.label}
    icon={entry.lead ? undefined : entry.icon}
    lead={entry.lead}
    href={entry.href}
    current={entry.current}
    count={entry.count}
    shortcut={entry.shortcut}
  />
);

/** The sidebar: the name, Search and Home, whose pages these are, the pages in groups, and you at the foot. */
export function Sidebar({ nav, className }: { nav: FrameNav; className?: string }) {
  return (
    <aside
      aria-label="Sidebar"
      className={cx("w-58 shrink-0 flex-col gap-4 pt-2 pr-3 pb-3 pl-3", className)}
    >
      <div className="flex flex-col gap-0.5">
        <Pressable
          href={nav.home}
          className={cx(
            "flex h-10 items-center gap-2.5 rounded-md px-2 type-heading-16 text-primary no-underline",
            ringInside,
          )}
        >
          <Logo size={22} />
          commitscape
        </Pressable>
        {nav.visitor && <WhatIsThis href={nav.visitor.whatIsThis} />}
        {nav.onSearch && (
          <SidebarItem icon={SearchMd} label="Search" shortcut="/" onClick={nav.onSearch} />
        )}
        {topOf(nav).map(item)}
      </div>
      {nav.switcher && nav.switcher.kind !== "you" && <RepositorySwitcher model={nav.switcher} />}
      <nav aria-label="Pages" className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
        {nav.groups.map((group, i) => (
          <div key={group.label ?? i} className="flex flex-col gap-0.5">
            {group.label && (
              <span className="flex h-6.5 shrink-0 items-end px-2 type-small-13 text-tertiary">
                {group.label}
              </span>
            )}
            {group.items.map(item)}
          </div>
        ))}
      </nav>
      <div className="flex flex-col gap-2">
        {nav.extra}
        {nav.read && <ReadState read={nav.read} />}
        {nav.account && <AccountRow account={nav.account} />}
        {nav.visitor &&
          (nav.visitor.note ?? (
            <ReasonToSignIn
              repository={nav.visitor.repository ?? "a repository"}
              reason={nav.visitor.reason}
              onSignIn={nav.visitor.onSignIn}
            />
          ))}
      </div>
    </aside>
  );
}
