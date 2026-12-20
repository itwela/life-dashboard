import type { AuthConfig } from "convex/server";
import { CLERK_ISSUER } from "./lib/ownerId";

// Convex checks the signature, issuer and expiry of Clerk's session token itself.
// No applicationID: this Clerk instance belongs to this app alone, and
// lib/owner.ts accepts one user id, not "anyone signed in".
export default {
  providers: [
    { type: "customJwt", issuer: CLERK_ISSUER, jwks: `${CLERK_ISSUER}/.well-known/jwks.json`, algorithm: "RS256" },
  ],
} satisfies AuthConfig;
