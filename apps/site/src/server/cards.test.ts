import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { Resvg } from "@resvg/resvg-js";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import type { Profile } from "@commitscape/data";
import { now, reportPrefix, schema, storeReport } from "@commitscape/server";
import { CARDS, DEFAULT_STYLE } from "@commitscape/ui";
import { renderCard } from "@commitscape/ui/cards/render";
import {
  ACHIEVEMENT,
  ACTIVITY,
  ARCHETYPE,
  HALL,
  PROFILE,
  STANDING,
  VERSUS,
} from "../../../../packages/ui/src/cards/fixture";
import { testDeps } from "#/test/deps";
import { CARD_FOR, cardImage, profileCardData, repoActivityData, type CardDeps } from "./cards";
import { saveChoices } from "./people";

const { profiles } = schema;

const profile: Profile = {
  identity: {
    login: "alice",
    githubId: 1,
    name: "Alice Example",
    avatar: "",
    bio: null,
    company: null,
    location: null,
    website: null,
    twitter: null,
    followers: 0,
    createdAt: "2020-01-01T00:00:00Z",
    kind: "user",
  },
  fetchedAt: 1,
  scope: "public",
  totals: PROFILE.totals,
  years: PROFILE.years,
  months: [],
  calendar: PROFILE.calendar,
  repositories: PROFILE.repositories,
  partners: [],
  prs: [],
  read: { prs: 0, prsTotal: 0, requests: 0, complete: true },
};

async function cardDeps(): Promise<
  CardDeps & {
    storage: Awaited<ReturnType<typeof testDeps>>["storage"];
    sent: string[];
    faces: string[];
  }
> {
  const base = await testDeps();
  const faces: string[] = [];
  return {
    ...base,
    site: "commitscape.example",
    avatar: async (login) => (faces.push(login), null),
    faces,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a Card as an image", () => {
  test("drawn from the stored Profile, stored, then served as stored for six hours", async () => {
    const deps = await cardDeps();
    await deps.db.insert(profiles).values({
      login: "alice",
      scope: "public",
      identity: JSON.stringify(profile.identity),
      identityAt: now(),
      data: JSON.stringify(profile),
      fetchedAt: now(),
    });
    const first = await cardImage(deps, "totals", { login: "alice" }, "dark", "svg");
    expect(first.type).toBe("image/svg+xml");
    expect(first.maxAge).toBe(CARD_FOR);
    expect(first.ms).not.toBeNull();
    expect(new TextDecoder().decode(first.body)).toContain("@keyframes");
    const png = await cardImage(deps, "totals", { login: "alice" }, "dark", "png");
    expect(Array.from(png.body.subarray(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(png.ms).toBeNull();
    const again = await cardImage(deps, "totals", { login: "alice" }, "dark", "svg");
    expect(again.ms).toBeNull();
    expect(deps.faces).toEqual(["alice"]);
  });

  test("is drawn again without a repository that closed since, though the stored image is not six hours old", async () => {
    const deps = await cardDeps();
    await deps.db.insert(profiles).values({
      login: "alice",
      scope: "public",
      identity: JSON.stringify(profile.identity),
      identityAt: now(),
      data: JSON.stringify(profile),
      fetchedAt: now() - 60,
    });
    const card = () => cardImage(deps, "repositories", { login: "alice" }, "light", "svg");
    const first = await card();
    expect((await card()).ms).toBeNull();
    await deps.db.insert(schema.closings).values({ key: "name:else/where", at: now() + 5 });
    expect((await card()).ms).toBeNull();
    await deps.db.insert(schema.closings).values({ key: "name:acme/rocket", at: now() + 5 });
    const after = await card();
    expect(after.ms).not.toBeNull();
    expect(Buffer.from(after.body).equals(Buffer.from(first.body))).toBe(false);
    const data = await profileCardData(deps, "alice");
    expect(JSON.stringify(data)).not.toContain('"rocket"');
  });

  test("a colour outside the swatches is drawn once and kept in memory, never stored", async () => {
    const deps = await cardDeps();
    await deps.db.insert(profiles).values({
      login: "alice",
      scope: "public",
      identity: JSON.stringify(profile.identity),
      identityAt: now(),
      data: JSON.stringify(profile),
      fetchedAt: now(),
    });
    const style = { ...DEFAULT_STYLE, accent: "123457" };
    const first = await cardImage(deps, "totals", { login: "alice" }, "dark", "png", style);
    expect(first.ms).not.toBeNull();
    const svg = await cardImage(deps, "totals", { login: "alice" }, "dark", "svg", style);
    expect(svg.ms).toBeNull();
    expect(new TextDecoder().decode(svg.body)).toContain("<svg");
    expect([...deps.storage.objects.keys()]).toEqual([]);
  });

  test("a stale one is served while a new one is drawn; with nothing stored, a pending card for a minute", async () => {
    const deps = await cardDeps();
    await deps.db.insert(profiles).values({
      login: "alice",
      scope: "public",
      identity: JSON.stringify(profile.identity),
      identityAt: now(),
      data: JSON.stringify(profile),
      fetchedAt: now(),
    });
    await cardImage(deps, "survival", { login: "alice" }, "light", "svg");
    const at = [...deps.storage.objects.keys()].find((k) => k.endsWith(".at")) ?? "";
    await deps.storage.put(at, String(now() - CARD_FOR - 10), { type: "text/plain" });
    const stale = await cardImage(deps, "survival", { login: "alice" }, "light", "svg");
    expect(stale.ms).toBeNull();
    await expect
      .poll(async () => Number(new TextDecoder().decode((await deps.storage.get(at))?.body)))
      .toBeGreaterThan(now() - 60);
    const nobody = await cardImage(deps, "totals", { login: "nobody" }, "light", "svg");
    expect(nobody.maxAge).toBe(60);
    expect(new TextDecoder().decode(nobody.body)).toContain("<svg");
  });

  test("for nobody signed in a Card reads nothing from GitHub and starts no Build: someone not read yet gets the pending Card, in a Versus too", async () => {
    const deps = await cardDeps();
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (input: string | URL | Request) => {
      asked.push(String(input instanceof Request ? input.url : input));
      return new Response("{}", { status: 500 });
    });
    await deps.db.insert(profiles).values({
      login: "alice",
      scope: "public",
      identity: JSON.stringify(profile.identity),
      identityAt: now(),
      data: JSON.stringify(profile),
      fetchedAt: now(),
    });
    for (const [kind, subject] of [
      ["totals", { login: "nobody" }],
      ["archetype", { login: "nobody" }],
      ["versus", { login: "alice", versus: "nobody" }],
    ] as const) {
      const card = await cardImage(deps, kind, subject, "light", "svg");
      expect(card.maxAge).toBe(60);
    }
    await new Promise((done) => setTimeout(done, 50));
    expect(asked).toEqual([]);
    expect(deps.sent).toEqual([]);
    expect(await deps.db.select().from(profiles)).toHaveLength(1);
  });

  test("a Profile is read for the Cards only through the reader the signed-in gallery gives, and only when none is stored", async () => {
    const deps = await cardDeps();
    let reads = 0;
    const read = async () => void reads++;
    expect(await profileCardData(deps, "alice")).toBeNull();
    expect(await profileCardData(deps, "alice", read)).toBeNull();
    expect(reads).toBe(1);
    await deps.db.insert(profiles).values({
      login: "alice",
      scope: "public",
      identity: JSON.stringify(profile.identity),
      identityAt: now(),
      data: JSON.stringify(profile),
      fetchedAt: now(),
    });
    expect(await profileCardData(deps, "alice", read)).toMatchObject({
      identity: { login: "alice" },
    });
    expect(reads).toBe(1);
  });

  test("a hidden person has no Cards, stored or not", async () => {
    const deps = await cardDeps();
    await deps.db.insert(profiles).values({
      login: "alice",
      scope: "public",
      identity: JSON.stringify(profile.identity),
      identityAt: now(),
      data: JSON.stringify(profile),
      fetchedAt: now(),
    });
    await cardImage(deps, "totals", { login: "alice" }, "light", "png");
    await deps.db
      .insert(schema.user)
      .values({ id: "u", name: "Alice", email: "a@example.com", login: "alice" });
    await saveChoices(deps, "u", "alice", { hidden: true });
    await expect(cardImage(deps, "totals", { login: "alice" }, "light", "png")).rejects.toThrow(
      "no Cards",
    );
  });
});

async function builtRepo(deps: Awaited<ReturnType<typeof cardDeps>>, id: string, answers: object) {
  const [owner = "", name = ""] = id.split("/");
  const reportKey = reportPrefix(id, "b1");
  await deps.db.insert(schema.repositories).values({
    id,
    owner,
    name,
    status: "ok",
    githubId: 7,
    reportKey,
    reportAt: now() - 60,
    factsAt: now(),
  });
  await storeReport(
    deps.storage,
    reportKey,
    gzipSync(
      JSON.stringify({
        meta: { name: id, windows: ["1y"], window: "1y", anchor: 0, history: "full" },
        data: answers,
      }),
    ),
  );
}

const VITALS = {
  anchor: now(),
  status: "quiet",
  last_commit: now() - 86_400 * 100,
  maintainers: [],
  bus_factor: 3,
  releases: { in_year: 1, typical_gap_days: null, since_last_days: 40 },
};

describe("a repository's badges", () => {
  test("say what the Report's Vitals say, and are stored like any Card", async () => {
    const deps = await cardDeps();
    await builtRepo(deps, "acme/rocket", { "/api/vitals?": VITALS });
    const read = async (kind: "badge-status" | "badge-bus-factor" | "badge-last-release") =>
      new TextDecoder().decode(
        (await cardImage(deps, kind, { owner: "acme", repo: "rocket" }, "light", "svg")).body,
      );
    expect(await read("badge-status")).toContain("status: quiet");
    expect(await read("badge-bus-factor")).toContain("bus factor: 3");
    expect(await read("badge-last-release")).toContain("last release: 40 days ago");
    const stored = await cardImage(
      deps,
      "badge-status",
      { owner: "acme", repo: "rocket" },
      "light",
      "svg",
    );
    expect(stored.maxAge).toBe(CARD_FOR);
    expect(stored.ms).toBeNull();
    expect([...deps.storage.objects.keys()].some((k) => k.endsWith(".png"))).toBe(false);
  });

  test("an unbuilt repository gets a grey badge for a minute, a private one none, and none comes as a PNG", async () => {
    const deps = await cardDeps();
    const unbuilt = await cardImage(
      deps,
      "badge-maintainers",
      { owner: "acme", repo: "nothing" },
      "dark",
      "svg",
    );
    expect(unbuilt.maxAge).toBe(60);
    expect(new TextDecoder().decode(unbuilt.body)).toContain("maintainers: not built");
    await deps.db.insert(schema.repositories).values({
      id: "acme/secret",
      owner: "acme",
      name: "secret",
      status: "ok",
      isPrivate: true,
    });
    await expect(
      cardImage(deps, "badge-status", { owner: "acme", repo: "secret" }, "light", "svg"),
    ).rejects.toThrow("no Cards");
    await expect(
      cardImage(deps, "badge-status", { owner: "acme", repo: "nothing" }, "light", "png"),
    ).rejects.toThrow("SVG only");
  });
});

describe("a repository's activity Card", () => {
  const DAY = 86_400;
  const first = Date.UTC(2025, 0, 30) / 1000 / DAY;
  const days = Array.from({ length: 365 }, (_, i) => [i % 3, i % 5 === 0 ? 2 : 0]);
  const person = (id: number, login: string | null, commits: number) => ({
    person: { id, name: `P${id}`, colour: 0, login },
    commits,
  });
  const answers = {
    "/api/activity?window=1y": { window: "1y", first_day: first, people: [], days },
    "/api/people?window=1y": {
      window: "1y",
      people: [person(1, "ada", 4), person(2, "bo", 90), person(3, null, 30)],
      bus_factor: {
        line: 0.8,
        commits: 124,
        held: 120,
        people: [person(2, "bo", 90), person(3, null, 30)],
      },
    },
  };

  test("adds up to the Activity answer's commits, month by month, and says when pull requests were not read", async () => {
    const deps = await cardDeps();
    await builtRepo(deps, "acme/rocket", answers);
    const d = await repoActivityData(deps, "acme", "rocket");
    const total = days.reduce((s, day) => s + day.reduce((a, n) => a + n, 0), 0);
    expect(d?.commits).toBe(total);
    expect(d?.months.reduce((s, m) => s + m.commits, 0)).toBe(total);
    expect(d?.months[0]?.start).toBe(Date.UTC(2025, 0, 1) / 1000);
    expect(d?.months).toHaveLength(13);
    expect(d?.merged).toBeNull();
    expect(d?.months.every((m) => m.merged === null)).toBe(true);
    expect(d?.issues).toBeNull();
    expect(d?.people.map((p) => p.login)).toEqual(["bo", null, "ada"]);
    expect(d?.busFactor).toBe(2);
    expect(await repoActivityData(deps, "acme", "nothing")).toBeNull();
  });

  test("counts merged pull requests by the month they were merged in, once they were read", async () => {
    const deps = await cardDeps();
    await builtRepo(deps, "acme/rocket", answers);
    await deps.db
      .update(schema.repositories)
      .set({ pullsReadAt: now() })
      .where(eq(schema.repositories.id, "acme/rocket"));
    const pr = (number: number, mergedAt: number | null) => ({
      repoId: "acme/rocket",
      number,
      author: "bo",
      state: mergedAt === null ? "OPEN" : "MERGED",
      title: `PR ${number}`,
      createdAt: 1,
      mergedAt,
      updatedAt: 1,
      additions: 1,
      deletions: 1,
    });
    await deps.db
      .insert(schema.pullRequests)
      .values([
        pr(1, Date.UTC(2025, 2, 3) / 1000),
        pr(2, Date.UTC(2025, 2, 30) / 1000),
        pr(3, Date.UTC(2025, 5, 1) / 1000),
        pr(4, Date.UTC(2024, 5, 1) / 1000),
        pr(5, null),
      ]);
    const d = await repoActivityData(deps, "acme", "rocket");
    expect(d?.merged).toBe(3);
    expect(d?.months.find((m) => m.start === Date.UTC(2025, 2, 1) / 1000)?.merged).toBe(2);
    expect(d?.months.find((m) => m.start === Date.UTC(2025, 1, 1) / 1000)?.merged).toBe(0);
  });
});

const BUDGET_MS = Number(process.env.CARD_BUDGET_MS ?? 200);

describe("every Card as a PNG", () => {
  const out = join(import.meta.dirname, "__snapshots__", "cards");
  mkdirSync(out, { recursive: true });
  const data = {
    totals: PROFILE,
    survival: PROFILE,
    repositories: PROFILE,
    calendar: PROFILE,
    languages: PROFILE,
    preview: PROFILE,
    standing: STANDING,
    "hall-of-fame": HALL,
    "repo-compact": HALL,
    "repo-stats": HALL,
    "repo-faces": HALL,
    "repo-activity": ACTIVITY,
    versus: VERSUS,
    archetype: ARCHETYPE,
    achievement: ACHIEVEMENT,
  } as const;
  for (const kind of Object.keys(CARDS) as (keyof typeof CARDS)[]) {
    for (const theme of ["light", "dark"] as const) {
      test(`${kind} in ${theme}, under 200 ms`, async () => {
        const spec = CARDS[kind] as (typeof CARDS)["totals"];
        await renderCard(spec, data[kind] as never, theme, {
          images: {},
          site: "commitscape.example",
        });
        let ms = Infinity;
        let png: Uint8Array = new Uint8Array();
        for (let i = 0; i < 3; i++) {
          const started = performance.now();
          const drawn = await renderCard(spec, data[kind] as never, theme, {
            images: {},
            site: "commitscape.example",
          });
          png = new Resvg(drawn.still, { fitTo: { mode: "zoom", value: 2 } }).render().asPng();
          ms = Math.min(ms, performance.now() - started);
        }
        writeFileSync(join(out, `${kind}-${theme}.png`), png);
        await expect(`${createHash("sha256").update(png).digest("hex")}\n`).toMatchFileSnapshot(
          join(out, `${kind}-${theme}.png.sha256`),
        );
        expect(ms).toBeLessThan(BUDGET_MS);
      });
    }
  }
});
