import { testConfig } from "@commitscape/vite-config/test";
import { mergeConfig } from "vite-plus";

export default mergeConfig(testConfig(), {
  ssr: { noExternal: true, external: ["pg-native"], target: "node" },
  build: {
    ssr: "src/main.ts",
    target: "node24",
    outDir: "dist",
    emptyOutDir: true,
    minify: false,
    rolldownOptions: {
      output: {
        format: "esm",
        entryFileNames: "builder.mjs",
        inlineDynamicImports: true,
        banner:
          "import { createRequire as bannerRequire } from 'node:module'; const require = bannerRequire(import.meta.url);",
      },
    },
  },
});
