import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import {
  defineConfig,
  lazyPlugins,
  mergeConfig,
  type PluginOption,
  type TestUserConfig,
  type UserConfig,
} from "vite-plus";
import { testConfig } from "./test.ts";
import { weight } from "./weight.ts";

type NitroOptions = NonNullable<Parameters<typeof nitro>[0]>;

/** The plugins a TanStack Start app makes itself, so each comes from the app's own installed version. */
export interface TanstackStartPlugins {
  content?: PluginOption;
  devtools: PluginOption;
  tanstackStart: PluginOption;
  monitoring?: PluginOption;
}

export interface TanstackStartOptions {
  plugins: () => TanstackStartPlugins;
  nitro?: NitroOptions;
  app?: UserConfig;
  test?: TestUserConfig;
}

/** The Vite config a TanStack Start app builds, serves and tests with: Tailwind, React and Nitro around the app's own plugins, and in test mode only the shared test config. */
export function tanstackStartConfig(options: TanstackStartOptions) {
  return defineConfig(({ mode }) => {
    if (mode === "test") {
      return mergeConfig(testConfig(options.test), { resolve: { tsconfigPaths: true } });
    }
    return mergeConfig(
      {
        resolve: { tsconfigPaths: true },
        worker: { format: "es" },
        plugins: lazyPlugins(() => {
          const own = options.plugins();
          return [
            own.content,
            own.devtools,
            tailwindcss(),
            own.tanstackStart,
            nitro({ compressPublicAssets: { gzip: true, brotli: true }, ...options.nitro }),
            react(),
            own.monitoring,
            weight(),
          ];
        }),
        ...(process.env.SPLIT
          ? {
              environments: {
                client: {
                  build: {
                    rollupOptions: {
                      output: {
                        codeSplitting: {
                          groups: [
                            {
                              name: "shared",
                              minShareCount: 2,
                              entriesAware: true,
                              entriesAwareMergeThreshold: Number(process.env.SPLIT),
                            },
                          ],
                        },
                      },
                    },
                  },
                },
              },
            }
          : {}),
        build: {
          ...(process.env.PLAIN_NAMES ? { minify: false } : {}),
          chunkSizeWarningLimit: 2000,
          rollupOptions: {
            onwarn(warning, warn) {
              if (warning.code === "MODULE_LEVEL_DIRECTIVE") return;
              warn(warning);
            },
          },
        },
      } satisfies UserConfig,
      options.app ?? {},
    );
  });
}
