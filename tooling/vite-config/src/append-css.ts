import { fileURLToPath } from "node:url";
import { runnerImport, type Plugin } from "vite-plus";

export interface AppendCssOptions {
  /** The stylesheet to add to. */
  to: URL;
  /** The module that works the CSS out. */
  from: URL;
  /** The function it exports that returns the CSS. */
  name: string;
}

/** Works CSS out once, when the site is built, and adds it to the end of a stylesheet, so neither the pages nor the browser carry the code that makes it. */
export function appendCss({ to, from, name }: AppendCssOptions): Plugin {
  const file = fileURLToPath(to);
  let css: Promise<string> | undefined;
  return {
    name: "commitscape-append-css",
    enforce: "pre",
    async transform(code, id) {
      if (id.split("?")[0] !== file || /[?&]url(?:&|$)/.test(id)) return;
      css ??= runnerImport<Record<string, () => string>>(fileURLToPath(from)).then(({ module }) =>
        module[name]!(),
      );
      return { code: `${code}\n${await css}\n`, map: null };
    },
  };
}
