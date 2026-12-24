import { Switch } from "@astryxdesign/core/Switch";
import { useAnalytics } from "#/integrations/posthog";

/** A switch for the visitor's choice, for Settings and the privacy page. */
export function AnalyticsChoice() {
  const a = useAnalytics();
  if (!a?.on) return null;
  return (
    <Switch
      label="Share how you use the Site"
      description="On: clicks, heatmaps, recordings of your visits with what you type and source code hidden, and speed, tied to your account. Off: pages, speed and moments are counted without cookies or your account."
      value={a.level === "full"}
      onChange={(on) => a.choose(on ? "all" : "basic")}
      labelPosition="start"
      labelSpacing="spread"
      width="100%"
    />
  );
}
