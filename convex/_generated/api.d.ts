/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as aiAssistant from "../aiAssistant.js";
import type * as aiUsage from "../aiUsage.js";
import type * as bankLogic from "../bankLogic.js";
import type * as banks from "../banks.js";
import type * as biz from "../biz.js";
import type * as bizLogic from "../bizLogic.js";
import type * as calendarLogic from "../calendarLogic.js";
import type * as changes from "../changes.js";
import type * as checkIns from "../checkIns.js";
import type * as connections from "../connections.js";
import type * as covers from "../covers.js";
import type * as crons from "../crons.js";
import type * as dashboard from "../dashboard.js";
import type * as fileRotation from "../fileRotation.js";
import type * as fuel from "../fuel.js";
import type * as garage from "../garage.js";
import type * as garageLogic from "../garageLogic.js";
import type * as holidays from "../holidays.js";
import type * as http from "../http.js";
import type * as jobLeads from "../jobLeads.js";
import type * as lib_agent_apart from "../lib/agent/apart.js";
import type * as lib_agent_look from "../lib/agent/look.js";
import type * as lib_agent_prompt from "../lib/agent/prompt.js";
import type * as lib_agent_session from "../lib/agent/session.js";
import type * as lib_agent_things from "../lib/agent/things.js";
import type * as lib_agent_tools from "../lib/agent/tools.js";
import type * as lib_connected from "../lib/connected.js";
import type * as lib_files from "../lib/files.js";
import type * as lib_openrouter from "../lib/openrouter.js";
import type * as lib_owner from "../lib/owner.js";
import type * as lib_ownerId from "../lib/ownerId.js";
import type * as lib_shape from "../lib/shape.js";
import type * as lib_validate from "../lib/validate.js";
import type * as lib_when from "../lib/when.js";
import type * as lock from "../lock.js";
import type * as lockLogic from "../lockLogic.js";
import type * as mcp from "../mcp.js";
import type * as mcpLogic from "../mcpLogic.js";
import type * as mcpRun from "../mcpRun.js";
import type * as memberData from "../memberData.js";
import type * as memberLogic from "../memberLogic.js";
import type * as money from "../money.js";
import type * as savingsGoals from "../savingsGoals.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  aiAssistant: typeof aiAssistant;
  aiUsage: typeof aiUsage;
  bankLogic: typeof bankLogic;
  banks: typeof banks;
  biz: typeof biz;
  bizLogic: typeof bizLogic;
  calendarLogic: typeof calendarLogic;
  changes: typeof changes;
  checkIns: typeof checkIns;
  connections: typeof connections;
  covers: typeof covers;
  crons: typeof crons;
  dashboard: typeof dashboard;
  fileRotation: typeof fileRotation;
  fuel: typeof fuel;
  garage: typeof garage;
  garageLogic: typeof garageLogic;
  holidays: typeof holidays;
  http: typeof http;
  jobLeads: typeof jobLeads;
  "lib/agent/apart": typeof lib_agent_apart;
  "lib/agent/look": typeof lib_agent_look;
  "lib/agent/prompt": typeof lib_agent_prompt;
  "lib/agent/session": typeof lib_agent_session;
  "lib/agent/things": typeof lib_agent_things;
  "lib/agent/tools": typeof lib_agent_tools;
  "lib/connected": typeof lib_connected;
  "lib/files": typeof lib_files;
  "lib/openrouter": typeof lib_openrouter;
  "lib/owner": typeof lib_owner;
  "lib/ownerId": typeof lib_ownerId;
  "lib/shape": typeof lib_shape;
  "lib/validate": typeof lib_validate;
  "lib/when": typeof lib_when;
  lock: typeof lock;
  lockLogic: typeof lockLogic;
  mcp: typeof mcp;
  mcpLogic: typeof mcpLogic;
  mcpRun: typeof mcpRun;
  memberData: typeof memberData;
  memberLogic: typeof memberLogic;
  money: typeof money;
  savingsGoals: typeof savingsGoals;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
