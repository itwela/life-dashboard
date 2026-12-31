// Who may use this app, and the sign-in service that vouches for them. Neither is
// a secret: knowing them does not help anyone sign in. They are used by Convex
// (lib/owner.ts, auth.config.ts) and by the page gate (proxy.ts).
// Moving to a production Clerk instance changes both.
export const OWNER_CLERK_USER_ID = "user_3GMy9BnfSYC1M4RGNiEEzdUGYkn";
export const CLERK_ISSUER = "https://open-weevil-11.clerk.accounts.dev";
// The passes this app signs for itself while a connected AI uses a tool (convex/mcp.ts).
export const MCP_ISSUER = "https://mcp.life-dashboard.invalid";
export const MCP_AUDIENCE = "life-dashboard-tools";
