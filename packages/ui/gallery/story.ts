import type { ReactNode } from "react";

export type Story = {
  name: string;
  width: number;
  height?: number;
  node: ReactNode;
  press?: string[];
};

export type Gallery = { title: string; stories: Story[] };

export type StoryInfo = Omit<Story, "node"> & { id: string; title: string; file: string };

declare global {
  interface Window {
    __STORIES__?: StoryInfo[];
    __STATS__?: Record<string, number>;
  }
}
