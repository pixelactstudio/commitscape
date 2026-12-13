import { fmt } from "@commitscape/lint-config/fmt";
import { lint } from "@commitscape/lint-config/lint";
import { defineConfig } from "vite-plus";

export default defineConfig({
  fmt,
  lint: {
    ...lint,
    options: { typeAware: true },
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { ...lint.rules, "vite-plus/prefer-vite-plus-imports": "error" },
  },
});
