import { nodeBundleConfig } from "@commitscape/vite-config/node-bundle";

export default nodeBundleConfig({
  entry: "src/main.ts",
  fileName: "builder.mjs",
  external: ["pg-native"],
});
