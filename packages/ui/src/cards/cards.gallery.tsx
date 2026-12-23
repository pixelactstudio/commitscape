/// <reference types="vite/client" />
import type { Gallery, Story } from "../../gallery/story";

const drawn = import.meta.glob<string>("./__snapshots__/*.svg", {
  eager: true,
  query: "?raw",
  import: "default",
});

const sources = new Map(
  Object.entries(drawn).map(([file, svg]) => [
    file.slice(file.lastIndexOf("/") + 1, -".svg".length),
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
  ]),
);

const names = [
  ...new Set(
    [...sources.keys()]
      .filter((key) => !key.startsWith("badge-"))
      .map((key) => key.replace(/-(light|dark)$/, "")),
  ),
].sort();

const stories: Story[] = names.map((name) => {
  const pair = ["light", "dark"]
    .map((theme) => [theme, sources.get(`${name}-${theme}`)] as const)
    .filter((entry) => entry[1]);
  const wide = name === "preview" || name === "first-preview" ? 600 : 480;
  return {
    name,
    width: wide * 2 + 56,
    node: (
      <div className="flex items-start gap-5 p-4">
        {pair.map(([theme, src]) => (
          <img key={theme} src={src} alt={`${name}, ${theme}`} />
        ))}
      </div>
    ),
  };
});

const gallery: Gallery = { title: "Cards", stories };

export default gallery;
