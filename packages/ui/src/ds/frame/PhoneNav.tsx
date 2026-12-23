import { useState } from "react";
import { Settings01 } from "@untitledui/icons";
import { Drawer, DrawerBackdrop, DrawerContent, DrawerTitle } from "@ui-sdk/react/drawer";
import { Avatar } from "../Avatar";
import { Button } from "../Button";
import { cx } from "../cx";
import { IconButton } from "../IconButton";
import { PhoneBar } from "../PhoneBar";
import { PhonePlace } from "../PhonePlace";
import { PhoneSheetHead } from "../PhoneSheetHead";
import { ReasonToSignIn } from "../ReasonToSignIn";
import { RepositoryTile } from "../RepositoryTile";
import { ReadState } from "./Account";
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
  const places = (groups: readonly NavGroup[]) =>
    groups.map((group, i) => (
      <div key={group.label ?? i} className="flex flex-col gap-1">
        {group.label && <span className="px-1.5 type-body-14 text-tertiary">{group.label}</span>}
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
    ));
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
          here?.kind === "repository" ? (
            <RepositoryTile weeks={here.weeks ?? []} size={32} />
          ) : nav.account ? (
            <Avatar login={nav.account.login} name={nav.account.name} size={32} />
          ) : undefined
        }
      />
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerBackdrop className={VEIL} />
        <DrawerContent className={SHEET}>
          <DrawerTitle className="sr-only">Everything else</DrawerTitle>
          <span
            aria-hidden
            className="mt-2 h-1 w-9 shrink-0 self-center rounded-[2px] bg-line-strong"
          />
          <div className="flex min-h-0 flex-col gap-4 overflow-y-auto p-4">
            {here && (
              <div className="flex items-center gap-3">
                {here.kind === "repository" && (
                  <RepositoryTile weeks={here.weeks ?? []} size={36} />
                )}
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate type-body-14 text-tertiary">{here.owner}</span>
                  <span className="truncate type-heading-20 text-primary">{here.name}</span>
                </span>
                {(here.choices.length > 0 || here.add) && (
                  <Button
                    size="lg"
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
            {places(nav.groups)}
            {nav.others && places(nav.others)}
            {nav.top && nav.top.length > 0 && places([{ items: nav.top }])}
            {nav.extra}
            {nav.read && <ReadState read={nav.read} />}
            {nav.visitor && (
              <ReasonToSignIn
                repository={nav.visitor.repository ?? "a repository"}
                onSignIn={nav.visitor.onSignIn}
              />
            )}
            {nav.account && (
              <div className="flex h-16 shrink-0 items-center gap-3 border-t border-line-default">
                <Avatar login={nav.account.login} name={nav.account.name} size={32} />
                <span className="min-w-0 flex-1 truncate type-body-16 text-primary">
                  {nav.account.name}
                </span>
                {nav.account.items.map((item) =>
                  item.id === "settings" ? (
                    <IconButton
                      key={item.id}
                      size="touch"
                      icon={Settings01}
                      label={item.label}
                      href={item.href}
                    />
                  ) : null,
                )}
              </div>
            )}
            {nav.account && (
              <div className="grid grid-cols-2">
                {nav.account.items
                  .filter((item) => item.id !== "settings")
                  .map((item) => (
                    <PhonePlace
                      key={item.id}
                      label={item.label}
                      icon={item.icon}
                      href={item.href}
                      onClick={() => {
                        close();
                        item.onSelect?.();
                      }}
                    />
                  ))}
              </div>
            )}
          </div>
        </DrawerContent>
      </Drawer>
      {here && (
        <Drawer open={another} onOpenChange={setAnother}>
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
