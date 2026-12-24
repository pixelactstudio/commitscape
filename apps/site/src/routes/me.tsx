import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, redirect, useRouteContext, useRouter } from "@tanstack/react-router";
import { PRODUCT, type PrivateShow } from "@commitscape/data";
import { ModeContext } from "@commitscape/ui";
import { Button, PageFailed } from "@commitscape/ui/ds";
import {
  AsOthersSee,
  betweenWords,
  DeleteAccountDialog,
  MakeTokenDialog,
  NewTokenDialog,
  SettingsScreen,
  SettingsSkeleton,
  type PrivacyChoice,
} from "@commitscape/ui/places";
import { useAllowance, YouSpace } from "#/components/YouSpace";
import { HOME, returnTo } from "#/lib/access";
import { deleteMe, makeMyToken, revokeMyToken, saveMySettings } from "#/functions/account";
import { deleteMyCopy } from "#/functions/copies";
import { saveMyChoices } from "#/functions/standings";
import { useAnalytics } from "#/integrations/posthog";
import { forgetPerson } from "#/lib/analytics";
import { forgetRecent } from "#/lib/recent";
import { signOut as endSession } from "#/lib/auth-client";
import { myCopiesQuery } from "#/lib/copies";
import { forgetViewer } from "#/lib/viewer";
import {
  choicesQuery,
  dashboardQuery,
  meQuery,
  mySettingsQuery,
  personDaysQuery,
  tokensQuery,
} from "#/lib/queries";

type Back = { setup_action?: string; state?: string };

const text = (value: unknown, max: number) =>
  typeof value === "string" && value.length <= max ? value : undefined;

export const Route = createFileRoute("/me")({
  staticData: { frame: "you" },
  validateSearch: (s: Record<string, unknown>): Back => {
    const setup = text(s.setup_action, 20);
    const state = text(s.state, 2000);
    return { ...(setup ? { setup_action: setup } : {}), ...(state ? { state } : {}) };
  },
  beforeLoad: ({ search }) => {
    const back = returnTo(search.state);
    if (search.setup_action && search.state && back !== HOME) throw redirect({ href: back });
  },
  loader: async ({ context }) => {
    void context.queryClient.prefetchQuery(dashboardQuery());
    await Promise.all([
      context.queryClient
        .ensureQueryData(meQuery())
        .then((me) => (me ? context.queryClient.ensureQueryData(tokensQuery()) : null)),
      context.queryClient.ensureQueryData(choicesQuery()),
      context.queryClient.ensureQueryData(mySettingsQuery()),
      context.queryClient.ensureQueryData(myCopiesQuery()),
    ]).catch(() => undefined);
    const login = context.user?.login;
    if (login) {
      void context.queryClient.prefetchQuery(personDaysQuery(login, false));
      if (context.queryClient.getQueryData(choicesQuery().queryKey)?.hidden === false)
        void context.queryClient.prefetchQuery(personDaysQuery(login, true));
    }
    return { now: Math.floor(Date.now() / 1000) };
  },
  head: () => ({ meta: [{ title: `Settings · ${PRODUCT}` }] }),
  pendingComponent: () => (
    <Page>
      <SettingsSkeleton />
    </Page>
  ),
  component: Me,
});

type Change = Parameters<typeof saveMySettings>[0] extends { data: infer D } ? D : never;

function browserZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? null;
  } catch {
    return null;
  }
}

function useSaved() {
  const [saved, setSaved] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [
    saved,
    (key: string) => {
      clearTimeout(timer.current);
      setSaved(key);
      timer.current = setTimeout(() => setSaved(null), 3000);
    },
  ] as const;
}

function Page({ children }: { children: ReactNode }) {
  return (
    <YouSpace
      title="Settings"
      phoneActions={false}
      actions={
        <span className="type-small-13 text-tertiary max-sm:hidden">
          Every change is saved at once
        </span>
      }
      wide
    >
      {children}
    </YouSpace>
  );
}

function Me() {
  const { now } = Route.useLoaderData();
  const { user } = useRouteContext({ from: "__root__" });
  const router = useRouter();
  const client = useQueryClient();
  const [mode, chooseMode] = useContext(ModeContext);
  const analytics = useAnalytics();
  const [saved, mark] = useSaved();
  const [done, setDone] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const me = useQuery(meQuery());
  const settings = useQuery(mySettingsQuery());
  const choices = useQuery(choicesQuery());
  const dashboard = useQuery(dashboardQuery()).data;
  const allowance = useAllowance();
  const tokens = useQuery(tokensQuery());
  const copies = useQuery(myCopiesQuery());
  const login = user?.login ?? null;
  const theirs = useQuery({
    ...personDaysQuery(login ?? "", true),
    enabled: !!login && choices.data?.hidden === false,
  });
  const yours = useQuery({ ...personDaysQuery(login ?? "", false), enabled: !!login });

  const after = async (words: string) => {
    setDone(words);
    forgetViewer();
    client.removeQueries();
    await router.invalidate();
  };
  const signOut = useMutation({
    mutationFn: () => endSession(),
    onSuccess: () => after("Signed out."),
  });
  const remove = useMutation({
    mutationFn: () => deleteMe(),
    onSuccess: () => {
      forgetPerson();
      forgetRecent();
      setDeleting(false);
      void after("Your data is deleted. Everything listed is gone, and you are signed out.");
    },
  });
  const save = useMutation({
    mutationFn: (change: Change) => saveMySettings({ data: change }),
    onMutate: (change) => {
      const before = client.getQueryData(mySettingsQuery().queryKey);
      if (before)
        client.setQueryData(mySettingsQuery().queryKey, {
          ...before,
          ...change,
          clock: change.clock
            ? { mode: change.clock.mode, zone: change.clock.zone ?? null }
            : before.clock,
        } as typeof before);
      return before;
    },
    onError: (_e, _c, before) => {
      if (before) client.setQueryData(mySettingsQuery().queryKey, before);
    },
    onSuccess: (next, change) => {
      client.setQueryData(mySettingsQuery().queryKey, next);
      mark(Object.keys(change)[0]!);
    },
  });
  const choose = useMutation({
    mutationFn: (change: Partial<Record<PrivacyChoice, boolean>> & { privateShow?: PrivateShow }) =>
      saveMyChoices({ data: change }),
    onSuccess: (next, change) => {
      client.setQueryData(choicesQuery().queryKey, next);
      void client.invalidateQueries({
        predicate: (q) => q.queryKey[0] !== "choices" && q.queryKey[0] !== "my-settings",
      });
      mark(Object.keys(change)[0]!);
    },
  });
  const make = useMutation({
    mutationFn: (name: string) => makeMyToken({ data: { name } }),
    onSuccess: (made) => {
      setToken(made.token);
      setMaking(false);
      void client.invalidateQueries({ queryKey: tokensQuery().queryKey });
    },
  });
  const revoke = useMutation({
    mutationFn: (id: string) => revokeMyToken({ data: { id } }),
    onSuccess: () => client.invalidateQueries({ queryKey: tokensQuery().queryKey }),
  });
  const drop = useMutation({
    mutationFn: (id: string) => deleteMyCopy({ data: { id } }),
    onSuccess: () => client.invalidateQueries({ queryKey: myCopiesQuery().queryKey }),
  });

  if (done)
    return (
      <Page>
        <p role="status" className="px-6 py-10 type-body-16 text-primary max-sm:px-4">
          {done}
        </p>
      </Page>
    );
  if (me.isError || settings.isError || choices.isError)
    return (
      <Page>
        <PageFailed
          words="Your settings could not be loaded. Your account is not touched."
          onRetry={() => void Promise.all([me.refetch(), settings.refetch(), choices.refetch()])}
        />
        <div className="px-6 pb-8">
          <Button onClick={() => signOut.mutate()} loading={signOut.isPending}>
            Sign out
          </Button>
        </div>
      </Page>
    );
  const mine = me.data;
  const s = settings.data;
  const c = choices.data;
  if (!mine || !s || !c)
    return (
      <Page>
        <SettingsSkeleton />
      </Page>
    );

  const repos = dashboard?.privateWork ?? [];
  const show: PrivateShow =
    choose.isPending && choose.variables?.privateShow
      ? choose.variables.privateShow
      : repos.length > 0
        ? repos.every((r) => r.show === "named")
          ? "named"
          : repos.some((r) => r.show !== "hidden")
            ? "counts"
            : "hidden"
        : c.privateShow;
  const pending = choose.isPending ? choose.variables : undefined;
  const values: Record<PrivacyChoice, boolean> = {
    versus: pending?.versus ?? c.versus,
    listed: pending?.listed ?? c.listed,
    showLocation: pending?.showLocation ?? c.showLocation,
    hidden: pending?.hidden ?? c.hidden,
  };
  const name = user?.name ?? login ?? "You";
  const preview = c.hidden ? (
    <p className="type-body-14 text-secondary">
      Nobody else sees your page: you stay out altogether.
    </p>
  ) : theirs.isError ? (
    <p className="type-body-14 text-secondary">What others see could not be read just now.</p>
  ) : (
    <AsOthersSee
      name={name}
      login={login ?? ""}
      theirs={theirs.data ?? null}
      yours={yours.data ?? null}
      between={theirs.data && yours.data ? betweenWords(theirs.data, yours.data, show) : null}
    />
  );
  return (
    <Page>
      <SettingsScreen
        now={now}
        saved={saved}
        privacy={{
          show,
          values,
          preview,
          error: choose.error?.message,
          onShow: (privateShow) => choose.mutate({ privateShow }),
          onChoice: (key, value) =>
            choose.mutate({ [key]: value } as Partial<Record<PrivacyChoice, boolean>>),
        }}
        opens={{
          start: s.start,
          span: s.window ?? "1y",
          mode,
          clock: s.clock,
          error: save.error?.message,
          onStart: (start) => save.mutate({ start }),
          onSpan: (span) => save.mutate({ window: span }),
          onMode: chooseMode,
          onClock: (next) => {
            const zone = next === "browser" ? browserZone() : null;
            save.mutate(
              next === "browser" && !zone
                ? { clock: { mode: "utc" } }
                : { clock: { mode: next, zone } },
            );
          },
        }}
        mail={{
          email: s.email,
          digest: s.digest,
          buildDone: s.buildDone,
          onDigest: (digest) => save.mutate({ digest }),
          onBuildDone: (buildDone) => save.mutate({ buildDone }),
        }}
        reads={{
          install: mine.install,
          tokenLost: mine.tokenLost,
          allowance,
          accounts: mine.installations.map((i) => ({
            account: i.account,
            own: i.account.toLowerCase() === login?.toLowerCase(),
            repositories: i.repositories.length,
            private: i.repositories.filter((r) => r.private).length,
            manage:
              dashboard?.accounts.find((a) => a.account === i.account)?.manage ?? mine.install,
          })),
        }}
        tokens={{
          list: tokens.data ?? null,
          revoking: revoke.isPending ? revoke.variables : null,
          error: revoke.error?.message,
          onRevoke: (t) => revoke.mutate(t.id),
          onMake: () => {
            make.reset();
            setMaking(true);
          },
        }}
        copies={{
          list: copies.data ?? null,
          deleting: drop.isPending ? drop.variables : null,
          error: (copies.error ?? drop.error)?.message,
          onDelete: (copy) => drop.mutate(copy.id),
        }}
        account={{
          name,
          login,
          joined: s.joined,
          signingOut: signOut.isPending,
          analytics: analytics?.on
            ? {
                on: analytics.level === "full",
                onChange: (on) => analytics.choose(on ? "all" : "basic"),
              }
            : null,
          onSignOut: () => signOut.mutate(),
          onDelete: () => {
            remove.reset();
            setDeleting(true);
          },
        }}
      />

      <MakeTokenDialog
        key={making ? "open" : "shut"}
        open={making}
        onOpenChange={setMaking}
        busy={make.isPending}
        error={make.error?.message}
        onMake={(tokenName) => make.mutate(tokenName)}
      />
      <NewTokenDialog token={token} onDone={() => setToken(null)} />
      <DeleteAccountDialog
        open={deleting}
        onOpenChange={setDeleting}
        word={login ?? "delete"}
        tokens={tokens.data?.length ?? 0}
        busy={remove.isPending}
        error={remove.error?.message}
        onDelete={() => remove.mutate()}
      />
    </Page>
  );
}
