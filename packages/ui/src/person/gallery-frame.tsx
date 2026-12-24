import type { ReactNode } from "react";
import {
  Building07,
  FileCheck02,
  Grid01,
  HomeLine,
  Image01,
  Scales01,
  Settings01,
  User01,
} from "@untitledui/icons";
import { TOTAL } from "../../gallery/atlas";
import { Avatar, Frame, PageBar, RepositoryTile, type FrameNav, type NavGroup } from "../ds";

const weeks = TOTAL.slice(-52);
const noop = () => {};

const entry = (label: string, icon: FrameNav["groups"][number]["items"][number]["icon"]) => ({
  id: label,
  label,
  icon,
  href: "#",
});

/** A person's page in the frame as the design draws it, for the gallery only. */
export function PersonFrame({
  title,
  page = title,
  actions,
  looking,
  visitor = false,
  phoneActions = false,
  children,
}: {
  title: string;
  page?: string;
  actions?: ReactNode;
  looking?: string;
  visitor?: boolean;
  phoneActions?: boolean;
  children: ReactNode;
}) {
  const current = (label: string) => label === page;
  const groups: NavGroup[] = visitor
    ? []
    : [
        ...(looking
          ? [
              {
                label: "Looking at",
                items: [
                  {
                    ...entry(looking, User01),
                    current: true,
                    lead: <Avatar login={null} name={looking} size={20} />,
                  },
                ],
              },
            ]
          : []),
        {
          label: "You",
          items: [
            { ...entry("Profile", User01), current: current("Profile") },
            { ...entry("Proof of work", FileCheck02), current: current("Proof of work") },
            { ...entry("Cards", Image01), current: current("Cards") },
            { ...entry("Versus", Scales01), current: current("Versus") },
          ],
        },
        {
          label: "Pinned",
          items: ["northwind/atlas", "northwind/atlas-cli", "quarry-labs/ledger"].map((name) => ({
            ...entry(name, Grid01),
            lead: <RepositoryTile weeks={weeks} size={18} />,
          })),
        },
        { label: "Organisations", items: [entry("Northwind", Building07)] },
      ];
  const nav: FrameNav = {
    home: "#",
    onSearch: noop,
    top: visitor
      ? []
      : [
          { ...entry("Home", HomeLine), count: 6 },
          { ...entry("Repositories", Grid01), count: 27 },
        ],
    groups,
    others: [],
    switcher: visitor
      ? null
      : {
          kind: "you",
          name: "Maya Chen",
          login: null,
          choices: [],
        },
    account: visitor
      ? null
      : {
          name: "Maya Chen",
          login: null,
          items: [{ id: "settings", label: "Settings", icon: Settings01, href: "#" }],
        },
    visitor: visitor ? { whatIsThis: "#", onSignIn: noop } : null,
    place: looking ?? "Maya Chen",
    page: looking ? "Profile" : page,
    lead: looking && <Avatar login={null} name={looking} size={32} />,
  };
  return (
    <Frame nav={nav}>
      <PageBar title={title} actions={actions} phoneActions={phoneActions} />
      <div className="mx-auto flex w-full max-w-300 flex-1 flex-col">{children}</div>
    </Frame>
  );
}
