import inter400 from "./fonts/inter-400.woff?inline";
import inter600 from "./fonts/inter-600.woff?inline";
import inter700 from "./fonts/inter-700.woff?inline";
import condensed400 from "./fonts/plex-condensed-400.woff?inline";
import condensed500 from "./fonts/plex-condensed-500.woff?inline";
import condensedExt400 from "./fonts/plex-condensed-ext-400.woff?inline";
import condensedExt500 from "./fonts/plex-condensed-ext-500.woff?inline";
import sans400 from "./fonts/plex-sans-400.woff?inline";
import sans500 from "./fonts/plex-sans-500.woff?inline";
import sans600 from "./fonts/plex-sans-600.woff?inline";
import sansExt400 from "./fonts/plex-sans-ext-400.woff?inline";
import sansExt500 from "./fonts/plex-sans-ext-500.woff?inline";
import sansExt600 from "./fonts/plex-sans-ext-600.woff?inline";

export const INTER = { 400: inter400, 600: inter600, 700: inter700 } as const;

/** The faces a Card is set in, Latin first and Latin Extended behind it. */
export const PLEX = [
  { name: "Plex", weight: 400, url: sans400 },
  { name: "Plex", weight: 500, url: sans500 },
  { name: "Plex", weight: 600, url: sans600 },
  { name: "Plex", weight: 400, url: sansExt400 },
  { name: "Plex", weight: 500, url: sansExt500 },
  { name: "Plex", weight: 600, url: sansExt600 },
  { name: "Plex Condensed", weight: 400, url: condensed400 },
  { name: "Plex Condensed", weight: 500, url: condensed500 },
  { name: "Plex Condensed", weight: 400, url: condensedExt400 },
  { name: "Plex Condensed", weight: 500, url: condensedExt500 },
] as const;
