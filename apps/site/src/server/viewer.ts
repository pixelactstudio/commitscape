import "@tanstack/react-start/server-only";
import { apiViewer } from "./api-tokens";
import { auth, githubTokenOf } from "./auth";
import { builds, db, engine, githubApp, reports, siteGitHub } from "./context";
import { env } from "./env";
import { clientAddress, sameOrigin } from "./http";
import { loginOf } from "./logins";
import type { ProfileDeps, ProfileViewer } from "./profiles";
import { canSee, type Deps, type Viewer } from "./repos";

export function deps(): Deps {
  return {
    db: db(),
    storage: reports(),
    github: siteGitHub(),
    app: githubApp(),
    queue: builds,
    engine: engine(),
    tokenSecret: env.TOKEN_SECRET,
  };
}

/** Who a request is from; their session and GitHub token are read only when needed. */
export function viewerOf(request: Request): Viewer {
  let session: Promise<{ id: string; userId: string } | null> | undefined;
  let token: Promise<string | null> | undefined;
  const who = () =>
    (session ??= auth.api
      .getSession({ headers: request.headers })
      .then((s) => (s ? { id: s.session.id, userId: s.user.id } : null))
      .catch(() => null));
  return {
    address: clientAddress(request, env.CLIENT_IP_HEADER),
    sameOrigin: sameOrigin(request, env.BETTER_AUTH_URL),
    session: who,
    token: () =>
      (token ??= who().then((s) => (s ? githubTokenOf(s.userId, request.headers) : null))),
  };
}

/** Who an API request is from: the person of the personal API token it carries as a bearer token, else the visitor its cookies sign in. */
export function apiViewerOf(request: Request): Promise<Viewer> {
  return apiViewer(
    db(),
    request,
    () => viewerOf(request),
    clientAddress(request, env.CLIENT_IP_HEADER),
    (userId) => githubTokenOf(userId),
  );
}

export function profileDeps(): ProfileDeps {
  return { db: db(), github: siteGitHub() };
}

/** A signed-in person's GitHub login, never their display name; null when GitHub cannot say. */
export function loginFor(request: Request, userId: string): Promise<string | null> {
  return loginOf(profileDeps(), userId, () => githubTokenOf(userId, request.headers));
}

/** The viewer as a Profile sees them: their GitHub login and token, when signed in. */
export function profileViewer(request: Request): ProfileViewer & Viewer {
  const viewer = viewerOf(request);
  let login: Promise<string | null> | undefined;
  return {
    ...viewer,
    login: () => (login ??= viewer.session().then((s) => (s ? loginFor(request, s.userId) : null))),
    member: () => viewer.session().then((s) => s !== null),
    sees: async (owner, name) => {
      const s = await viewer.session();
      const token = s ? await viewer.token() : null;
      return !!s && !!token && canSee(deps(), s.id, token, owner, name);
    },
  };
}

/** Reads someone's public Profile for the signed-in person, with their own GitHub token, as anyone else would see it. */
export function publicReader(request: Request): ProfileViewer {
  const viewer = profileViewer(request);
  return {
    login: async () => null,
    token: viewer.token,
    member: viewer.member,
    sees: viewer.sees,
  };
}

/** The signed-in person's account id and GitHub login, or null. */
export async function personOf(
  request: Request,
): Promise<{ userId: string; login: string } | null> {
  const s = await auth.api.getSession({ headers: request.headers }).catch(() => null);
  if (!s) return null;
  const login = await loginFor(request, s.user.id);
  return login ? { userId: s.user.id, login } : null;
}
