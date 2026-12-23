/** What somebody was asking for when they were sent to sign in. */
export type Place =
  | { kind: "repository"; owner: string; name: string }
  | { kind: "other"; where: string | null };

export type SignInProblem =
  | "cancelled"
  | "expired"
  | "no_answer"
  | "not_configured"
  | "unreachable"
  | "refused";

export type SignInWords = {
  title: string[];
  text: string;
  action: string;
  note: string | null;
};

const REPOSITORY = /^\/gh\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100})(?:[/?#]|$)/;

const PERSON = /^\/u\/([A-Za-z0-9-]{1,39})(?:[/?#]|$)/;

/** What the address somebody will come back to is about, read from the address alone. */
export function placeOf(next: string, home: string): Place {
  if (next === home) return { kind: "other", where: null };
  const repository = REPOSITORY.exec(next);
  if (repository) return { kind: "repository", owner: repository[1]!, name: repository[2]! };
  const person = PERSON.exec(next);
  return { kind: "other", where: person ? `@${person[1]}` : "That page" };
}

/** Why signing in did not happen, from the code the sign-in came back with. */
export function problemOf(code: string | null | undefined): SignInProblem | null {
  if (!code) return null;
  if (code === "expired") return "expired";
  if (code === "access_denied") return "cancelled";
  if (code === "PROVIDER_NOT_FOUND") return "not_configured";
  if (code === "unreachable") return "unreachable";
  if (code === "unable_to_get_user_info" || code === "internal_server_error") return "no_answer";
  return "refused";
}

const PROBLEMS: Record<SignInProblem, Omit<SignInWords, "title" | "note"> & { title: string }> = {
  cancelled: {
    title: "You are not signed in",
    text: "You stopped on GitHub, and nothing was handed over.",
    action: "Sign in with GitHub",
  },
  expired: {
    title: "Sign in again",
    text: "Your session has ended. Your pins, your Cards and your links are as you left them.",
    action: "Sign in with GitHub",
  },
  no_answer: {
    title: "GitHub does not answer",
    text: "Signing in goes through GitHub, so it has to wait. A Report that somebody sent you by its link still opens.",
    action: "Try again",
  },
  not_configured: {
    title: "Nobody can sign in here yet",
    text: "This copy of commitscape is not connected to GitHub. Whoever runs it can do that in its settings.",
    action: "How to connect it",
  },
  unreachable: {
    title: "Signing in could not start",
    text: "The Site did not answer. Check your connection and try again.",
    action: "Try again",
  },
  refused: {
    title: "GitHub did not sign you in",
    text: "Try again. If it keeps failing, check that commitscape is allowed in your GitHub settings, under Applications.",
    action: "Try again",
  },
};

/** The words of the sign-in page. For a repository they never say whether it is read, exists or was asked for before. */
export function signInWords(place: Place, problem: SignInProblem | null): SignInWords {
  if (problem) {
    const words = PROBLEMS[problem];
    return {
      title: [words.title],
      text: words.text,
      action: words.action,
      note: problem === "cancelled" && place.kind === "repository" ? "Nothing was read." : null,
    };
  }
  if (place.kind === "repository")
    return {
      title: [`Sign in, and ${place.name}`, "is read for you"],
      text: "GitHub lets each person read so much an hour, so it is read with yours, and nothing starts before that.",
      action: "Sign in with GitHub",
      note: null,
    };
  return {
    title: ["Sign in to commitscape"],
    text: place.where
      ? `${place.where} needs you signed in with GitHub.`
      : "See what you built on GitHub, where you stand among the people you build with, and Cards to share it.",
    action: "Sign in with GitHub",
    note: null,
  };
}
