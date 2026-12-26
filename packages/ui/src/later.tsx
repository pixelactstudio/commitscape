import { use, type ComponentType } from "react";

export type Later<P> = ComponentType<P> & { load: () => Promise<void> };

/** A component whose code is fetched when it is first drawn, or before that with `load`. The server has the code before the first request, so it draws such a component like any other. */
export function later<P extends object>(fetched: () => Promise<ComponentType<P>>): Later<P> {
  let View: ComponentType<P> | null = null;
  let coming: Promise<void> | null = null;
  const load = () =>
    (coming ??= fetched().then(
      (view) => {
        View = view;
      },
      (e: unknown) => {
        coming = null;
        throw e;
      },
    ));
  if (typeof window === "undefined") load().catch(() => undefined);
  function Later(props: P) {
    if (!View) use(load());
    const Here = View as unknown as ComponentType<P>;
    return <Here {...props} />;
  }
  return Object.assign(Later, { load });
}
