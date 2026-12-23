/// <reference types="vite/client" />
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Theme } from "@astryxdesign/core/theme";
import { commitscapeTheme, themeCss } from "../src/theme";
import type { Gallery, StoryInfo } from "./story";
import "../src/index.css";
import "./gallery.css";

declare global {
  interface Window {
    __STORIES__?: StoryInfo[];
    __STATS__?: Record<string, number>;
  }
}

const files = import.meta.glob<{ default: Gallery }>("../src/**/*.gallery.tsx", { eager: true });

const stories = Object.entries(files).flatMap(([path, module]) =>
  module.default.stories.map((story) => ({
    ...story,
    title: module.default.title,
    file: path.replace("../", "packages/ui/"),
    id: `${module.default.title}/${story.name}`,
  })),
);

window.__STORIES__ = stories.map(({ node: _, ...info }) => info);

const query = new URLSearchParams(location.search);
const mode = query.get("theme") === "dark" ? "dark" : "light";
const wanted = query.get("id");
const shown = stories.find((s) => s.id === wanted);

document.documentElement.dataset.theme = mode;
document.documentElement.dataset.astryxTheme = commitscapeTheme.name;
document.documentElement.style.colorScheme = mode;

const client = new QueryClient();
const root = document.getElementById("root");

if (root)
  createRoot(root).render(
    <QueryClientProvider client={client}>
      <Theme theme={commitscapeTheme} mode={mode}>
        <style>{themeCss()}</style>
        {shown ? (
          <div
            id="story"
            className="overflow-hidden bg-surface-sheet text-primary"
            style={{ width: shown.width, height: shown.height }}
          >
            {shown.node}
          </div>
        ) : (
          <ul className="type-body-14 p-6">
            {stories.map((s) => (
              <li key={s.id}>
                <a href={`?id=${encodeURIComponent(s.id)}`}>{s.id}</a> ·{" "}
                <a href={`?id=${encodeURIComponent(s.id)}&theme=dark`}>dark</a>
              </li>
            ))}
          </ul>
        )}
      </Theme>
    </QueryClientProvider>,
  );
