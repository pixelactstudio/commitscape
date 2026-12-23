import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useRouteContext, useRouter } from "@tanstack/react-router";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/react/alert-dialog";
import { CircleAlert, Copy, LibraryBig, LogOut, Plug, Plus, Trash2 } from "lucide-react";
import { COPY_WORDS, PRODUCT, type PrivateShow } from "@commitscape/data";
import {
  Avatar,
  Button,
  GitHubMark,
  Rows,
  SectionState,
  Segmented,
  Skel,
  Toggle,
  cx,
} from "@commitscape/ui/sheet";
import { YouSpace } from "#/components/YouSpace";
import { deleteMe, makeMyToken, revokeMyToken, saveMySettings } from "#/functions/account";
import { deleteMyCopy } from "#/functions/copies";
import { setPrivateWork } from "#/functions/dashboard";
import { saveMyChoices } from "#/functions/standings";
import { useAnalytics } from "#/integrations/posthog";
import { forgetPerson } from "#/lib/analytics";
import { signOut as endSession } from "#/lib/auth-client";
import { myCopiesQuery } from "#/lib/copies";
import { forgetViewer } from "#/lib/viewer";
import { choicesQuery, dashboardQuery, meQuery, mySettingsQuery, tokensQuery } from "#/lib/queries";
import { useToast } from "#/lib/toast";

export const Route = createFileRoute("/me")({
  staticData: { frame: "you" },
  loader: async ({ context }) => {
    void context.queryClient.prefetchQuery(dashboardQuery());
    await Promise.all([
      context.queryClient
        .ensureQueryData(meQuery())
        .then((me) => (me ? context.queryClient.ensureQueryData(tokensQuery()) : null)),
      context.queryClient.ensureQueryData(choicesQuery()),
      context.queryClient.ensureQueryData(mySettingsQuery()),
    ]).catch(() => undefined);
  },
  head: () => ({ meta: [{ title: `Settings · ${PRODUCT}` }] }),
  pendingComponent: Me,
  component: Me,
});

type Settings = NonNullable<
  Awaited<ReturnType<ReturnType<typeof mySettingsQuery>["queryFn"] & {}>>
>;
type Change = Parameters<typeof saveMySettings>[0] extends { data: infer D } ? D : never;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (at: number) => {
  const d = new Date(at * 1000);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

function ago(at: number | null): string {
  if (at === null) return "never";
  const s = Math.max(0, Math.floor(Date.now() / 1000) - at);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86_400) return `${Math.round(s / 3600)}h ago`;
  if (s < 2 * 86_400) return "yesterday";
  if (s < 30 * 86_400) return `${Math.round(s / 86_400)} days ago`;
  return day(at);
}

function Group({
  id,
  title,
  sub,
  children,
  last = false,
}: {
  id?: string;
  title: ReactNode;
  sub: ReactNode;
  children: ReactNode;
  last?: boolean;
}) {
  return (
    <>
      <section
        id={id}
        aria-labelledby={id ? `${id}-title` : undefined}
        className="flex scroll-mt-16 flex-col gap-4 py-7 md:flex-row md:gap-10"
      >
        <div className="flex flex-col gap-1 md:w-[300px] md:shrink-0">
          <h2 id={id ? `${id}-title` : undefined} className="m-0 t-h2 text-ink">
            {title}
          </h2>
          <p className="m-0 t-body text-ink-2 text-pretty">{sub}</p>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-3">{children}</div>
      </section>
      {!last && <div role="presentation" className="h-px w-full bg-rule" />}
    </>
  );
}

function Setting({
  label,
  sub,
  children,
}: {
  label: ReactNode;
  sub?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex w-full flex-col gap-2 py-2.5 first:pt-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="t-body-m text-ink">{label}</span>
        {sub && <span className="t-small text-ink-3 text-pretty sm:max-w-[260px]">{sub}</span>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function ListRow({
  icon,
  title,
  meta,
  mono = false,
  right,
}: {
  icon?: ReactNode;
  title: ReactNode;
  meta: ReactNode;
  mono?: boolean;
  right?: ReactNode;
}) {
  return (
    <div className="flex w-full items-center gap-3 py-2.5 first:pt-0">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        {icon && <span className="flex shrink-0 text-ink-3">{icon}</span>}
        <div className="flex min-w-0 flex-col">
          <span className="truncate t-body-m text-ink">{title}</span>
          <span className={cx("truncate text-ink-3", mono ? "t-mono" : "t-small")}>{meta}</span>
        </div>
      </div>
      {right && <div className="flex shrink-0 items-center gap-3">{right}</div>}
    </div>
  );
}

function Alert({ children }: { children: ReactNode }) {
  return (
    <p
      role="alert"
      className="m-0 flex items-start gap-2 rounded-lg bg-presence-gone-bg px-3 py-2 t-small text-presence-gone-ink"
    >
      <CircleAlert size={14} aria-hidden className="mt-0.5 shrink-0" />
      {children}
    </p>
  );
}

function Me() {
  const { user } = useRouteContext({ from: "__root__" });
  const me = useQuery(meQuery());
  const settings = useQuery(mySettingsQuery());
  const choices = useQuery(choicesQuery());
  const router = useRouter();
  const queryClient = useQueryClient();
  const [done, setDone] = useState<string | null>(null);
  const after = async (words: string) => {
    setDone(words);
    forgetViewer();
    queryClient.removeQueries();
    await router.invalidate();
  };
  const signOut = useMutation({
    mutationFn: () => endSession(),
    onSuccess: () => after("Signed out."),
  });
  const mine = me.data;
  const failed = me.isError || settings.isError || choices.isError;
  const ready = mine !== undefined && settings.data !== undefined && choices.data !== undefined;
  const account =
    mine?.user ??
    (user && !done ? { login: user.login ?? null, name: user.name ?? null, avatar: null } : null);
  const retry = () =>
    void Promise.all([
      me.isError && me.refetch(),
      settings.isError && settings.refetch(),
      choices.isError && choices.refetch(),
    ]);
  return (
    <YouSpace title="Settings">
      <div className="flex w-full flex-col px-4 pt-3 pb-10 sm:px-sheet-pad">
        <div className="flex w-full max-w-[880px] flex-col">
          {done && (
            <p
              role="status"
              className="m-0 mt-4 rounded-lg bg-presence-active-bg px-3 py-2 t-body text-presence-active-ink"
            >
              {done}
            </p>
          )}
          {account && (
            <Account
              user={account}
              joined={settings.data?.joined ?? null}
              onSignOut={() => signOut.mutate()}
              signingOut={signOut.isPending}
            />
          )}
          {failed ? (
            <SectionState
              kind="error"
              title="Your settings could not be loaded"
              text="The Site could not reach its database just now. Your account and Sign out still work."
              action={{ label: "Try again", onClick: retry }}
              minHeight={360}
            />
          ) : !ready ? (
            !done && <SettingsSkeleton />
          ) : (
            mine && (
              <>
                <Reading />
                <Email />
                <Privacy />
                <Repositories
                  installations={mine.installations}
                  install={mine.install}
                  tokenLost={mine.tokenLost}
                />
                <SharedLinks />
                <Tokens />
                <AnalyticsGroup />
                <Danger
                  onDone={() =>
                    void after(
                      "Your data is deleted. Everything listed is gone, and you are signed out.",
                    )
                  }
                />
              </>
            )
          )}
        </div>
      </div>
    </YouSpace>
  );
}

const WAITING: [string, string, number][] = [
  ["Reading", "How Reports open for you. Each Report still lets you change them.", 2],
  ["Email", `What ${PRODUCT} may send you. Nothing else is sent.`, 2],
  [
    "Privacy",
    "What other people can see of you, and whether you appear in their Versus and Standings.",
    2,
  ],
  [
    "Repositories",
    "The GitHub App reads them for you. Pin up to six to keep them in the panel.",
    2,
  ],
  ["Tokens", "For the command line and MCP clients. A token acts as you, read-only.", 2],
  ["Analytics", `What ${PRODUCT} may record about how you use it.`, 1],
];

function SettingsSkeleton() {
  return (
    <div aria-busy className="flex flex-col">
      {WAITING.map(([title, sub, n]) => (
        <Group key={title} title={title} sub={sub}>
          <Rows>
            {Array.from({ length: n }, (_, i) => (
              <div key={i} className="flex items-start justify-between gap-4 py-2.5 first:pt-0">
                <div className="flex flex-col gap-2">
                  <Skel w={150} h={12} />
                  <Skel w={i === 0 ? 240 : 200} h={8} />
                </div>
                <Skel w={i === 0 ? 180 : 32} h={26} />
              </div>
            ))}
          </Rows>
        </Group>
      ))}
      <Group
        title="Delete your account"
        sub="Removes your account and what it keeps. Public Reports stay; they belong to their repositories."
        last
      >
        <Skel w={150} h={26} />
      </Group>
    </div>
  );
}

function Account({
  user,
  joined,
  onSignOut,
  signingOut,
}: {
  user: { login: string | null; name: string | null; avatar: string | null };
  joined: number | null;
  onSignOut: () => void;
  signingOut: boolean;
}) {
  const name = user.name ?? user.login ?? "Signed in";
  return (
    <Group
      id="account"
      title="Account"
      sub={`Signed in with GitHub. ${PRODUCT} never posts or writes to GitHub as you.`}
    >
      <div className="flex w-full items-center gap-3">
        <Avatar login={user.login} name={name} size={40} />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate t-body-m text-ink">{name}</span>
          <span className="truncate t-small text-ink-3">
            {user.login ? `@${user.login}` : "GitHub has not told us your username yet"}
            {joined ? ` · signed in since ${day(joined)}` : ""}
          </span>
        </div>
        <Button size="sm" icon={LogOut} onClick={onSignOut} disabled={signingOut}>
          Sign out
        </Button>
      </div>
    </Group>
  );
}

function useSettings() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data } = useSuspenseQuery(mySettingsQuery());
  const save = useMutation({
    mutationFn: (change: Change) => saveMySettings({ data: change }),
    onMutate: (change) => {
      const before = queryClient.getQueryData(mySettingsQuery().queryKey);
      if (before)
        queryClient.setQueryData(mySettingsQuery().queryKey, {
          ...before,
          ...change,
          clock: change.clock
            ? { mode: change.clock.mode, zone: change.clock.zone ?? null }
            : before.clock,
        } as Settings);
      return before;
    },
    onError: (_e, _c, before) => {
      if (before) queryClient.setQueryData(mySettingsQuery().queryKey, before);
    },
    onSuccess: (next) => {
      queryClient.setQueryData(mySettingsQuery().queryKey, next);
      toast("Saved");
    },
  });
  return { settings: data, save };
}

const WINDOWS = [
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
  { value: "1y", label: "12 months" },
  { value: "all", label: "All time" },
] as const;

const CLOCKS = [
  { value: "commits", label: "From commits" },
  { value: "browser", label: "Browser" },
  { value: "utc", label: "UTC" },
] as const;

function browserZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? null;
  } catch {
    return null;
  }
}

function clockWords(settings: Settings | null): string {
  const mode = settings?.clock.mode ?? "commits";
  if (mode === "utc") return "Week rhythms and “your time” use UTC.";
  if (mode === "commits")
    return "Week rhythms and “your time” use the time zone your commits carry.";
  return `Week rhythms and “your time” use ${settings?.clock.zone ?? "your browser’s time zone"}.`;
}

function Reading() {
  const { settings, save } = useSettings();
  const mode = settings?.clock.mode ?? "commits";
  return (
    <Group
      id="reading"
      title="Reading"
      sub="How Reports open for you. Each Report still lets you change them."
    >
      {save.error && <Alert>{save.error.message}</Alert>}
      <Rows>
        <Setting
          label="Window to open with"
          sub="The span every Report opens on; the Window control changes it for the visit."
        >
          <Segmented
            label="Window to open with"
            value={settings?.window ?? "1y"}
            options={WINDOWS}
            onChange={(window) => save.mutate({ window })}
          />
        </Setting>
        <Setting label="Your clock" sub={clockWords(settings)}>
          <Segmented
            label="Your clock"
            value={mode === "zone" ? null : mode}
            options={CLOCKS}
            onChange={(m) => {
              const zone = m === "browser" ? browserZone() : null;
              save.mutate(
                m === "browser" && !zone
                  ? { clock: { mode: "utc" } }
                  : { clock: { mode: m, zone } },
              );
            }}
          />
        </Setting>
      </Rows>
    </Group>
  );
}

const DIGESTS = [
  { value: "off", label: "Off" },
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
] as const;

function Email() {
  const { settings, save } = useSettings();
  const to = settings?.email;
  return (
    <Group
      id="email"
      title="Email"
      sub={
        to
          ? `What ${PRODUCT} may send to ${to}. Nothing else is sent.`
          : `What ${PRODUCT} may send you once GitHub shares an email address with it. Nothing else is sent.`
      }
    >
      <Rows>
        <Setting
          label="A digest of what needs you"
          sub="Review requests, vulnerable dependencies and Hotspots without an owner, in one email."
        >
          <Segmented
            label="A digest of what needs you"
            value={settings?.digest ?? "off"}
            options={DIGESTS}
            onChange={(digest) => save.mutate({ digest })}
            disabled={!to}
          />
        </Setting>
        <Setting label="When a Build finishes" sub="Only for repositories you added.">
          <Toggle
            label="When a Build finishes"
            checked={settings?.buildDone ?? false}
            onChange={(buildDone) => save.mutate({ buildDone })}
            disabled={!to}
          />
        </Setting>
      </Rows>
    </Group>
  );
}

const SHOWS = [
  { value: "hidden", label: "Hidden" },
  { value: "counts", label: "Counts" },
  { value: "named", label: "Named" },
] as const;

function Privacy() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: choices } = useSuspenseQuery(choicesQuery());
  const { data: dashboard } = useQuery(dashboardQuery());
  const repos = dashboard?.privateWork ?? [];
  const choose = useMutation({
    mutationFn: (change: { hidden?: boolean; namePrivate?: boolean }) =>
      saveMyChoices({ data: change }),
    onSuccess: (next) => {
      queryClient.setQueryData(choicesQuery().queryKey, next);
      void queryClient.invalidateQueries({
        predicate: (q) => q.queryKey[0] !== "choices" && q.queryKey[0] !== "my-settings",
      });
      toast("Saved");
    },
  });
  const show = useMutation({
    mutationFn: async (value: PrivateShow) => {
      await saveMyChoices({ data: { namePrivate: value === "named" } }).then((next) =>
        queryClient.setQueryData(choicesQuery().queryKey, next),
      );
      let privateWork = repos;
      for (const r of repos)
        privateWork = await setPrivateWork({ data: { repo: r.repo, show: value } });
      return privateWork;
    },
    onSuccess: (privateWork) => {
      queryClient.setQueryData(dashboardQuery().queryKey, (d) => (d ? { ...d, privateWork } : d));
      void queryClient.invalidateQueries({ queryKey: ["profile"] });
      toast("Saved");
    },
  });
  const current: PrivateShow =
    repos.length > 0
      ? repos.every((r) => r.show === "named")
        ? "named"
        : repos.some((r) => r.show !== "hidden")
          ? "counts"
          : "hidden"
      : choices?.namePrivate
        ? "named"
        : "hidden";
  return (
    <Group
      id="privacy"
      title="Privacy"
      sub="What other people can see of you, and whether you appear in their Versus and Standings."
    >
      {(choose.error ?? show.error) && <Alert>{(choose.error ?? show.error)?.message}</Alert>}
      <Rows>
        <Setting
          label="Stay out of comparisons"
          sub="Hidden: you appear in no Versus and in no one else’s Standings. Your own Profile stays."
        >
          <Toggle
            label="Stay out of comparisons"
            checked={choices?.hidden ?? false}
            disabled={choose.isPending}
            onChange={(hidden) => choose.mutate({ hidden })}
          />
        </Setting>
        <Setting
          label="Private work on your Profile"
          sub="Totals only, or named, from repositories only you can see."
        >
          <Segmented
            label="Private work on your Profile"
            value={show.isPending && show.variables ? show.variables : current}
            options={SHOWS}
            onChange={(v) => show.mutate(v)}
            disabled={show.isPending}
          />
        </Setting>
      </Rows>
    </Group>
  );
}

type Installation = {
  id: number;
  account: string;
  repositories: { name: string; private: boolean; description: string | null }[];
};

function Repositories({
  installations,
  install,
  tokenLost,
}: {
  installations: Installation[];
  install: string | null;
  tokenLost: boolean;
}) {
  const { data: dashboard } = useQuery(dashboardQuery());
  const repos = installations.reduce((n, i) => n + i.repositories.length, 0);
  const accounts = installations.length;
  const pinned = dashboard?.repositories.filter((r) => r.pinned).length ?? 0;
  return (
    <Group
      id="repositories"
      title="Repositories"
      sub="The GitHub App reads them for you. Pin up to six to keep them in the panel."
    >
      {tokenLost && (
        <Alert>
          GitHub no longer accepts this sign-in for reading your repositories. Sign out and in again
          to see them.
        </Alert>
      )}
      <Rows>
        <ListRow
          icon={<LibraryBig size={14} aria-hidden />}
          title={
            accounts === 0
              ? "No repositories yet"
              : `${repos} ${repos === 1 ? "repository" : "repositories"} in ${accounts} ${accounts === 1 ? "account" : "accounts"}`
          }
          meta={
            accounts === 0
              ? "Choose repositories in the GitHub App to see their Reports."
              : `${installations.map((i) => i.account).join(", ")}${pinned > 0 ? ` · ${pinned} pinned` : ""}`
          }
          right={
            accounts > 0 && (
              <Button size="sm" href="/repositories">
                Open Repositories
              </Button>
            )
          }
        />
        <ListRow
          icon={<Plug size={14} aria-hidden />}
          title={`The ${PRODUCT} GitHub App`}
          meta={
            accounts === 0
              ? "Not installed yet · it reads, and never writes"
              : `On ${accounts} ${accounts === 1 ? "account" : "accounts"} · it reads, and never writes`
          }
          right={
            install && (
              <Button size="sm" icon={GitHubMark} href={install} external>
                {accounts === 0 ? "Install on GitHub" : "Manage on GitHub"}
              </Button>
            )
          }
        />
      </Rows>
    </Group>
  );
}

/** Everything the person shared with a link, each deleted on its own; plain until the design dresses it. */
function SharedLinks() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: made = [], isPending, error } = useQuery(myCopiesQuery());
  const remove = useMutation({
    mutationFn: (id: string) => deleteMyCopy({ data: { id } }),
    onSuccess: () => {
      toast("Deleted. The link opens nothing now.");
      void queryClient.invalidateQueries({ queryKey: myCopiesQuery().queryKey });
    },
  });
  const failed = error ?? remove.error;
  return (
    <Group
      id="shared-links"
      title="Shared links"
      sub="What you shared, as it was when you shared it. Anybody with the link can open it until you delete it, or what it shows stops being public."
    >
      {failed && <Alert>{failed.message}</Alert>}
      {made.length > 0 && (
        <Rows>
          {made.map((c) => (
            <ListRow
              key={c.id}
              title={c.ended ? c.title : <a href={c.path}>{c.title}</a>}
              meta={`${COPY_WORDS[c.kind]}, ${ago(c.at)}${c.ended ? ", opens nothing: no longer public" : ""}`}
              right={
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => remove.mutate(c.id)}
                  disabled={remove.isPending && remove.variables === c.id}
                >
                  Delete<span className="sr-only"> the link to {c.title}</span>
                </Button>
              }
            />
          ))}
        </Rows>
      )}
      {!isPending && made.length === 0 && (
        <p className="m-0 t-body text-ink-3">You have shared nothing with a link.</p>
      )}
    </Group>
  );
}

function Tokens() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: tokens = [] } = useQuery(tokensQuery());
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [made, setMade] = useState<{ name: string; token: string } | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: tokensQuery().queryKey });
  const make = useMutation({
    mutationFn: (named: string) => makeMyToken({ data: { name: named } }),
    onSuccess: (t) => {
      setMade({ name: t.name, token: t.token });
      setName("");
      setNaming(false);
      void refresh();
    },
  });
  const revoke = useMutation({
    mutationFn: (id: string) => revokeMyToken({ data: { id } }),
    onSuccess: () => {
      toast("Token revoked");
      void refresh();
    },
  });
  const copy = (token: string) =>
    void navigator.clipboard?.writeText(token).then(() => toast("Token copied"));
  return (
    <Group
      id="command-line"
      title="Tokens"
      sub={`For the command line and MCP clients: send one as Authorization: Bearer to /api/reports or /mcp. A token acts as you, read-only; keep it secret.`}
    >
      {(make.error ?? revoke.error) && <Alert>{(make.error ?? revoke.error)?.message}</Alert>}
      {made && (
        <div className="flex flex-col gap-2 rounded-lg bg-sunken p-3" data-testid="new-token">
          <span className="t-body-m text-ink">
            Your new token “{made.name}”. Copy it now: it is not shown again.
          </span>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              readOnly
              value={made.token}
              aria-label="Token"
              onFocus={(e) => e.currentTarget.select()}
              className="h-8 min-w-0 flex-1 rounded-lg border border-rule bg-canvas px-2.5 t-mono text-ink outline-none focus:border-rule-strong"
            />
            <Button size="sm" icon={Copy} onClick={() => copy(made.token)}>
              Copy
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setMade(null)}>
              Done
            </Button>
          </div>
        </div>
      )}
      {tokens.length > 0 && (
        <Rows>
          {tokens.map((t) => (
            <ListRow
              key={t.id}
              title={t.name}
              meta={`${t.prefix}••••`}
              mono
              right={
                <>
                  <span className="hidden t-small text-ink-3 sm:inline">
                    {t.usedAt === null
                      ? `made ${ago(t.createdAt)}, never used`
                      : `used ${ago(t.usedAt)}`}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => revoke.mutate(t.id)}
                    disabled={revoke.isPending && revoke.variables === t.id}
                  >
                    Revoke
                  </Button>
                </>
              }
            />
          ))}
        </Rows>
      )}
      {tokens.length === 0 && !naming && <p className="m-0 t-body text-ink-3">No tokens yet.</p>}
      {naming ? (
        <form
          className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) make.mutate(name.trim());
          }}
        >
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-label="The new token’s name"
            placeholder="like “laptop” or “Claude Desktop”"
            maxLength={200}
            className="h-[26px] min-w-0 flex-1 rounded-md border border-rule-strong bg-canvas px-2.5 t-small text-ink outline-none placeholder:text-ink-4 focus:border-ink-3 sm:max-w-[280px]"
          />
          <Button
            size="sm"
            variant="primary"
            type="submit"
            disabled={!name.trim() || make.isPending}
          >
            Make token
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setNaming(false)}>
            Cancel
          </Button>
        </form>
      ) : (
        <div className="pt-1">
          <Button size="sm" icon={Plus} onClick={() => setNaming(true)}>
            New token
          </Button>
        </div>
      )}
    </Group>
  );
}

const LEVELS = [
  { value: "all", label: "All" },
  { value: "basic", label: "Basic" },
] as const;

function AnalyticsGroup() {
  const a = useAnalytics();
  if (!a?.on) return null;
  return (
    <Group
      id="analytics"
      title="Analytics"
      sub={`What ${PRODUCT} may record about how you use it. Nothing about your code leaves the Report.`}
    >
      <Rows>
        <Setting
          label="Product analytics"
          sub="All: clicks, recordings with what you type hidden, and speed, tied to your account. Basic: pages and speed, without cookies or your account."
        >
          <Segmented
            label="Product analytics"
            value={a.level === "full" ? "all" : "basic"}
            options={LEVELS}
            onChange={(v) => a.choose(v)}
          />
        </Setting>
      </Rows>
    </Group>
  );
}

function Danger({ onDone }: { onDone: () => void }) {
  const [asking, setAsking] = useState(false);
  const remove = useMutation({
    mutationFn: () => deleteMe(),
    onSuccess: () => {
      forgetPerson();
      setAsking(false);
      onDone();
    },
  });
  return (
    <Group
      id="danger"
      title="Delete your account"
      sub="Removes your account, sessions, choices, tokens, your own copy of your Profile and the Reports of the repositories you connected. Public Reports stay; they belong to their repositories."
      last
    >
      <div>
        <Button size="sm" variant="danger" icon={Trash2} onClick={() => setAsking(true)}>
          Delete account…
        </Button>
      </div>
      <AlertDialog open={asking} onOpenChange={(o) => !remove.isPending && setAsking(o)}>
        <AlertDialogBackdrop className="fixed inset-0 z-(--z-overlay) bg-(--color-bg-scrim)" />
        <AlertDialogContent className="fixed top-1/2 left-1/2 z-(--z-overlay) flex w-[min(440px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-xl border border-rule bg-canvas p-5 shadow-overlay outline-none">
          <div className="flex flex-col gap-1.5">
            <AlertDialogTitle className="m-0 t-h2 text-ink">Delete your account?</AlertDialogTitle>
            <AlertDialogDescription className="m-0 t-body text-ink-2">
              {remove.error
                ? remove.error.message
                : "Your account, sessions, choices, tokens, your own copy of your Profile and the Reports you connected are deleted now. This cannot be undone; signing in again starts afresh."}
            </AlertDialogDescription>
          </div>
          <div className="flex justify-end gap-2">
            <AlertDialogClose className="plain-button focus-ring inline-flex h-8 items-center rounded-lg border border-rule-strong bg-canvas px-3 t-body-m text-ink hover:bg-hover">
              Cancel
            </AlertDialogClose>
            <button
              type="button"
              onClick={() => remove.mutate()}
              disabled={remove.isPending}
              className="plain-button focus-ring inline-flex h-8 items-center gap-1.5 rounded-lg bg-presence-gone px-3 t-body-m text-white hover:opacity-90 disabled:opacity-60"
            >
              <Trash2 size={16} aria-hidden />
              {remove.isPending ? "Deleting…" : "Delete everything"}
            </button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </Group>
  );
}
