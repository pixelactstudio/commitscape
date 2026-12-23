export type Failure = { title: string; words: string; ours: boolean };

const UNREACHED = /failed to fetch|networkerror|load failed/i;

const NOT_REACHED =
  "commitscape could not be reached from here. Check your connection, then try again.";

/** What a page that failed says: the Site's own sentence when the error carries one, else whose fault it is. */
export function failureOf(error: unknown): Failure {
  const message = error instanceof Error ? error.message.trim() : "";
  if (UNREACHED.test(message))
    return {
      title: "commitscape does not answer",
      words: NOT_REACHED,
      ours: false,
    };
  if (/^[A-Z].*\.$/.test(message))
    return { title: "That did not work", words: message, ours: false };
  return {
    title: "commitscape does not answer",
    words:
      "The fault is on our side. It is not your connection and not GitHub, and nothing in your repositories is touched.",
    ours: true,
  };
}

/** Why something failed, for a reader: a request that never arrived is said so, anything else keeps its own message. */
export function reasonOf(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return UNREACHED.test(message) ? NOT_REACHED : message;
}
