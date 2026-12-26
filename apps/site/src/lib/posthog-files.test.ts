import { filesOf } from "@commitscape/vite-config/chunk-files";
import { expect, test } from "vite-plus/test";

const chunk = (fileName: string, moduleIds: string[], imports: string[], isEntry = false) => ({
  type: "chunk" as const,
  fileName,
  isEntry,
  facadeModuleId: moduleIds[0] ?? null,
  moduleIds,
  imports,
});

const built = {
  "entry.js": chunk("entry.js", ["/client.tsx"], ["shared.js"], true),
  "shared.js": chunk("shared.js", ["/access.ts"], ["runtime.js"]),
  "runtime.js": chunk("runtime.js", [], []),
  "posthog.js": chunk("posthog.js", ["/posthog.ts"], ["runtime.js", "redact.js"]),
  "redact.js": chunk("redact.js", ["/redact.ts"], ["shared.js", "words.js"]),
  "words.js": chunk("words.js", ["/words.ts"], []),
  "other.js": chunk("other.js", ["/other.ts"], ["words.js"]),
  "style.css": { type: "asset" as const },
};

test("lists the file that holds a module and all it imports, without what the entry brings", () => {
  expect(filesOf(built, "/posthog.ts")).toEqual(["posthog.js", "redact.js", "words.js"]);
  expect(filesOf(built, "/gone.ts")).toEqual([]);
});
