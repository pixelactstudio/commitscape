import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  deleteToken,
  readShared,
  reportSource,
  unlock,
  type Report,
  type Shared,
} from "@commitscape/data";
import {
  App,
  queryOf,
  SCREEN_SKELETONS,
  ScreenColumn,
  screensOf,
  searcher,
  SourceContext,
  toRoute,
  toSearch,
  Workspace,
  type Go,
  type Route as Where,
  type WorkspaceSlots,
} from "@commitscape/ui";
import { LinkClosed } from "@commitscape/ui/arriving";
import { Button, Command, Notice } from "@commitscape/ui/ds";
import { SharedBundle } from "#/components/shared/SharedBundle";
import { shareKey } from "#/share-key";
import { track } from "#/lib/analytics";

export const Route = createFileRoute("/s/$id")({
  staticData: { frame: "workspace" },
  validateSearch: (search: Record<string, unknown>) => toSearch(search),
  head: () => ({
    meta: [{ title: "A Shared Report · commitscape" }, { name: "robots", content: "noindex" }],
  }),
  component: SharedReport,
});

type State =
  | { kind: "opening" }
  | { kind: "open"; shared: Shared; madeAt: number; expiresAt: number }
  | { kind: "deleted" }
  | { kind: "expired" }
  | { kind: "error"; words: string };

const clock = (at: Date) => at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

const onDay = (at: Date) => at.toLocaleDateString("en-GB", { day: "numeric", month: "long" });

/** A moment of the link's life in the reader's own time: "18:20 today". */
function moment(seconds: number): string {
  const at = new Date(seconds * 1000);
  const today = new Date();
  const tomorrow = new Date(today.getTime() + 86_400_000);
  if (at.toDateString() === today.toDateString()) return `${clock(at)} today`;
  if (at.toDateString() === tomorrow.toDateString()) return `${clock(at)} tomorrow`;
  return `${clock(at)} on ${onDay(at)}`;
}

function madeWords(seconds: number): string {
  const at = new Date(seconds * 1000);
  return at.toDateString() === new Date().toDateString()
    ? `Made today, ${clock(at)}`
    : `Made ${onDay(at)}, ${clock(at)}`;
}

function MakeOne() {
  return (
    <div className="flex flex-col gap-2.5 rounded-lg border border-line-default bg-surface-sheet p-3">
      <p className="type-small-13 text-primary">
        Make one of your own, in any folder with git in it.
      </p>
      <Command text="npx commitscape" />
    </div>
  );
}

/** A Shared Report: unlocked in the browser with the key in the link's fragment, then every screen of it. */
function SharedReport() {
  const { id } = Route.useParams();
  const where = toRoute(Route.useSearch());
  const navigate = useNavigate({ from: Route.fullPath });
  const go = (change: Partial<Where>, replace = false) =>
    void navigate({
      search: (prev) => toSearch({ ...prev, ...change }),
      replace,
      resetScroll: false,
    });
  const [state, setState] = useState<State>({ kind: "opening" });
  const [deleting, setDeleting] = useState<"busy" | { failed: string } | null>(null);

  useEffect(() => {
    const key = shareKey();
    let current = true;
    const set = (s: State) => current && setState(s);
    if (!key) {
      set({
        kind: "error",
        words:
          "This link has lost its key: the part after # is missing or cut short. Ask for the whole link.",
      });
      return;
    }
    (async () => {
      const answer = await fetch(`/api/shares/${encodeURIComponent(id)}`);
      if (answer.status === 410) return set({ kind: "expired" });
      if (!answer.ok)
        return set({
          kind: "error",
          words: "There is no Shared Report here: it was deleted, or never made.",
        });
      const expiresAt = Number(answer.headers.get("x-expires-at") ?? 0);
      const madeAt = Number(answer.headers.get("x-made-at") ?? 0);
      let plain: Uint8Array;
      try {
        plain = await unlock(key, new Uint8Array(await answer.arrayBuffer()));
      } catch {
        track("shared report unlocked", { ok: false });
        return set({
          kind: "error",
          words:
            "This Shared Report could not be unlocked: the link’s key is not its key, or what is stored was changed.",
        });
      }
      const shared = await readShared(plain);
      track("shared report unlocked", { ok: true, bytes: plain.byteLength, kind: shared.kind });
      set({ kind: "open", shared, madeAt, expiresAt });
    })().catch((e: Error) => set({ kind: "error", words: e.message }));
    return () => {
      current = false;
    };
  }, [id]);

  const remove = async () => {
    const key = shareKey();
    if (!key) return;
    setDeleting("busy");
    const answer = await fetch(`/api/shares/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { "x-delete-token": await deleteToken(key) },
    });
    if (answer.ok) setState({ kind: "deleted" });
    else
      setDeleting({
        failed: ((await answer.json()) as { error?: string }).error ?? "It could not be deleted.",
      });
  };

  const Opening = SCREEN_SKELETONS[where.screen];
  const link = (r: Where) =>
    `/s/${encodeURIComponent(id)}${queryOf(r)}${typeof window === "undefined" ? "" : window.location.hash}`;
  if (state.kind === "open") {
    const lock = (
      <Notice
        kind="private"
        wrap
        action={[
          { label: "What that means", href: "/privacy#shared" },
          {
            label: deleting === "busy" ? "Deleting…" : "Delete it now",
            onClick: () => void remove(),
          },
        ]}
      >
        {deleting && deleting !== "busy"
          ? deleting.failed
          : `Somebody made this on their own machine. Whoever has the address can read it, until ${moment(state.expiresAt)}.`}
      </Notice>
    );
    return (
      <SharedBundle
        id={id}
        shared={state.shared}
        actions={
          <Button variant="harm" loading={deleting === "busy"} onClick={() => void remove()}>
            Delete it now
          </Button>
        }
        report={(report) => (
          <OpenReport
            id={id}
            report={report}
            madeAt={state.madeAt}
            lock={lock}
            where={where}
            go={go}
            link={link}
          />
        )}
      />
    );
  }
  if (state.kind === "opening") {
    const slots: WorkspaceSlots = {
      label: "A Shared Report",
      owner: "A Shared Report",
      name: "Unlocking…",
      build: { state: "running", title: "Unlocking it in this browser", progress: null },
      visitor: { bar: false, note: <MakeOne /> },
      link,
    };
    return (
      <Workspace slots={slots} route={where} screens={screensOf(false)} weeks={null}>
        <div aria-busy="true" aria-label="Unlocking">
          <ScreenColumn wide={where.screen === "universe"}>
            <Opening />
          </ScreenColumn>
        </div>
      </Workspace>
    );
  }
  if (state.kind === "deleted")
    return (
      <LinkClosed
        title="Deleted"
        words="This link no longer opens anything. Anyone who had it now sees that it is gone."
      />
    );
  if (state.kind === "expired")
    return (
      <LinkClosed
        title="This link has closed"
        words="This Shared Report has expired. What it opened is deleted. Ask whoever sent it for a new one."
      />
    );
  return <LinkClosed title="This Shared Report did not open" words={state.words} />;
}

function OpenReport({
  id,
  report,
  madeAt,
  lock,
  where,
  go,
  link,
}: {
  id: string;
  report: Report;
  madeAt: number;
  lock: ReactNode;
  where: Where;
  go: Go;
  link: (r: Where) => string;
}) {
  const source = useMemo(() => reportSource(report, `share:${id}`, searcher), [report, id]);
  const name = source.meta.name;
  const [owner = "A Shared Report", repoName = name] = name.includes("/")
    ? name.split("/")
    : ["A Shared Report", name];
  const slots: WorkspaceSlots = {
    label: name,
    owner,
    name: repoName,
    visibility: "Shared",
    build: { state: "built", title: madeAt ? madeWords(madeAt) : "A Shared Report" },
    visitor: { bar: false, note: <MakeOne /> },
    link,
  };
  return (
    <SourceContext value={source}>
      <App route={where} go={go} slots={slots} notice={lock} />
    </SourceContext>
  );
}
