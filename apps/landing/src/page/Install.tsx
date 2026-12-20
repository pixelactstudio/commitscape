import { APP_URL } from "../env";
import { InstallPicker } from "./InstallPicker";
import { SectionHead } from "./layout";

const HOST = new URL(APP_URL).host;

const ASK: [string, string][] = [
  ["commitscape risk", "Where the code is fragile, and who can fix it"],
  ["commitscape releases", "Every release, its size and its people"],
  ["commitscape deps --flagged", "Dependencies that are retired or abandoned"],
  ["commitscape health owner/repo", "Whether a project is still alive"],
];

type Line = [string, string][];

const SESSION: Line[] = [
  [
    ["path", "~/code/atlas "],
    ["bright", "$ npx commitscape"],
  ],
  [["", `This uploads atlas's Report to https://${HOST}.`]],
  [["dim", "  It holds file paths, people's names and GitHub logins,"]],
  [["dim", "  and commit subjects. No email addresses."]],
  [["dim", "  It is locked with a key only the link holds."]],
  [["dim", "  The link works for 4 hours."]],
  [
    ["", "Upload it? [Y/n] "],
    ["bright", "y"],
  ],
  [["link", `https://${HOST}/s/k3f9q2x7#0dbf…`]],
  [["", " "]],
  [
    ["path", "~/code/atlas "],
    ["bright", "$ commitscape risk --window 1y"],
  ],
  [
    ["bright", "Hotspots     "],
    ["", "23    9% of the code lines, 41% of the changes"],
  ],
  [
    ["bright", "Bus Factor   "],
    ["", "3     Jordan Ellis, Maya Chen, Priya Nair"],
  ],
  [
    ["bright", "Islands      "],
    ["", "14    one Active person holds each"],
  ],
  [
    ["bright", "No owner     "],
    ["red", "29%"],
    ["", "   of code lines, their owners Quiet or Gone"],
  ],
];

const SHORT: Line[] = [
  [
    ["path", "$ "],
    ["bright", "commitscape risk"],
  ],
  [
    ["bright", "Hotspots    "],
    ["", "23"],
  ],
  [
    ["bright", "Bus Factor  "],
    ["", "3"],
  ],
  [
    ["bright", "Islands     "],
    ["", "14"],
  ],
  [
    ["bright", "No owner    "],
    ["red", "29%"],
    ["", " of lines"],
  ],
];

const TONE: Record<string, string> = {
  "": "",
  dim: "terminal-dim",
  bright: "terminal-bright",
  path: "terminal-path",
  link: "terminal-link",
  red: "text-[#ff7b7b]",
};

/** A terminal with a real session in it. */
function Terminal({ lines, className = "" }: { lines: Line[]; className?: string }) {
  return (
    <figure
      aria-label="A terminal running commitscape"
      className={`terminal m-0 min-w-0 overflow-hidden rounded-xl shadow-lg ${className}`}
    >
      <div className="flex h-9 items-center gap-1.5 px-4">
        <span aria-hidden className="size-2.5 rounded-full bg-white/20" />
        <span aria-hidden className="size-2.5 rounded-full bg-white/20" />
        <span aria-hidden className="size-2.5 rounded-full bg-white/20" />
      </div>
      <pre className="m-0 overflow-x-auto px-5 pt-2 pb-6 font-mono text-[12.5px] leading-[21px]">
        {lines.map((l, i) => (
          <div key={i}>
            {l.map(([tone, text], k) => (
              <span key={k} className={TONE[tone]}>
                {text}
              </span>
            ))}
          </div>
        ))}
      </pre>
    </figure>
  );
}

/** The command line: how to install it, the questions it answers on its own, and a terminal running it. */
export function Install() {
  return (
    <section
      id="cli"
      aria-labelledby="cli-title"
      className="grid scroll-mt-16 items-center gap-8 border-t border-line px-(--frame-inset) py-16 sm:gap-16 sm:py-24 lg:grid-cols-[520px_minmax(0,1fr)]"
    >
      <div className="flex min-w-0 flex-col gap-6 sm:gap-8">
        <SectionHead
          id="cli-title"
          kicker="From your terminal"
          title={
            <>
              <span className="max-sm:hidden">Any repository on your machine, one command</span>
              <span className="sm:hidden">One command, any repository</span>
            </>
          }
          lead="The history is read on your machine. It asks before uploading anything, locks the Report to its link, and opens it in your browser."
        />
        <InstallPicker />
        <div className="flex flex-col gap-2.5 max-sm:hidden">
          <span className="t-small-m text-ink-2">Or ask one question</span>
          {ASK.map(([command, words]) => (
            <div key={command} className="flex items-baseline gap-3">
              <code className="w-56 shrink-0 t-mono-m text-ink">{command}</code>
              <span className="t-small text-ink-3">{words}</span>
            </div>
          ))}
        </div>
      </div>
      <Terminal lines={SESSION} className="max-sm:hidden" />
      <Terminal lines={SHORT} className="sm:hidden" />
    </section>
  );
}
