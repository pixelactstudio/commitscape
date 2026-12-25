import { StartClient } from "@tanstack/react-start/client";
import { startTransition, StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import { fetchAnalytics } from "./lib/analytics";
import { oncePainted } from "./lib/idle";
import { startMonitoring } from "./lib/monitoring";

startMonitoring();

oncePainted(() => {
  startTransition(() => {
    hydrateRoot(
      document,
      <StrictMode>
        <StartClient />
      </StrictMode>,
    );
  });
  fetchAnalytics(window.location.pathname);
});
