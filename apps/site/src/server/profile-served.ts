import "@tanstack/react-start/server-only";
import { getRequest } from "@tanstack/react-start/server";
import { sentProfile, type Profile } from "@commitscape/data";
import { aside, eachTime } from "@commitscape/server";
import { siteAnalytics } from "./context";
import { avatarOf } from "./faces";
import { mergedLastOf } from "./merged-last";
import { personDaysOf } from "./person-days";
import { profileNow, type ProfileViewer } from "./profiles";
import { profileDeps, profileViewer } from "./viewer";

type Reader = ReturnType<typeof profileViewer>;

const readers = new WeakMap<Request, Reader>();

function readerOf(request: Request): Reader {
  const reader = readers.get(request) ?? profileViewer(request);
  readers.set(request, reader);
  return reader;
}

const nobody = async () => null;

/** Who asks for a page about a person, known once in a request; as anyone else when `asOthers` is set. */
export function viewerFor(asOthers: boolean | undefined): Reader {
  const reader = readerOf(getRequest());
  return asOthers ? { ...reader, login: nobody } : reader;
}

/** A Profile on its way to a page, counted as served; the person's own visit reads the copy others see too. */
export async function served(viewer: Reader, login: string, profile: Profile) {
  const request = getRequest();
  void avatarOf(login);
  if (profile.scope === "self")
    void aside(() =>
      profileNow(profileDeps(), { ...viewer, login: nobody }, login, { wait: false }),
    ).catch(() => null);
  const s = await viewer.session();
  eachTime(request, ({ headers }) =>
    siteAnalytics().capture(
      "profile served",
      { userId: s?.userId ?? null, headers },
      { cold: profile.read.waiting === true, own: profile.scope === "self" },
      login.toLowerCase(),
    ),
  );
  return sentProfile(profile);
}

/** Reads what else a page about somebody new will ask for, so that it is there when it does. */
export async function readAhead(viewer: ProfileViewer, login: string) {
  const own = (await viewer.login().catch(() => null))?.toLowerCase() === login.toLowerCase();
  await aside(async (): Promise<unknown> =>
    own
      ? personDaysOf(profileDeps(), viewer, login, undefined, false)
      : mergedLastOf(profileDeps(), viewer, login),
  ).catch(() => null);
}
