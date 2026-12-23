declare const __ROUTES__: string[] | undefined;

export const ROUTES: readonly string[] = typeof __ROUTES__ === "undefined" ? [] : __ROUTES__;
