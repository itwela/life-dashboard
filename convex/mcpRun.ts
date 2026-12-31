"use node";

import { v } from "convex/values";
import { Session } from "./lib/agent/session";
import { useTool } from "./lib/agent/tools";
import { mcpAction } from "./lib/owner";
import { nowIn } from "./lib/when";

/** Uses one tool for a connected AI. Only this server can call it, with a pass it signs itself (convex/mcp.ts). */
export const run = mcpAction({
  args: { by: v.string(), name: v.string(), input: v.string() },
  handler: (ctx, { by, name, input }): Promise<{ text: string; failed: boolean }> => useTool(new Session(ctx, nowIn(undefined, Date.now())), by, name, input),
});
