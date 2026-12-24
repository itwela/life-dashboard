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
import type * as calendarLogic from "../calendarLogic.js";
import type * as checkIns from "../checkIns.js";
import type * as crons from "../crons.js";
import type * as dashboard from "../dashboard.js";
import type * as fileRotation from "../fileRotation.js";
import type * as fuel from "../fuel.js";
import type * as http from "../http.js";
import type * as jobLeads from "../jobLeads.js";
import type * as lib_files from "../lib/files.js";
import type * as lib_openrouter from "../lib/openrouter.js";
import type * as lib_owner from "../lib/owner.js";
import type * as lib_ownerId from "../lib/ownerId.js";
import type * as lib_validate from "../lib/validate.js";
import type * as lock from "../lock.js";
import type * as lockLogic from "../lockLogic.js";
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
  calendarLogic: typeof calendarLogic;
  checkIns: typeof checkIns;
  crons: typeof crons;
  dashboard: typeof dashboard;
  fileRotation: typeof fileRotation;
  fuel: typeof fuel;
  http: typeof http;
  jobLeads: typeof jobLeads;
  "lib/files": typeof lib_files;
  "lib/openrouter": typeof lib_openrouter;
  "lib/owner": typeof lib_owner;
  "lib/ownerId": typeof lib_ownerId;
  "lib/validate": typeof lib_validate;
  lock: typeof lock;
  lockLogic: typeof lockLogic;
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
