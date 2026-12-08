import { useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { TextInput } from "@astryxdesign/core/TextInput";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { NOT_IN_REPORT, type HostedHeldIn, type HostedReleased, type Params } from "@commitscape/data";
import { useLazyData, useSource } from "../data";
import { ICON } from "../design/tokens";
import { date, many } from "../format";
import { Panel } from "../kit/layout";
import { Pill, Quiet } from "../kit/primitives";
import { heldAsk } from "./model";

const NEWEST = 200;

function useNewest() {
  const source = useSource();
  return useQuery({
    queryKey: ["release-lookup-commits", source.id],
    queryFn: () => source.commits({ merges: 0, limit: NEWEST }),
    staleTime: Infinity,
    retry: false,
  });
}

function Held({ label, held, onTag }: { label: string; held: HostedHeldIn | null; onTag: (tag: string) => void }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="type-label">{label}</span>
      {held ? (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <button type="button" onClick={() => onTag(held.name)} className="plain-button inline-link mono type-ui text-primary">
            {held.name}
          </button>
          {held.channel === "pre-release" && <Pill tone="quiet">pre-release</Pill>}
          <span className="type-caption tnum">
            tagged {date(held.time)}
            {held.days !== null ? `, ${many(held.days, "day", "days")} after the commit` : ""}
          </span>
          {held.github?.url && (
            <a href={held.github.url} target="_blank" rel="noreferrer" className="inline-link type-caption">
              GitHub release
            </a>
          )}
        </span>
      ) : (
        <span className="type-caption">None yet</span>
      )}
    </div>
  );
}

function Answer({ params, onTag }: { params: Params; onTag: (tag: string) => void }) {
  const { data, error } = useLazyData<HostedReleased>("/api/released", params);
  if (error === NOT_IN_REPORT) return <Quiet>This Shared Report holds the answer for its 100 newest commits; on the Site any commit can be looked up.</Quiet>;
  if (error) return <Quiet>{error}</Quiet>;
  if (!data) return <Skeleton height={64} />;
  return (
    <div aria-label="Release found" role="group" className="flex flex-col gap-3">
      <p className="m-0 flex flex-wrap items-baseline gap-x-2 type-ui">
        {data.pull && (
          <a href={data.pull.url} target="_blank" rel="noreferrer" className="inline-link tnum">
            #{data.pull.number}
          </a>
        )}
        <code className="mono type-caption">{data.commit.slice(0, 10)}</code>
        <span className="min-w-0 text-primary">{data.pull?.title ?? data.subject}</span>
        <span className="type-caption tnum">{date(data.time)}</span>
        {!data.mainline && <Pill tone="quiet">off the default branch</Pill>}
      </p>
      <div className="grid gap-3 @min-[40rem]:grid-cols-2">
        <Held label="First stable release of the main family" held={data.stable} onTag={onTag} />
        <Held label="First tag of any family or channel" held={data.any} onTag={onTag} />
      </div>
      <p className="m-0 type-caption">{data.why ?? `${many(data.tags, "tag holds", "tags hold")} this commit.`}</p>
    </div>
  );
}

/** Which release first holds a commit or a pull request, asked by sha or `#123`; the asked value lives in the address. */
export function Lookup({ held, anyPair, onHeld, onTag }: { held: string | undefined; anyPair: boolean; onHeld: (text: string | undefined) => void; onTag: (tag: string) => void }) {
  const [text, setText] = useState(held ?? "");
  const ask = heldAsk(held);
  const newest = useNewest();
  const rows = newest.data?.rows ?? [];
  let params: Params | null = null;
  let note: string | null = null;
  if (held && !ask) note = "Type a commit sha of at least seven characters, or a pull request number like #123.";
  else if (ask && "pull" in ask) {
    if (anyPair) params = { pull: ask.pull };
    else note = "Pull requests are looked up on the Site, where they are stored; here, type a commit sha.";
  } else if (ask) {
    const full = anyPair || ask.sha.length === 40 ? ask.sha : rows.find((r) => r.sha.startsWith(ask.sha))?.sha;
    if (full) params = { sha: full };
    else if (newest.isPending) note = null;
    else note = "This Shared Report holds the answer for its 100 newest commits; that sha is not one of them.";
  }
  return (
    <Panel title="Which release holds it" description="The first release that holds a commit or a pull request, over the whole history">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          onHeld(text.trim() || undefined);
        }}
      >
        <div className="min-w-0 flex-1">
          <TextInput label="Commit sha or pull request" isLabelHidden placeholder="A commit sha, or #123" value={text} onChange={setText} hasClear width="100%" autoComplete="off" startIcon={<Search size={ICON.sm} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />} />
        </div>
        <Button label="Look up" variant="secondary" size="md" type="submit" />
      </form>
      {rows.length > 0 && !held && (
        <div className="flex flex-col gap-1.5">
          <span className="type-caption">Or one of the newest commits:</span>
          <ul aria-label="Newest commits" className="m-0 flex list-none flex-wrap gap-1.5 p-0">
            {rows.slice(0, 5).map((r) => (
              <li key={r.sha}>
                <button
                  type="button"
                  onClick={() => {
                    setText(r.sha.slice(0, 10));
                    onHeld(r.sha.slice(0, 10));
                  }}
                  className="plain-button row-hover flex max-w-72 items-center gap-2 rounded-md border border-line px-2 py-1 type-caption"
                >
                  <code className="mono">{r.sha.slice(0, 7)}</code>
                  <span className="truncate text-primary">{r.subject}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {note && <Quiet>{note}</Quiet>}
      {params && <Answer key={JSON.stringify(params)} params={params} onTag={onTag} />}
    </Panel>
  );
}
