import { DURATION } from "../motion/constants";

export const MOTION = {
  fast: DURATION.fast * 1000,
  medium: DURATION.base * 1000,
  slow: DURATION.slow * 1000,
  ratio: 0.75,
} as const;

/** The names of the Figma text styles; each is a `type-<name>` utility. */
export const TEXT_STYLES = {
  "display-64": { size: 64, leading: 68 },
  "display-40": { size: 40, leading: 46 },
  "title-36": { size: 36, leading: 42 },
  "title-28": { size: 28, leading: 34 },
  "heading-20": { size: 20, leading: 26 },
  "heading-16": { size: 16, leading: 22 },
  "body-18": { size: 18, leading: 28 },
  "body-16": { size: 16, leading: 24 },
  "body-16-medium": { size: 16, leading: 24 },
  "body-14": { size: 14, leading: 20 },
  "body-14-medium": { size: 14, leading: 20 },
  "small-13": { size: 13, leading: 18 },
  "small-13-medium": { size: 13, leading: 18 },
  "figure-28": { size: 28, leading: 32 },
  "figure-20": { size: 20, leading: 24 },
  "label-14": { size: 14, leading: 18 },
  "label-14-medium": { size: 14, leading: 18 },
  "label-12": { size: 12, leading: 16 },
  "label-12-medium": { size: 12, leading: 16 },
  "code-14": { size: 14, leading: 20 },
  "code-12": { size: 12, leading: 16 },
} as const;
