import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { Resvg } from "@resvg/resvg-js";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import type { Profile } from "@commitscape/data";
import { now, reportPrefix, schema, storeReport } from "@commitscape/server";
import { CARD_DESIGN, CARDS, DEFAULT_OPTIONS, type DrawnKind } from "@commitscape/ui";
import { renderCard } from "@commitscape/ui/cards/render";
import { CARD_FIXTURE } from "../../../../packages/ui/src/cards/fixture";
import { testDeps } from "#/test/deps";
import {
  NO_CARDS,
  organisationCardData,
  peopleCardData,
  personCardData,
  storedProfile,
} from "./card-data";
import {
  CARD_FOR,
  cardImage as answered,
  cardsKept,
  drawAhead,
  type CardDeps,
} from "./cards";
import { saveChoices } from "./people";

const { profiles } = schema;

const FIRST_DAY = Math.floor(now() / 86_400) - 399;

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
  totals: {
    prsOpened: 40,
    prsMerged: 120,
    prsClosed: 3,
    prsOpen: 1,
    reviews: 90,
    commits: 900,
    issues: 4,
    hidden: 0,
    linesAdded: 9_000,
    linesRemoved: 2_000,
    hoursToMerge: 12,
    activeDays: 200,
    longestStreak: 12,
    currentStreak: 2,
    contributions: 1_200,
  } as Profile["totals"],
  years: [],
  months: [],
  calendar: { firstDay: FIRST_DAY, days: Array.from({ length: 400 }, (_, i) => i % 4) },
  repositories: [],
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

async function store(deps: Awaited<ReturnType<typeof cardDeps>>) {
  await deps.db.insert(profiles).values({
    login: "alice",
    scope: "public",
    identity: JSON.stringify(profile.identity),
    identityAt: now(),
    data: JSON.stringify(profile),
    fetchedAt: now(),
  });
}

const text = (body: Uint8Array) => new TextDecoder().decode(body);
const alice = { login: "alice" };

async function cardImage(...args: Parameters<typeof answered>) {
  try {
    return await answered(...args);
  } finally {
    await cardsKept();
  }
}

describe("a Card as an image", () => {
  test("drawn from the stored Profile, stored, then served as stored for six hours", async () => {
    const deps = await cardDeps();
    await store(deps);
    const first = await cardImage(deps, "numbers", alice, "dark", "svg");
    expect(first.type).toBe("image/svg+xml");
    expect(first.maxAge).toBe(CARD_FOR);
    expect(first.ms).not.toBeNull();
    expect(text(first.body)).toContain("@keyframes");
    const png = await cardImage(deps, "numbers", alice, "dark", "png");
    expect(Array.from(png.body.subarray(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(png.ms).toBeNull();
    expect((await cardImage(deps, "numbers", alice, "dark", "svg")).ms).toBeNull();
    expect(deps.faces).toEqual(["alice"]);
  });

  test("is answered before it is stored, served as drawn meanwhile, and never stored by halves", async () => {
    const deps = await cardDeps();
    await store(deps);
    let fail = () => {};
    const failing = new Promise<void>((resolve) => (fail = resolve));
    const put = deps.storage.put.bind(deps.storage);
    deps.storage.put = async (key, body, options) => {
      if (!key.endsWith(".png")) return put(key, body, options);
      await failing;
      throw new Error("storage is down");
    };
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const first = await answered(deps, "numbers", alice, "dark", "svg");
    const meanwhile = await answered(deps, "numbers", alice, "dark", "svg");
    expect(first.ms).not.toBeNull();
    expect(meanwhile.ms).toBeNull();
    expect(text(meanwhile.body)).toBe(text(first.body));
    fail();
    await cardsKept();
    expect(warned).toHaveBeenCalledOnce();
    expect([...deps.storage.objects.keys()].filter((k) => k.endsWith(".at"))).toEqual([]);
    expect((await cardImage(deps, "numbers", alice, "dark", "svg")).ms).not.toBeNull();
    warned.mockRestore();
  });

  test("is drawn again without a repository that closed since, though the stored image is not six hours old", async () => {
    const deps = await cardDeps();
    await store(deps);
    const worked = (name: string): Profile["repositories"][number] => ({
      owner: "acme",
      name,
      private: false,
      stars: 0,
      language: null,
      colour: null,
      commits: 3,
      prsOpened: 0,
      prsMerged: 0,
      reviews: 0,
      linesAdded: 0,
      linesRemoved: 0,
      first: null,
      last: null,
    });
    const at = now() - 60;
    await deps.db.update(profiles).set({
      data: JSON.stringify({
        ...profile,
        fetchedAt: at,
        repositories: [worked("rocket"), worked("engine")],
      }),
      fetchedAt: at,
    });
    const card = () => cardImage(deps, "where", alice, "light", "svg");
    await card();
    const later = (key: string) => deps.db.insert(schema.closings).values({ key, at: now() + 5 });
    await later("name:else/where");
    expect((await card()).ms).toBeNull();
    await later("name:acme/rocket");
    expect((await card()).ms).not.toBeNull();
    expect((await storedProfile(deps, "alice"))?.repositories.map((r) => r.name)).toEqual([
      "engine",
    ]);
    const project = (owner: string) => ({
      id: `${owner}/engine`,
      owner,
      name: "engine",
      status: "ok",
      codeLines: 10,
      commits30d: 1,
      maintainers: 1,
    });
    await deps.db.insert(schema.repositories).values([project("acme"), project("umbrella")]);
    const organisation = (owner: string) =>
      cardImage(deps, "organisation", { owner }, "light", "svg");
    await organisation("acme");
    await organisation("umbrella");
    expect((await organisation("acme")).ms).not.toBeNull();
    expect((await organisation("umbrella")).ms).toBeNull();
  });

  test("each choice is stored apart, a narrow one only for a Card that has a narrow form", async () => {
    const deps = await cardDeps();
    await store(deps);
    await cardImage(deps, "numbers", alice, "light", "svg", {
      colour: "ink",
      photo: false,
      shape: "card",
      narrow: true,
    });
    await cardImage(deps, "years", alice, "light", "svg", { ...DEFAULT_OPTIONS, narrow: true });
    expect([...deps.storage.objects.keys()].filter((k) => k.endsWith(".svg")).sort()).toEqual([
      `cards/u/alice/numbers-light-ink-nophoto-d${CARD_DESIGN}.svg`,
      `cards/u/alice/years-light-narrow-d${CARD_DESIGN}.svg`,
    ]);
    expect(deps.faces).toEqual(["alice"]);
  });

  test("a strip and a link preview of a Card are each stored apart from it, and are never narrow", async () => {
    const deps = await cardDeps();
    await store(deps);
    for (const shape of ["card", "strip", "preview"] as const)
      await cardImage(deps, "years", alice, "light", "svg", {
        ...DEFAULT_OPTIONS,
        shape,
        narrow: shape !== "card",
      });
    expect([...deps.storage.objects.keys()].filter((k) => k.endsWith(".svg")).sort()).toEqual([
      `cards/u/alice/years-light-d${CARD_DESIGN}.svg`,
      `cards/u/alice/years-light-preview-d${CARD_DESIGN}.svg`,
      `cards/u/alice/years-light-strip-d${CARD_DESIGN}.svg`,
    ]);
  });

  test("a stale one is served while a new one is drawn; with nothing stored, a Card that says so for a minute", async () => {
    const deps = await cardDeps();
    await store(deps);
    await cardImage(deps, "still", alice, "light", "svg");
    const at = [...deps.storage.objects.keys()].find((k) => k.endsWith(".at")) ?? "";
    await deps.storage.put(at, String(now() - CARD_FOR - 10), { type: "text/plain" });
    expect((await cardImage(deps, "still", alice, "light", "svg")).ms).toBeNull();
    await expect
      .poll(async () => Number(text((await deps.storage.get(at))?.body ?? new Uint8Array())))
      .toBeGreaterThan(now() - 60);
    const nobody = await cardImage(deps, "numbers", { login: "nobody" }, "light", "svg");
    expect(nobody.maxAge).toBe(60);
    expect(nobody.ms).toBeNull();
  });

  test("for nobody signed in a Card reads nothing from GitHub and starts no Build", async () => {
    const deps = await cardDeps();
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (input: string | URL | Request) => {
      asked.push(String(input instanceof Request ? input.url : input));
      return new Response("{}", { status: 500 });
    });
    await store(deps);
    for (const [kind, subject] of [
      ["numbers", { login: "nobody" }],
      ["works", { login: "nobody" }],
      ["versus", { login: "alice", versus: "nobody" }],
    ] as const) {
      expect((await cardImage(deps, kind, subject, "light", "svg")).maxAge).toBe(60);
    }
    await cardImage(deps, "where", alice, "light", "svg");
    await new Promise((done) => setTimeout(done, 50));
    expect(asked).toEqual([]);
    expect(deps.sent).toEqual([]);
    expect(await deps.db.select().from(profiles)).toHaveLength(1);
  });

  test("a Milestone not reached has no Card", async () => {
    const deps = await cardDeps();
    await store(deps);
    expect((await personCardData(deps, "alice"))?.milestone?.id).toBe("prs-100");
    await expect(
      cardImage(deps, "milestone", { ...alice, milestone: "star-10k" }, "light", "svg"),
    ).rejects.toThrow("No such Achievement");
  });

  test("a hidden person has no Cards, stored or not", async () => {
    const deps = await cardDeps();
    await store(deps);
    await cardImage(deps, "numbers", alice, "light", "png");
    await deps.db
      .insert(schema.user)
      .values({ id: "u", name: "Alice", email: "a@example.com", login: "alice" });
    await saveChoices(deps, "u", "alice", { hidden: true });
    await expect(cardImage(deps, "numbers", alice, "light", "png")).rejects.toThrow("no Cards");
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

describe("a repository's preview Card", () => {
  test("is drawn again from a newer Report while the kept copy is still new", async () => {
    const deps = await cardDeps();
    const answers = (commits: number) => ({
      "/api/outline?": { weeks: null },
      "/api/landscape?window=1y": {
        to: now(),
        now: { commits, people: 2 },
        hills: { rows: [{ path: "src", counts: [1, 2, 3] }] },
      },
    });
    await builtRepo(deps, "acme/rocket", answers(3));
    const card = async () =>
      text(
        (await cardImage(deps, "repository", { owner: "acme", repo: "rocket" }, "light", "svg"))
          .body,
      );
    const first = await card();
    const newer = reportPrefix("acme/rocket", "b2");
    await storeReport(
      deps.storage,
      newer,
      gzipSync(
        JSON.stringify({
          meta: { name: "acme/rocket", windows: ["1y"], window: "1y", anchor: 0, history: "full" },
          data: answers(4),
        }),
      ),
    );
    await deps.db.update(schema.repositories).set({ reportKey: newer });
    expect(await card()).toBe(first);
    await drawAhead(deps, "acme", "rocket");
    expect(await card()).not.toBe(first);
  });
});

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

describe("a repository's and an organisation's Cards", () => {
  const person = (id: number, login: string | null, commits: number) => ({
    person: { id, name: `P${id}`, colour: 0, login },
    commits,
  });

  test("the people of a repository, the most commits first", async () => {
    const deps = await cardDeps();
    await builtRepo(deps, "acme/rocket", {
      "/api/people?window=1y": {
        window: "1y",
        basis: { commits: 124, people: 3 },
        people: [person(1, "ada", 4), person(2, "bo", 90), person(3, null, 30)],
      },
    });
    const data = await peopleCardData(deps, "acme", "rocket");
    expect(data?.people.map((p) => p.login)).toEqual(["bo", null, "ada"]);
    expect(data?.total).toBe(3);
    const card = await cardImage(deps, "people", { owner: "acme", repo: "rocket" }, "light", "svg");
    expect(card.maxAge).toBe(CARD_FOR);
    await expect(
      cardImage(deps, "people", { owner: "acme", repo: "nothing" }, "light", "svg"),
    ).rejects.toThrow("no Cards");
  });

  test("a Card drawn ahead is drawn again once somebody in it chose to stay out of lists", async () => {
    const deps = await cardDeps();
    await builtRepo(deps, "acme/rocket", {
      "/api/people?window=1y": {
        window: "1y",
        basis: { commits: 94, people: 2 },
        people: [person(1, "ada", 4), person(2, "bo", 90)],
      },
    });
    await drawAhead(deps, "acme", "rocket", "people");
    const card = async () =>
      (await cardImage(deps, "people", { owner: "acme", repo: "rocket" }, "light", "svg")).ms;
    expect(await card()).toBeNull();
    await deps.db
      .insert(schema.user)
      .values({ id: "u-ada", name: "Ada", email: "ada@example.com", login: "ada" });
    await saveChoices(deps, "u-ada", "ada", { listed: false });
    expect(await card()).not.toBeNull();
  });

  test("a Bot is neither drawn nor counted among the people of a repository", async () => {
    const deps = await cardDeps();
    await builtRepo(deps, "acme/shuttle", {
      "/api/people?window=1y": {
        window: "1y",
        basis: { commits: 124, people: 3 },
        people: [person(1, "ada", 4), person(2, "renovate[bot]", 90), person(3, null, 30)],
      },
    });
    const data = await peopleCardData(deps, "acme", "shuttle");
    expect(data?.people.map((p) => p.login)).toEqual([null, "ada"]);
    expect(data?.total).toBe(2);
  });

  test("a repository held as private gets the same words and status as one with no Report or none at all", async () => {
    const deps = await cardDeps();
    const row = { owner: "acme", status: "ok" };
    await deps.db.insert(schema.repositories).values([
      { ...row, id: "acme/secret", name: "secret", isPrivate: true },
      { ...row, id: "acme/hidden", name: "hidden", isPrivate: true, reportKey: "reports/hidden" },
      { ...row, id: "acme/unread", name: "unread" },
    ]);
    for (const repo of ["secret", "hidden", "unread", "nothing"]) {
      const subject = { owner: "acme", repo };
      await expect(cardImage(deps, "people", subject, "light", "svg")).rejects.toMatchObject({
        status: 404,
        message: NO_CARDS,
      });
      await expect(peopleCardData(deps, "acme", repo)).rejects.toMatchObject({
        status: 404,
        message: NO_CARDS,
      });
    }
  });

  test("an organisation's Card holds its public repositories only", async () => {
    const deps = await cardDeps();
    const row = (name: string, codeLines: number, isPrivate = false) => ({
      id: `acme/${name}`,
      owner: "acme",
      name,
      status: "ok",
      codeLines,
      commits30d: 3,
      maintainers: 2,
      isPrivate,
    });
    await deps.db
      .insert(schema.repositories)
      .values([row("small", 10), row("large", 90), row("secret", 500, true)]);
    const data = await organisationCardData(deps, "ACME");
    expect(data.projects.map((p) => p.name)).toEqual(["large", "small"]);
    expect(data.lines).toBe(100);
  });
});

const BUDGET_MS = Number(process.env.CARD_BUDGET_MS ?? 200);

describe("every Card as a PNG", () => {
  const out = join(import.meta.dirname, "__snapshots__", "cards");
  mkdirSync(out, { recursive: true });
  for (const kind of Object.keys(CARDS) as DrawnKind[]) {
    for (const theme of ["light", "dark"] as const) {
      test(`${kind} in ${theme}, in its time`, async () => {
        const draw = () =>
          renderCard(kind, CARD_FIXTURE[kind] as never, {
            theme,
            options: DEFAULT_OPTIONS,
            images: {},
            site: "commitscape.example",
          });
        await draw();
        let ms = Infinity;
        let png: Uint8Array = new Uint8Array();
        for (let i = 0; i < 3; i++) {
          const started = performance.now();
          const drawn = await draw();
          png = new Resvg(drawn.still, {
            fitTo: { mode: "zoom", value: 2 },
            font: { loadSystemFonts: false },
          })
            .render()
            .asPng();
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
