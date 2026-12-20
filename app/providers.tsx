"use client";

import { useAuth } from "@clerk/nextjs";
import { ConvexProviderWithAuth, ConvexReactClient } from "convex/react";
import { ReactNode, useCallback, useMemo } from "react";
import { convexToken } from "./convexToken";

// Without initialAuthTokenReuse the client asks for a second token straight after the
// first. If both come back identical it stops refreshing, and the next save after the
// token runs out fails.
const convex = new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL!, { initialAuthTokenReuse: true });

/**
 * Hands Clerk's session token to Convex, which verifies it (convex/auth.config.ts).
 * Not ConvexProviderWithClerk: from convex 1.34 that one needs a "convex" token
 * template in Clerk, and without it every request arrives signed out.
 */
function useClerkForConvex() {
  const { isLoaded, isSignedIn, getToken, sessionId } = useAuth();
  const fetchAccessToken = useCallback(
    ({ forceRefreshToken }: { forceRefreshToken: boolean }) => convexToken(getToken, forceRefreshToken),
    // getToken changes identity on every render; the session is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sessionId],
  );
  return useMemo(
    () => ({ isLoading: !isLoaded, isAuthenticated: isSignedIn ?? false, fetchAccessToken }),
    [isLoaded, isSignedIn, fetchAccessToken],
  );
}

export function Providers({ children }: { children: ReactNode }) {
  return <ConvexProviderWithAuth client={convex} useAuth={useClerkForConvex}>{children}</ConvexProviderWithAuth>;
}
