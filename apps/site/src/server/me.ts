import "@tanstack/react-start/server-only";
import { and, eq } from "drizzle-orm";
import {
  cachedGet,
  noteSeenClosed,
  removeCopiesOf,
  removeReports,
  schema,
  type Db,
  type Storage,
} from "@commitscape/server";
import { apiOf, GITHUB_TTL, type GitHubDeps } from "./github";
import { TOKEN_LOST } from "#/lib/token-lost";
import { SiteError } from "./http";

export type Mine = {
  user: { login: string | null; name: string | null; avatar: string | null };
  installations: {
    id: number;
    account: string;
    org: boolean;
    repositories: {
      githubId: number | null;
      name: string;
      private: boolean;
      description: string | null;
      language: string | null;
      stars: number;
      pushedAt: number | null;
    }[];
  }[];
  install: string | null;
};

type Repo = {
  id?: number;
  full_name: string;
  private: boolean;
  description: string | null;
  language?: string | null;
  stargazers_count?: number;
  pushed_at?: string | null;
};

const PAGES = 10;

/** The signed-in person and every repository the GitHub App may read for them, asked with their own token and kept a minute under their scope. */
export async function mine(
  deps: GitHubDeps,
  userId: string,
  user: { login: string | null; name: string | null; image: string | null },
  token: string,
  slug?: string,
): Promise<Mine> {
  const get = <T>(path: string) =>
    cachedGet<T>(deps.db, {
      url: `${apiOf(deps.github)}${path}`,
      token,
      scope: `user:${userId}`,
      ttl: GITHUB_TTL.installations,
      fetcher: deps.github.fetcher,
    });
  const installed = await get<{
    installations?: { id: number; account: { login: string; type?: string } }[];
  }>("/user/installations?per_page=100");
  if (installed.status === 401) throw new SiteError(401, TOKEN_LOST, { reason: "token_lost" });
  const installations = installed.body?.installations ?? [];
  const lists = await Promise.all(
    installations.slice(0, 20).map(async (i) => {
      const repos: Repo[] = [];
      for (let page = 1; page <= PAGES; page++) {
        const answer = await get<{ repositories?: Repo[] }>(
          `/user/installations/${i.id}/repositories?per_page=100${page > 1 ? `&page=${page}` : ""}`,
        );
        const found = answer.body?.repositories ?? [];
        repos.push(...found);
        if (found.length < 100) break;
      }
      return {
        id: i.id,
        account: i.account.login,
        org: i.account.type === "Organization",
        repositories: repos.map((r) => ({
          githubId: r.id ?? null,
          name: r.full_name,
          private: r.private,
          description: r.description,
          language: r.language ?? null,
          stars: r.stargazers_count ?? 0,
          pushedAt: r.pushed_at ? Math.floor(Date.parse(r.pushed_at) / 1000) : null,
        })),
      };
    }),
  );
  await noteSeenClosed(
    deps.db,
    lists.flatMap((l) =>
      l.repositories
        .filter((r) => r.private)
        .map((r) => ({ name: r.name, githubId: r.githubId })),
    ),
  );
  return {
    user: { login: user.login, name: user.name, avatar: user.image },
    installations: lists,
    install: slug ? `https://github.com/apps/${slug}/installations/new` : null,
  };
}

/** Deletes a person's account, sessions, connected Reports and the Copies they made. */
export async function deleteMyData(db: Db, storage: Storage, userId: string): Promise<number> {
  const theirs = await db
    .select()
    .from(schema.repositories)
    .where(eq(schema.repositories.connectedBy, userId));
  await removeReports(db, storage, theirs);
  await removeCopiesOf(db, storage, userId);
  const [who] = await db
    .select({ login: schema.user.login })
    .from(schema.user)
    .where(eq(schema.user.id, userId));
  if (who?.login) {
    await db
      .delete(schema.profiles)
      .where(
        and(eq(schema.profiles.login, who.login.toLowerCase()), eq(schema.profiles.scope, "self")),
      );
    await db
      .delete(schema.personDays)
      .where(
        and(
          eq(schema.personDays.login, who.login.toLowerCase()),
          eq(schema.personDays.scope, "self"),
        ),
      );
    await db
      .delete(schema.privateWork)
      .where(eq(schema.privateWork.login, who.login.toLowerCase()));
    await db.delete(schema.people).where(eq(schema.people.login, who.login.toLowerCase()));
  }
  await db.delete(schema.user).where(eq(schema.user.id, userId));
  return theirs.length;
}
