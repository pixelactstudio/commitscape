import type { ReactNode } from "react";
import { ArrowRight, Eye, MousePointerClick } from "lucide-react";
import type { FolderOwners, Island } from "@commitscape/data";
import { Face } from "../components/Face";
import { compact, grouped, share } from "../format";
import { Badge, Meter, Segmented, ShareBar, Skel } from "../sheet";
import { Button } from "../sheet/controls";
import { LENSES, type LensName } from "./lenses";
import type { KeyDef } from "./model";

/** A hex in a key's colour; faded when no file has the colour right now. */
export function HexMark({ colour, faded = false }: { colour: string; faded?: boolean }) {
  return (
    <svg width="12" height="13" viewBox="0 0 12 13" aria-hidden className="shrink-0">
      <path
        d="M6 0.6 L10.9 3.45 V9.15 L6 12 L1.1 9.15 V3.45 Z"
        fill={colour}
        fillOpacity={faded ? 0.3 : 1}
      />
    </svg>
  );
}

/** The switch that picks what the map's colours mean. */
export function ColourBy({ lens, onLens }: { lens: LensName; onLens: (l: LensName) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="t-small text-ink-3">Colour each file by</span>
      <Segmented
        label="Colour each file by"
        value={lens}
        onChange={onLens}
        options={LENSES.map((l) => ({ value: l.value, label: l.label }))}
        className="self-start"
      />
    </div>
  );
}

/** How many files stand at the replay's time, with what came before. */
export function Figure({ value, unit, sub }: { value: number; unit: string; sub: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="flex items-baseline gap-1.5">
        <span className="t-figure-l text-ink tabular-nums">{grouped(value)}</span>
        <span className="t-body text-ink-3">{unit}</span>
      </span>
      <span className="t-small text-ink-3">{sub}</span>
    </div>
  );
}

/** The key beside the map: the question its colours answer, a share bar and a row a colour with the count and share of files in it; a row lights only its files. */
export function KeyBlock({
  def,
  counts,
  only,
  onOnly,
  lit,
}: {
  def: KeyDef;
  counts: readonly number[];
  only: number | null;
  onOnly: (row: number | null) => void;
  lit: ReactNode;
}) {
  const total = counts.reduce((a, b) => a + b, 0);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h2 className="m-0 t-h2 text-ink">{def.title}</h2>
        <p className="m-0 t-small text-ink-2 text-pretty">{def.sub}</p>
      </div>
      <ShareBar
        parts={def.rows.map((r, k) => ({
          value: counts[k] ?? 0,
          colour: r.colour,
          label: r.label,
        }))}
      />
      <div className="flex flex-col">
        {def.rows.map((r, k) => {
          const n = counts[k] ?? 0;
          const zero = n === 0;
          const on = only === k;
          return (
            <button
              key={r.label}
              type="button"
              aria-pressed={on}
              disabled={zero && !on}
              onClick={() => onOnly(on ? null : k)}
              className={`plain-button focus-ring flex h-[30px] items-center gap-2.5 rounded-md px-1.5 text-start enabled:hover:bg-hover ${on ? "bg-hover shadow-[inset_0_0_0_1px_var(--line-strong)]" : ""}`}
            >
              <HexMark colour={r.colour} faded={zero} />
              <span
                className={`min-w-0 flex-1 truncate t-body ${zero ? "text-ink-4" : "text-ink"}`}
              >
                {r.label}
              </span>
              <span
                className={`w-11 text-end t-body-m tabular-nums ${zero ? "text-ink-4" : "text-ink"}`}
              >
                {grouped(n)}
              </span>
              <span
                className={`w-8 text-end t-small tabular-nums ${zero ? "text-ink-4" : "text-ink-3"}`}
              >
                {zero ? "0%" : share(n, total)}
              </span>
            </button>
          );
        })}
      </div>
      {only === null ? (
        <span className="flex items-center gap-1.5 text-ink-3">
          <MousePointerClick size={12} aria-hidden />
          <span className="t-micro">Click a row to light only its files</span>
        </span>
      ) : (
        <div className="flex items-center gap-2 rounded-lg bg-sunken py-2 ps-2.5 pe-1">
          <Eye size={14} aria-hidden className="shrink-0 text-ink-2" />
          <span className="min-w-0 flex-1 t-small text-ink-2 text-pretty">{lit}</span>
          <Button variant="ghost" size="sm" onClick={() => onOnly(null)}>
            Show all
          </Button>
        </div>
      )}
    </div>
  );
}

/** One person holds every file: the map opens on Staleness, and says why. */
export function OneHolder({
  name,
  login,
  you,
  files,
}: {
  name: string;
  login: string | null;
  you: boolean;
  files: number;
}) {
  return (
    <div className="flex items-center gap-2.5 rounded-lg bg-brand-50 px-3 py-2.5">
      <Face login={login} name={name} size={24} decorative />
      <span className="flex min-w-0 flex-col">
        <span className="t-body-m text-ink">
          {you ? "You hold" : `${name} holds`} all {grouped(files)} files
        </span>
        <span className="t-small text-ink-3">So the map opens on Staleness</span>
      </span>
    </div>
  );
}

const FOLDER_KEY: Record<LensName, string> = {
  holder: "Who holds its",
  role: "What its",
  stale: "When its",
  language: "What its",
};
const FOLDER_KEY_END: Record<LensName, string> = {
  holder: "files",
  role: "files are for",
  stale: "files last changed",
  language: "files are written in",
};

type Who = { name: string; login: string | null; you: boolean };

function names(people: readonly Who[]): string {
  const words = people.map((p) => (p.you ? "You" : p.name));
  return words.length <= 1
    ? (words[0] ?? "")
    : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** A selected folder beside the map: its size and work, its own key, its Bus Factor and owners, and the folders inside it with who holds each. */
export function FolderSide({
  name,
  alive,
  ever,
  when,
  lens,
  def,
  counts,
  owners,
  hotspots,
  inside,
  islands,
  isYou,
  onRisk,
}: {
  name: string;
  alive: number;
  ever: number;
  when: string;
  lens: LensName;
  def: KeyDef;
  counts: readonly number[];
  owners: FolderOwners | null;
  hotspots: number | null;
  inside: readonly FolderOwners[];
  islands: readonly Island[];
  isYou: (p: { id: number; login: string | null }) => boolean;
  onRisk: () => void;
}) {
  const who = (p: { id: number; name: string; login: string | null }): Who => ({
    name: p.name,
    login: p.login,
    you: isYou(p),
  });
  const held = owners?.owners.slice(0, Math.max(1, owners.bus_factor)) ?? [];
  const heldShare = held.reduce((s, o) => s + o.share, 0);
  return (
    <>
      <div className="flex flex-col gap-1">
        <h2 className="m-0 text-[20px] leading-[26px] font-semibold tracking-[-0.02em] text-ink">
          {name}
        </h2>
        <span className="t-small text-ink-3">
          {grouped(alive)} files {when}, {grouped(ever)} ever
          {owners && owners.lines > 0 ? ` · ${compact(owners.lines)} code lines` : ""}
        </span>
        {(hotspots !== null || owners) && (
          <span className="t-small text-ink-3">
            {[
              hotspots !== null
                ? `${grouped(hotspots)} ${hotspots === 1 ? "Hotspot" : "Hotspots"}`
                : null,
              owners ? `${grouped(owners.commits)} commits in all time` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <span className="t-small-m text-ink-2">
          {FOLDER_KEY[lens]} {grouped(alive)} {FOLDER_KEY_END[lens]}
        </span>
        <ShareBar
          parts={def.rows.map((r, k) => ({
            value: counts[k] ?? 0,
            colour: r.colour,
            label: r.label,
          }))}
        />
        <div className="flex flex-wrap gap-x-3.5 gap-y-1">
          {def.rows.map((r, k) => {
            const n = counts[k] ?? 0;
            return (
              <span key={r.label} className="flex h-[22px] items-center gap-1.5">
                <HexMark colour={r.colour} faded={n === 0} />
                <span className={`t-small ${n ? "text-ink-2" : "text-ink-4"}`}>{r.short}</span>
                <span className={`t-small-m tabular-nums ${n ? "text-ink" : "text-ink-4"}`}>
                  {grouped(n)}
                </span>
              </span>
            );
          })}
        </div>
      </div>
      {owners && owners.owners.length > 0 && (
        <>
          <span aria-hidden className="h-px bg-rule" />
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-[10px] bg-sunken t-figure-l text-ink">
                {owners.bus_factor}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="t-body-m text-ink">Bus Factor</span>
                <span className="t-small text-ink-3 text-pretty">
                  {names(held.map((o) => who(o.person)))} made {Math.round(heldShare * 100)}% of its
                  commits
                </span>
              </span>
            </div>
            <div className="flex flex-col">
              {owners.owners.slice(0, 3).map((o) => {
                const w = who(o.person);
                return (
                  <div key={o.person.id} className="flex h-7 items-center gap-2">
                    <Face login={w.login} name={w.name} size={20} decorative />
                    <span className="min-w-0 flex-1 truncate t-small text-ink">
                      {w.you ? "You" : w.name}
                    </span>
                    <Meter
                      value={o.share}
                      tone={w.you ? "brand" : o.state}
                      width={40}
                      label={`${w.name}, ${Math.round(o.share * 100)}% of its commits`}
                    />
                    <span className="w-9 text-end t-small-m text-ink tabular-nums">
                      {Math.round(o.share * 100)}%
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
      {inside.length > 0 && (
        <>
          <span aria-hidden className="h-px bg-rule" />
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="t-small-m text-ink-2">Inside {name}</span>
              <button
                type="button"
                onClick={onRisk}
                className="plain-button focus-ring inline-flex items-center gap-1 t-small-m text-ink-2 hover:text-ink"
              >
                Open in Risk
                <ArrowRight size={14} aria-hidden />
              </button>
            </div>
            <div className="flex flex-col">
              {inside.slice(0, 5).map((f) => {
                const top = f.owners[0];
                const sub = f.folder.replace(/\/$/, "").split("/").pop() ?? f.folder;
                const island = islands.some((i) => i.folder === f.folder);
                return (
                  <div key={f.folder} className="flex h-[30px] items-center gap-2">
                    <span className="w-19 truncate font-mono text-[12.5px] font-medium text-ink">
                      {sub}
                    </span>
                    {top ? (
                      <>
                        <Face
                          login={top.person.login}
                          name={top.person.name}
                          size={16}
                          decorative
                        />
                        <span className="min-w-0 flex-1 truncate t-small text-ink">
                          {isYou(top.person) ? "You" : top.person.name}
                        </span>
                        {island && <Badge tone="active">Island</Badge>}
                        <span className="w-8 text-end t-small-m text-ink tabular-nums">
                          {Math.round(top.share * 100)}%
                        </span>
                      </>
                    ) : (
                      <span className="flex-1 t-small text-ink-3">No main owner</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </>
  );
}

/** The key's place while the Atlas loads. */
export function KeySkeleton() {
  return (
    <>
      <div className="flex flex-col gap-2">
        <Skel w={120} h={10} />
        <Skel h={26} />
      </div>
      <Skel w={140} h={24} />
      <span aria-hidden className="h-px bg-rule" />
      <div className="flex flex-col gap-3">
        <Skel w={150} h={14} />
        <Skel h={8} />
        {[0, 1, 2, 3, 4].map((k) => (
          <div key={k} className="flex h-[30px] items-center gap-2.5">
            <Skel w={12} h={13} />
            <Skel w={110} h={10} />
            <span className="flex-1" />
            <Skel w={30} h={10} />
          </div>
        ))}
      </div>
    </>
  );
}
