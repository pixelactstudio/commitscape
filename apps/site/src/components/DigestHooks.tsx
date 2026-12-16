import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Rows, SecHead, Section } from "@commitscape/ui/sheet";
import { dropDigestHook, getDigestHook, makeFeedAddress, setDigestHook } from "#/functions/digest";

const FIELD =
  "h-[26px] min-w-0 flex-1 rounded-md border border-rule-strong bg-canvas px-2.5 t-small text-ink outline-none placeholder:text-ink-4 focus:border-ink-3";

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
  const failed = (save.error ?? drop.error)?.message;
  return (
    <Section last label="Elsewhere">
      <div className="flex w-full flex-col gap-4">
        <SecHead
          title="Elsewhere"
          sub="Read each week's digest in a feed reader, Slack or Discord."
        />
        <Rows>
          <div className="flex flex-col gap-1 py-2">
            <span className="t-body text-ink">RSS feed</span>
            <span className="t-small text-ink-3">
              The address opens only this repository's digest, for anyone who has it. Revoke the
              "RSS feeds" token on your account page to stop every feed of yours.
            </span>
            {feed.data ? (
              <code className="t-mono break-all text-ink-2">{feed.data}</code>
            ) : (
              <div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => feed.mutate()}
                  disabled={feed.isPending}
                >
                  Show the feed address
                </Button>
              </div>
            )}
            {feed.error && <span className="t-small text-ink-3">{feed.error.message}</span>}
          </div>
          <div className="flex flex-col gap-2 py-2">
            <span className="t-body text-ink">Slack or Discord</span>
            {hook ? (
              <div className="flex flex-wrap items-center gap-3">
                <span className="t-small text-ink-2">{`${hook.kind === "slack" ? "Slack" : "Discord"}: ${hook.hint}`}</span>
                {hook.failure && (
                  <span className="t-small text-ink-3">{`Last try failed: ${hook.failure}`}</span>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => drop.mutate()}
                  disabled={drop.isPending}
                >
                  Stop
                </Button>
              </div>
            ) : (
              <span className="t-small text-ink-3">
                Each Monday, last week's digest is posted to an incoming webhook you give.
              </span>
            )}
            <form
              className="flex flex-col gap-2 sm:flex-row sm:items-center"
              onSubmit={(e) => {
                e.preventDefault();
                if (url.trim()) save.mutate(url.trim());
              }}
            >
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                aria-label="Incoming webhook address"
                placeholder="https://hooks.slack.com/services/…"
                type="url"
                autoComplete="off"
                maxLength={500}
                className={FIELD}
              />
              <Button
                size="sm"
                variant="primary"
                type="submit"
                disabled={!url.trim() || save.isPending}
              >
                {hook ? "Replace" : "Send it weekly"}
              </Button>
            </form>
            {failed && <span className="t-small text-ink-3">{failed}</span>}
          </div>
        </Rows>
      </div>
    </Section>
  );
}
