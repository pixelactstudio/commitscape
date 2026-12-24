import { Suspense } from "react";
import type { SwitchProps } from "@astryxdesign/core/Switch";
import { later } from "@commitscape/ui";
import { useAnalytics } from "#/integrations/posthog";

const Switch = later<SwitchProps>(() =>
  import("@astryxdesign/core/Switch").then((m) => m.Switch),
);

/** A switch for the visitor's choice, for Settings and the privacy page. */
export function AnalyticsChoice() {
  const a = useAnalytics();
  if (!a?.on) return null;
  return (
    <Suspense fallback={null}>
      <Switch
        label="Share how you use the Site"
        description="On: clicks, heatmaps, recordings of your visits with what you type and source code hidden, and speed, tied to your account. Off: pages, speed and moments are counted without cookies or your account."
        value={a.level === "full"}
        onChange={(on) => a.choose(on ? "all" : "basic")}
        labelPosition="start"
        labelSpacing="spread"
        width="100%"
      />
    </Suspense>
  );
}
