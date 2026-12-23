import { useEffect } from "react";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { mySettingsQuery } from "#/lib/queries";
import { lastVisit } from "#/lib/recent";

export const Route = createFileRoute("/")({
  staticData: { frame: "bare" },
  beforeLoad: async ({ context }) => {
    if (context.user) {
      const settings = await context.queryClient
        .ensureQueryData(mySettingsQuery())
        .catch(() => null);
      if (settings?.start !== "last") throw redirect({ to: "/dashboard" });
      return;
    }
    const landing = context.public?.PUBLIC_LANDING_URL;
    if (landing) throw redirect({ href: landing, reloadDocument: true });
    throw redirect({ to: "/sign-in" });
  },
  component: LastVisit,
});

function LastVisit() {
  const navigate = useNavigate();
  useEffect(() => void navigate({ href: lastVisit(), replace: true }), [navigate]);
  return null;
}
