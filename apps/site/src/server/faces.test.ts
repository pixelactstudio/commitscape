import { afterEach, expect, test, vi } from "vite-plus/test";
import { avatarOf } from "./faces";

afterEach(() => {
  vi.useRealTimers();
});

const png = () => new Response("face", { headers: { "content-type": "image/png" } });

function github(...answers: (() => Response)[]) {
  const asked: string[] = [];
  const fetcher = (async (input: string | URL | Request) => {
    asked.push(String(input));
    const answer = answers[Math.min(asked.length, answers.length) - 1] ?? png;
    return answer();
  }) as typeof fetch;
  return { asked, fetcher };
}

const down = () => new Response("", { status: 503 });
const missing = () => new Response("", { status: 404 });
const offline = (): Response => {
  throw new Error("offline");
};

test("an avatar is fetched once an hour, and one GitHub says is not there is not asked for again within it", async () => {
  vi.useFakeTimers();
  const found = github(png);
  expect(await avatarOf("Kept", found.fetcher)).toBe("data:image/png;base64,ZmFjZQ==");
  await avatarOf("kept", found.fetcher);
  expect(found.asked).toHaveLength(1);
  vi.advanceTimersByTime(3_600_000);
  await avatarOf("kept", found.fetcher);
  expect(found.asked).toHaveLength(2);
  const none = github(missing);
  expect(await avatarOf("none", none.fetcher)).toBeNull();
  await avatarOf("none", none.fetcher);
  expect(none.asked).toHaveLength(1);
});

test("an avatar that could not be fetched is asked for again, and one had before is kept", async () => {
  vi.useFakeTimers();
  const late = github(down, offline, png);
  expect(await avatarOf("late", late.fetcher)).toBeNull();
  expect(await avatarOf("late", late.fetcher)).toBeNull();
  expect(await avatarOf("late", late.fetcher)).not.toBeNull();
  expect(late.asked).toHaveLength(3);
  const flaky = github(png, down, offline);
  const had = await avatarOf("flaky", flaky.fetcher);
  vi.advanceTimersByTime(3_600_000);
  expect(await avatarOf("flaky", flaky.fetcher)).toBe(had);
  expect(await avatarOf("flaky", flaky.fetcher)).toBe(had);
  expect(flaky.asked).toHaveLength(3);
});
