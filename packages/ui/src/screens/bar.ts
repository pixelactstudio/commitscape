import type { ReactNode } from "react";
import type { Route } from "../route";
import type { ScreenProps } from "./props";

/** What a screen that draws its own page bar is given: the Window button, the Site's actions for the Report, its way to share it, and the address of a route. */
export type BarProps = ScreenProps & {
  window?: ReactNode;
  actions?: ReactNode;
  share?: ReactNode;
  link: (route: Route) => string;
};

/** A page bar of a screen's own, and what the phone's bar then names the page. */
export type OwnBar = { bar: ReactNode; page?: string };
