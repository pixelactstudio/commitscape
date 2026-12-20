import { FileCode2, Flame, MousePointerClick } from "lucide-react";
import { Face } from "../components/Face";
import { date, grouped, share } from "../format";
import { Badge, Language, Presence } from "../sheet";
import type { Tone } from "../sheet/tones";
import { presenceAt } from "./model";
import type { FileAnswer } from "./protocol";

const ROLES: [string, Tone][] = [
  ["Code", "teal"],
  ["Dependencies", "slate"],
  ["Tests", "sky"],
  ["Docs", "blue"],
  ["CI", "slate"],
];

/** The card a hovered file shows: its name and folder, Role, language and lines, who holds it with their Presence, when it was born and last touched. */
export function FileCard({
  file,
  at,
  holder,
  hotspot,
}: {
  file: FileAnswer;
  at: number;
  holder: { name: string; login: string | null; you: boolean } | null;
  hotspot: number | null;
}) {
  const [role, tone] = ROLES[file.role] ?? ["Code", "teal"];
  const folder = file.path.includes("/")
    ? file.path.slice(0, file.path.lastIndexOf("/")).split("/").join(" / ")
    : "The top of the repository";
  const top = file.ever[0];
  return (
    <div className="flex w-70 flex-col gap-3 rounded-xl border border-rule-strong bg-canvas px-3.5 pt-3.5 pb-3 shadow-lg">
      <div className="flex flex-col gap-0.5">
        <span className="flex items-center gap-2">
          <FileCode2 size={16} aria-hidden className="shrink-0 text-ink-2" />
          <span className="min-w-0 flex-1 truncate t-body-m text-ink">
            {file.name || file.path.split("/").pop()}
          </span>
          {hotspot !== null && (
            <span className="flex items-center gap-1 text-ink-2">
              <Flame size={14} aria-hidden />
              <span className="t-small-m">Hotspot #{hotspot}</span>
            </span>
          )}
        </span>
        <span className="truncate t-small text-ink-3">{folder}</span>
      </div>
      <span className="flex items-center gap-2.5">
        <Badge tone={tone}>{role}</Badge>
        {file.language && <Language name={file.language} />}
        {file.lines !== null && (
          <span className="t-small text-ink-2">{grouped(file.lines)} lines</span>
        )}
      </span>
      <span aria-hidden className="h-px bg-rule" />
      <div className="flex flex-col gap-2">
        <span className="t-micro text-ink-3">Held by</span>
        {holder && top ? (
          <>
            <span className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2">
                <Face login={holder.login} name={holder.name} size={24} decorative />
                <span className="truncate t-body-m text-ink">
                  {holder.you ? "You" : holder.name}
                </span>
              </span>
              <Presence of={presenceAt(file.seen, at)} />
            </span>
            <span className="flex items-baseline gap-1.5">
              <span className="t-small-m text-ink">{share(top.commits, file.commits)}</span>
              <span className="t-small text-ink-3">
                of its {grouped(file.commits)} {file.commits === 1 ? "commit" : "commits"}
              </span>
            </span>
          </>
        ) : (
          <span className="t-small text-ink-3">No one: only bots and bulk commits touched it</span>
        )}
      </div>
      <span aria-hidden className="h-px bg-rule" />
      <dl className="m-0 flex flex-col">
        <div className="flex h-6 items-center justify-between">
          <dt className="t-small text-ink-3">Born</dt>
          <dd className="m-0 t-small-m text-ink">{date(file.born)}</dd>
        </div>
        <div className="flex h-6 items-center justify-between">
          <dt className="t-small text-ink-3">Last touched</dt>
          <dd className="m-0 t-small-m text-ink">
            {file.lastTouch !== null ? date(file.lastTouch) : "Never since"}
          </dd>
        </div>
      </dl>
      <span className="flex items-center gap-1.5 text-ink-3">
        <MousePointerClick size={12} aria-hidden />
        <span className="t-micro">Click to open it in Code</span>
      </span>
    </div>
  );
}
