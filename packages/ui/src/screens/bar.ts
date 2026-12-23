import type { ReactNode } from "react";
import type { ScreenProps } from "./props";

/** What a screen that draws its own page bar is given: the Window button, the Site's actions for the Report, and its way to share it. */
export type BarProps = ScreenProps & { window?: ReactNode; actions?: ReactNode; share?: ReactNode };
