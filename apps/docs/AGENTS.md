# The docs

Fumadocs 16 on TanStack Start, prerendered to static files in `.output/public`. There is
no server: every page under `/docs`, and the search index at `/api/search`, is written at
build time.

## Writing pages

- Pages are MDX files in `content/docs/`. Each starts with `title` and `description`
  frontmatter. `content/docs/install.mdx` is served at `/docs/install`, and
  `content/docs/guides/index.mdx` at `/docs/guides`.
- `meta.json` in a folder orders its pages and names the folder in the sidebar. A page
  missing from `pages` is left out of the sidebar, so the build does not find it: list every
  page.
- These components work without an import: `Card`, `Cards`, `Callout`, and code blocks
  with a language. Add others in `src/components/mdx.tsx`.
- Use the words `CONTEXT.md` defines (Report, Build, Window, Pack and the rest) the way it
  defines them. Facts about the CLI come from `crates/` and the root `README.md`; never
  invent a flag or a number.
- `test/build.test.ts` checks that every page was prerendered with its title.

## Fumadocs

Its APIs change between majors, so check its docs for the task:

- Writing pages: https://fumadocs.dev/docs/tanstack-start/markdown
- Organizing pages and folders: https://fumadocs.dev/docs/tanstack-start/page-conventions
- Customizing the UI: https://fumadocs.dev/docs/tanstack-start/guides/customize-ui
- Theme and colors: https://fumadocs.dev/docs/ui/theme
- Every page: https://fumadocs.dev/llms.txt
