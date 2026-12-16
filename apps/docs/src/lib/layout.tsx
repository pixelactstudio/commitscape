import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";

/** The navigation every layout shares: the name and the repository's link. */
export function baseOptions(): BaseLayoutProps {
  return {
    nav: { title: "commitscape" },
    githubUrl: "https://github.com/pixelactstudio/commitscape",
  };
}
