import type { ReactNode } from "react";
import type { MyCopy, PrivateShow } from "@commitscape/data";
import { Choice } from "../ds/Choice";
import { cx, ringInside } from "../ds/cx";
import { Switch } from "../ds/Switch";
import { Allowance, type AllowanceProps } from "../ds/frame/Allowance";
import { A } from "../ds/Pressable";
import type { Mode } from "../mode";
import {
  SettingsAction,
  SettingsCopies,
  SettingsLayout,
  SettingsLine,
  SettingsMenu,
  SettingsPick,
  SettingsPrivacy,
  SettingsReads,
  SettingsSection,
  SettingsTokens,
  type PrivacyChoice,
  type ReadAccount,
  type TokenLine,
} from "./SettingsView";

const STARTS = [
  { value: "home", label: "Home" },
  { value: "last", label: "Last visit" },
] as const;

const WINDOWS = [
  { value: "30d", label: "30 days", days: 30 },
  { value: "90d", label: "90 days", days: 90 },
  { value: "1y", label: "12 months", days: 365 },
  { value: "all", label: "All time", days: null },
] as const;

const LIGHT = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "As your device" },
] as const;

const CLOCKS = [
  { value: "commits", label: "From commits" },
  { value: "browser", label: "Browser" },
  { value: "utc", label: "UTC" },
] as const;

const DIGESTS = [
  { value: "off", label: "Off" },
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Monday" },
] as const;

export type Start = (typeof STARTS)[number]["value"];
export type Span = (typeof WINDOWS)[number]["value"];
export type ClockChoice = (typeof CLOCKS)[number]["value"];
export type Digest = (typeof DIGESTS)[number]["value"];

const dateOf = (at: number, how: Intl.DateTimeFormatOptions) =>
  new Date(at * 1000).toLocaleDateString("en-GB", { ...how, timeZone: "UTC" });

function clockWords(mode: string, zone: string | null): string {
  if (mode === "utc") return "Hours of the day are drawn in UTC.";
  if (mode === "commits") return "Hours of the day use the time zone your commits carry.";
  return `Hours of the day are drawn for ${zone ?? "your browser’s time zone"}.`;
}

export type SettingsScreenProps = {
  now: number;
  saved: string | null;
  privacy: {
    show: PrivateShow;
    values: Record<PrivacyChoice, boolean>;
    preview: ReactNode;
    error?: string | null;
    onShow: (show: PrivateShow) => void;
    onChoice: (key: PrivacyChoice, value: boolean) => void;
  };
  opens: {
    start: Start;
    span: Span;
    mode: Mode;
    clock: { mode: ClockChoice | "zone"; zone: string | null };
    error?: string | null;
    onStart: (start: Start) => void;
    onSpan: (span: Span) => void;
    onMode: (mode: Mode) => void;
    onClock: (clock: ClockChoice) => void;
  };
  mail: {
    email: string | null;
    digest: Digest;
    buildDone: boolean;
    onDigest: (digest: Digest) => void;
    onBuildDone: (on: boolean) => void;
  };
  reads: {
    accounts: readonly ReadAccount[];
    install: string | null;
    tokenLost: boolean;
    allowance: AllowanceProps;
  };
  tokens: {
    list: readonly TokenLine[] | null;
    revoking: string | null;
    error?: string | null;
    onRevoke: (token: TokenLine) => void;
    onMake: () => void;
  };
  copies: {
    list: readonly MyCopy[] | null;
    deleting: string | null;
    error?: string | null;
    onDelete: (copy: MyCopy) => void;
  };
  account: {
    name: string;
    login: string | null;
    joined: number | null;
    signingOut: boolean;
    analytics: { on: boolean; onChange: (on: boolean) => void } | null;
    onSignOut: () => void;
    onDelete: () => void;
  };
};

/** Every setting a person has, each saved the moment it changes. */
export function SettingsScreen({
  now,
  saved,
  privacy,
  opens,
  mail,
  reads,
  tokens,
  copies,
  account,
}: SettingsScreenProps) {
  const clock = opens.clock.mode === "zone" ? "browser" : opens.clock.mode;
  const span = WINDOWS.find((w) => w.value === opens.span)!;
  const start = (
    <Choice label="Start with" value={opens.start} options={STARTS} onChange={opens.onStart} />
  );
  return (
    <SettingsLayout saved={saved !== null}>
      <SettingsPrivacy
        show={privacy.show}
        onShow={privacy.onShow}
        values={privacy.values}
        onChoice={privacy.onChoice}
        saved={saved}
        preview={privacy.preview}
        error={privacy.error}
      />

      <SettingsSection
        id="reading"
        title="How it opens"
        note="Only for you. Links you send keep their own."
      >
        {opens.error && (
          <p role="alert" className="py-2 type-small-13 text-act">
            {opens.error}
          </p>
        )}
        <SettingsLine
          title="Start with"
          note="What you see after signing in."
          saved={saved === "start"}
        >
          <SettingsPick
            label="Start with"
            value={opens.start}
            options={STARTS}
            onChange={opens.onStart}
          >
            {start}
          </SettingsPick>
        </SettingsLine>
        <SettingsLine
          title="Repositories open with"
          note="The Window every page begins at."
          saved={saved === "window"}
        >
          <SettingsPick
            label="Repositories open with"
            value={opens.span}
            options={WINDOWS}
            onChange={opens.onSpan}
          >
            <SettingsMenu
              label="Repositories open with"
              value={opens.span}
              options={WINDOWS}
              onChange={opens.onSpan}
              trigger={{
                kind: "window",
                label: span.label,
                since:
                  span.days === null
                    ? undefined
                    : `since ${dateOf(now - span.days * 86_400, {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}`,
              }}
            />
          </SettingsPick>
        </SettingsLine>
        <SettingsLine title="Light or dark">
          <SettingsPick<Mode>
            label="Light or dark"
            value={opens.mode}
            options={LIGHT}
            onChange={opens.onMode}
          >
            <Choice<Mode>
              label="Light or dark"
              value={opens.mode}
              options={LIGHT}
              onChange={opens.onMode}
            />
          </SettingsPick>
        </SettingsLine>
        <SettingsLine
          title="Your clock"
          note={clockWords(opens.clock.mode, opens.clock.zone)}
          saved={saved === "clock"}
        >
          <SettingsPick label="Your clock" value={clock} options={CLOCKS} onChange={opens.onClock}>
            <SettingsMenu
              label="Your clock"
              value={clock}
              options={CLOCKS}
              onChange={opens.onClock}
              trigger={{ kind: "button", label: "Change" }}
            />
          </SettingsPick>
        </SettingsLine>
      </SettingsSection>

      <SettingsSection
        id="email"
        title="Mail"
        note={
          mail.email
            ? `To ${mail.email}, the address GitHub has for you. No mail goes out yet; what you choose is kept for when it does.`
            : "GitHub shares no email address for you, so nothing can be sent to you."
        }
      >
        <SettingsLine
          title="What waits for you"
          note={
            <>
              Review requests, vulnerable dependencies and files nobody looks after.{" "}
              <A
                href="/monday"
                className={cx("rounded-sm text-primary underline underline-offset-4", ringInside)}
              >
                See this Monday
              </A>
            </>
          }
          saved={saved === "digest"}
        >
          {mail.email ? (
            <SettingsPick
              label="What waits for you"
              value={mail.digest}
              options={DIGESTS}
              onChange={mail.onDigest}
            >
              <Choice
                label="What waits for you"
                value={mail.digest}
                options={DIGESTS}
                onChange={mail.onDigest}
              />
            </SettingsPick>
          ) : (
            <span className="type-small-13 text-tertiary">Off</span>
          )}
        </SettingsLine>
        <SettingsLine
          title="A first read is done"
          note="Only for repositories you added yourself."
          saved={saved === "buildDone"}
        >
          <Switch
            label="A first read is done"
            hideLabel
            checked={mail.buildDone}
            disabled={!mail.email}
            onChange={mail.onBuildDone}
          />
        </SettingsLine>
      </SettingsSection>

      <SettingsSection
        id="repositories"
        title="What we may read"
        note="GitHub keeps this list. We read, and never write."
      >
        {reads.tokenLost && (
          <p role="alert" className="py-2 type-body-14 text-act">
            GitHub no longer accepts this sign-in for reading your repositories. Sign out and in
            again to see them.
          </p>
        )}
        <SettingsReads accounts={reads.accounts} install={reads.install} />
        <div className="border-t border-line-subtle py-3">
          <div className="-mx-2 max-w-72">
            <Allowance {...reads.allowance} />
          </div>
        </div>
      </SettingsSection>

      <SettingsSection
        id="command-line"
        title="Command line and tools"
        note="A token reads what you can read, and cannot change anything. It is sent as Authorization: Bearer to /api/reports or /mcp."
      >
        <SettingsTokens
          tokens={tokens.list}
          now={now}
          revoking={tokens.revoking}
          onRevoke={tokens.onRevoke}
          onMake={tokens.onMake}
          error={tokens.error}
        />
      </SettingsSection>

      <SettingsSection
        id="shared-links"
        title="Links you made"
        note="Each shows what it showed when you made it, until you delete it or what it shows stops being public."
      >
        <SettingsCopies
          copies={copies.list}
          now={now}
          deleting={copies.deleting}
          onDelete={copies.onDelete}
          error={copies.error}
        />
      </SettingsSection>

      <SettingsSection id="account" title="Your account">
        <SettingsLine
          title="Signed in with GitHub"
          note={`${account.login ? `@${account.login}` : account.name}${
            account.joined
              ? `, since ${dateOf(account.joined, { month: "long", year: "numeric" })}`
              : ""
          }.`}
        >
          <SettingsAction
            label="Sign out"
            loading={account.signingOut}
            onClick={account.onSignOut}
          />
        </SettingsLine>
        {account.analytics && (
          <SettingsLine
            title="Help us see what is used"
            note="On: clicks, recordings with what you type hidden, and speed, tied to your account. Off: pages and speed only, without cookies or your account."
          >
            <Switch
              label="Help us see what is used"
              hideLabel
              checked={account.analytics.on}
              onChange={account.analytics.onChange}
            />
          </SettingsLine>
        )}
        <SettingsLine
          title="Delete your account"
          note="Your account, your links and your tokens go. Public Reports of repositories stay, and nothing on GitHub changes."
        >
          <SettingsAction
            label="Delete"
            name="Delete your account"
            quiet
            onClick={account.onDelete}
          />
        </SettingsLine>
      </SettingsSection>
    </SettingsLayout>
  );
}
