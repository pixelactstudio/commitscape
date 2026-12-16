export const TOKEN_LOST =
  "GitHub no longer accepts your sign-in. Sign in again to read GitHub with your account.";

export const TOKEN_LOST_KEY = ["token-lost"] as const;

/** Whether an error says GitHub no longer accepts the signed-in person's token: a server error carrying the reason `token_lost`, or its words. */
export function isTokenLost(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  const detail = (e as { detail?: { reason?: unknown } }).detail;
  return detail?.reason === "token_lost" || e.message === TOKEN_LOST;
}
