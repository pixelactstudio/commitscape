import type { ReactNode } from "react";
import { MotionConfig } from "motion/react";
import { DURATION, EASE } from "./constants";

/** Sets the Site's motion defaults and turns animation off for people who ask their system for less motion. */
export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: DURATION.base, ease: EASE.out }}>
      {children}
    </MotionConfig>
  );
}

export { AnimatePresence, motion } from "motion/react";
