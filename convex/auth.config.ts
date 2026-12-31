import type { AuthConfig } from "convex/server";
import { CLERK_ISSUER, MCP_AUDIENCE, MCP_ISSUER } from "./lib/ownerId";

// Convex checks the signature, issuer and expiry of Clerk's session token itself.
// No applicationID: this Clerk instance belongs to this app alone, and
// lib/owner.ts accepts one user id, not "anyone signed in".
export default {
  providers: [
    { type: "customJwt", issuer: CLERK_ISSUER, jwks: `${CLERK_ISSUER}/.well-known/jwks.json`, algorithm: "RS256" },
    // The other half of MCP_SIGNING_KEY, as a data: address. scripts/mcp-key.mjs makes the two.
    { type: "customJwt", issuer: MCP_ISSUER, applicationID: MCP_AUDIENCE, jwks: process.env.MCP_JWKS!, algorithm: "RS256" },
  ],
} satisfies AuthConfig;
