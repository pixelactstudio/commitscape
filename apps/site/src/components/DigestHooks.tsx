import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { reasonOf } from "@commitscape/ui/arriving";
import { Button, Pane, PaneHeader, TextField } from "@commitscape/ui/ds";
import { dropDigestHook, getDigestHook, makeFeedAddress, setDigestHook } from "#/functions/digest";

/** Where else a repository's weekly digest goes: an RSS feed whose address opens only this repository, and one Slack or Discord webhook of theirs, never shown back in full. */
export function DigestHooks({ owner, repo }: { owner: string; repo: string }) {
  const client = useQueryClient();
  const queryKey = ["digest-hook", owner, repo];
  const { data } = useQuery({
    queryKey,
    queryFn: () => getDigestHook({ data: { owner, repo } }),
  });
  const [url, setUrl] = useState("");
  const done = () => {
    setUrl("");
    void client.invalidateQueries({ queryKey });
  };
  const save = useMutation({
    mutationFn: (to: string) => setDigestHook({ data: { owner, repo, url: to } }),
    onSuccess: done,
  });
  const drop = useMutation({
    mutationFn: () => dropDigestHook({ data: { owner, repo } }),
    onSuccess: done,
  });
  const feed = useMutation({
    mutationFn: () => makeFeedAddress({ data: { owner, repo } }),
  });
  const hook = data?.hook ?? null;
  const broke = save.error ?? drop.error;
  const failed = broke ? reasonOf(broke) : undefined;
  return (
    <Pane>
      <PaneHeader
        title="Elsewhere"
        note="Read each week's digest in a feed reader, Slack or Discord."
      />
      <div className="flex flex-col divide-y divide-line-subtle">
        <div className="flex flex-col gap-1.5 pb-4">
          <span className="type-body-14-medium text-primary">RSS feed</span>
          <span className="type-small-13 text-secondary">
            The address opens only this repository's digest, for anyone who has it. Revoke the "RSS
            feeds" token on your account page to stop every feed of yours.
          </span>
          {feed.data ? (
            <code className="type-code-12 break-all text-secondary">{feed.data}</code>
          ) : (
            <div>
              <Button onClick={() => feed.mutate()} loading={feed.isPending}>
                Show the feed address
              </Button>
            </div>
          )}
          {feed.error && <span className="type-small-13 text-act">{reasonOf(feed.error)}</span>}
        </div>
        <div className="flex flex-col gap-2 pt-4">
          <span className="type-body-14-medium text-primary">Slack or Discord</span>
          {hook ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="type-small-13 text-secondary">{`${hook.kind === "slack" ? "Slack" : "Discord"}: ${hook.hint}`}</span>
              {hook.failure && (
                <span className="type-small-13 text-act">{`Last try failed: ${hook.failure}`}</span>
              )}
              <Button onClick={() => drop.mutate()} loading={drop.isPending}>
                Stop
              </Button>
            </div>
          ) : (
            <span className="type-small-13 text-secondary">
              Each Monday, last week's digest is posted to an incoming webhook you give.
            </span>
          )}
          <form
            className="flex flex-col gap-2 sm:flex-row sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              if (url.trim()) save.mutate(url.trim());
            }}
          >
            <TextField
              label="Incoming webhook address"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://hooks.slack.com/services/…"
              type="url"
              autoComplete="off"
              maxLength={500}
              error={failed}
            />
            <Button variant="primary" type="submit" disabled={!url.trim() || save.isPending}>
              {hook ? "Replace" : "Send it weekly"}
            </Button>
          </form>
        </div>
      </div>
    </Pane>
  );
}
