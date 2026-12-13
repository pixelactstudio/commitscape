import { testConfig } from "@commitscape/vite-config/test";
import { mergeConfig } from "vite-plus";

export default mergeConfig(testConfig(), { resolve: { tsconfigPaths: true } });
