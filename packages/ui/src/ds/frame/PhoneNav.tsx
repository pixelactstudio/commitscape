import { useState } from "react";
import { ChevronSelectorVertical } from "@untitledui/icons";
import { Drawer, DrawerBackdrop, DrawerContent, DrawerTitle } from "@ui-sdk/react/drawer";
import { Avatar } from "../Avatar";
import { Button } from "../Button";
import { cx } from "../cx";
import { PhoneBar } from "../PhoneBar";
import { PhonePlace } from "../PhonePlace";
import { PhoneSheetHead } from "../PhoneSheetHead";
import { ReasonToSignIn } from "../ReasonToSignIn";
import { RepositoryTile } from "../RepositoryTile";
import { AccountRow, ReadState } from "./Account";
import type { FrameNav, NavGroup } from "./model";
import { SwitcherPanel } from "./SwitcherPanel";

export const SHEET =
  "fixed inset-x-0 bottom-0 z-50 flex max-h-[calc(100dvh-4rem)] flex-col rounded-t-xl border border-b-0 border-line-strong bg-surface-raised shadow-pop outline-none data-closed:hidden";
export const VEIL = "fixed inset-0 z-50 bg-surface-canvas/80";

/** The bar at the foot of a phone, the sheet "Everything else" it opens, and the sheet for another repository. */
export function PhoneNav({ nav, className }: { nav: FrameNav; className?: string }) {
  const [open, setOpen] = useState(false);
  const [another, setAnother] = useState(false);
  const close = () => setOpen(false);
  const here = nav.switcher;
  const places = (group: NavGroup) => (
    <div key={group.label ?? "pages"} className="flex flex-col gap-1">
      {group.label && (
        <span className="px-1.5 type-body-14 text-tertiary">
          {group.label === "Organisations" ? "Your organisations" : group.label}
        </span>
      )}
      <div className="grid grid-cols-2">
        {group.items.map((entry) => (
          <PhonePlace
            key={entry.id}
            label={entry.label}
            icon={entry.icon}
            href={entry.href}
            current={entry.current}
            count={entry.count}
            onClick={close}
          />
        ))}
      </div>
    </div>
  );
  const pages: readonly NavGroup[] =
    here?.kind === "repository"
      ? [{ items: nav.groups.flatMap((g) => g.items) }]
      : here
        ? nav.groups
        : [{ items: (nav.top ?? []).filter((entry) => entry.id !== "home") }, ...nav.groups].filter(
            (g) => g.items.length > 0,
          );
  const sections = [...pages, ...(nav.others ?? []).filter(
      (g) => g.label !== "Pinned" && g.label !== "Your repositories",
    )];
  return (
    <div className={cx("z-40", className)}>
      <PhoneBar
        place={nav.place}
        page={nav.page}
        open={open}
        onOpen={() => setOpen(!open)}
        onSearch={() => nav.onSearch?.()}
        home={nav.homeEntry}
        lead={
          nav.lead ??
          (here?.kind === "repository" ? (
            <RepositoryTile weeks={here.weeks ?? []} size={32} />
          ) : nav.account ? (
            <Avatar login={nav.account.login} name={nav.account.name} size={32} />
          ) : undefined)
        }
      />
      <Drawer open={open} onOpenChange={setOpen} driver="pointer">
        <DrawerBackdrop className={cx(VEIL, "bottom-19")} />
        <DrawerContent className={cx(SHEET, "bottom-19")}>
          <DrawerTitle className="sr-only">Everything else</DrawerTitle>
          <span
            aria-hidden
            className="mt-2 h-1 w-9 shrink-0 self-center rounded-[2px] bg-line-strong"
          />
          <div className="flex min-h-0 flex-col gap-3 overflow-y-auto p-4">
            {here && (
              <div className="flex items-center gap-3">
                {here.kind === "repository" && (
                  <RepositoryTile weeks={here.weeks ?? []} size={36} />
                )}
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate type-body-14 text-tertiary">{here.owner}</span>
                  <span className="truncate type-heading-20 text-primary">{here.name}</span>
                </span>
                {(here.choices.length > 0 || here.add || here.all) && (
                  <Button
                    size="lg"
                    icon={ChevronSelectorVertical}
                    onClick={() => {
                      close();
                      setAnother(true);
                    }}
                  >
                    Another
                  </Button>
                )}
              </div>
            )}
            {sections.map((group, i) => (
              <div
                key={group.label ?? i}
                className={i > 0 ? "border-t border-line-default pt-3" : undefined}
              >
                {places(group)}
              </div>
            ))}
            {nav.extra}
            {nav.read && <ReadState read={nav.read} />}
            {nav.visitor &&
              (nav.visitor.note ?? (
                <ReasonToSignIn
                  repository={nav.visitor.repository ?? "a repository"}
                  reason={nav.visitor.reason}
                  onSignIn={nav.visitor.onSignIn}
                />
              ))}
          </div>
          {nav.account && <AccountRow account={nav.account} phone />}
        </DrawerContent>
      </Drawer>
      {here && (
        <Drawer open={another} onOpenChange={setAnother} driver="pointer">
          <DrawerBackdrop className={VEIL} />
          <DrawerContent className={SHEET}>
            <DrawerTitle className="sr-only">Another repository</DrawerTitle>
            <PhoneSheetHead title="Another repository" onClose={() => setAnother(false)} />
            <div className="min-h-0 overflow-y-auto px-4 pb-4">
              <SwitcherPanel model={here} phone onPick={() => setAnother(false)} />
            </div>
          </DrawerContent>
        </Drawer>
      )}
    </div>
  );
}
