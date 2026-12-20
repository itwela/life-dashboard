type GetToken = (opts: { skipCache: boolean }) => Promise<string | null>;

const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

/** Clerk answered, and the answer was no. Anything else is the connection, not the sign-in. */
function wasRefused(e: unknown): boolean {
  const status = (e as { status?: unknown } | null)?.status;
  return typeof status === "number" && status >= 400 && status < 500 && status !== 408 && status !== 429;
}

/**
 * The session token for Convex, waiting out a dropped connection or a laptop waking up.
 *
 * Returning null tells Convex "signed out", which takes the dashboard off the screen along
 * with anything half typed. So null is only for a real sign-out; a failed request is retried.
 */
export async function convexToken(getToken: GetToken, skipCache: boolean): Promise<string | null> {
  for (let wait = 1_000; ; wait = Math.min(wait * 2, 15_000)) {
    try {
      const token = await getToken({ skipCache });
      if (token || !isOffline()) return token;
    } catch (e) {
      if (wasRefused(e)) return null;
    }
    await new Promise((done) => setTimeout(done, wait));
  }
}
