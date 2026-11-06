/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as admin from "../admin.js";
import type * as adminProfiles from "../adminProfiles.js";
import type * as auth from "../auth.js";
import type * as crons from "../crons.js";
import type * as favorites from "../favorites.js";
import type * as http from "../http.js";
import type * as images from "../images.js";
import type * as imaging_engine from "../imaging/engine.js";
import type * as imaging_models_faceDetectorFull from "../imaging/models/faceDetectorFull.js";
import type * as imaging_models_movenetMultipose from "../imaging/models/movenetMultipose.js";
import type * as imaging_pipeline from "../imaging/pipeline.js";
import type * as lib_access from "../lib/access.js";
import type * as lib_audit from "../lib/audit.js";
import type * as lib_billing from "../lib/billing.js";
import type * as lib_dates from "../lib/dates.js";
import type * as lib_email from "../lib/email.js";
import type * as lib_imageTokens from "../lib/imageTokens.js";
import type * as lib_permissions from "../lib/permissions.js";
import type * as lib_photos from "../lib/photos.js";
import type * as lib_profiles from "../lib/profiles.js";
import type * as lib_rateLimit from "../lib/rateLimit.js";
import type * as lib_settings from "../lib/settings.js";
import type * as lib_storage from "../lib/storage.js";
import type * as lib_subscriptions from "../lib/subscriptions.js";
import type * as lib_tiers from "../lib/tiers.js";
import type * as lib_validators from "../lib/validators.js";
import type * as migrations from "../migrations.js";
import type * as passwordReset from "../passwordReset.js";
import type * as paymentAccounts from "../paymentAccounts.js";
import type * as payments from "../payments.js";
import type * as photos from "../photos.js";
import type * as plans from "../plans.js";
import type * as profiles from "../profiles.js";
import type * as reports from "../reports.js";
import type * as seed from "../seed.js";
import type * as settings from "../settings.js";
import type * as subscriptions from "../subscriptions.js";
import type * as unlocks from "../unlocks.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  admin: typeof admin;
  adminProfiles: typeof adminProfiles;
  auth: typeof auth;
  crons: typeof crons;
  favorites: typeof favorites;
  http: typeof http;
  images: typeof images;
  "imaging/engine": typeof imaging_engine;
  "imaging/models/faceDetectorFull": typeof imaging_models_faceDetectorFull;
  "imaging/models/movenetMultipose": typeof imaging_models_movenetMultipose;
  "imaging/pipeline": typeof imaging_pipeline;
  "lib/access": typeof lib_access;
  "lib/audit": typeof lib_audit;
  "lib/billing": typeof lib_billing;
  "lib/dates": typeof lib_dates;
  "lib/email": typeof lib_email;
  "lib/imageTokens": typeof lib_imageTokens;
  "lib/permissions": typeof lib_permissions;
  "lib/photos": typeof lib_photos;
  "lib/profiles": typeof lib_profiles;
  "lib/rateLimit": typeof lib_rateLimit;
  "lib/settings": typeof lib_settings;
  "lib/storage": typeof lib_storage;
  "lib/subscriptions": typeof lib_subscriptions;
  "lib/tiers": typeof lib_tiers;
  "lib/validators": typeof lib_validators;
  migrations: typeof migrations;
  passwordReset: typeof passwordReset;
  paymentAccounts: typeof paymentAccounts;
  payments: typeof payments;
  photos: typeof photos;
  plans: typeof plans;
  profiles: typeof profiles;
  reports: typeof reports;
  seed: typeof seed;
  settings: typeof settings;
  subscriptions: typeof subscriptions;
  unlocks: typeof unlocks;
  users: typeof users;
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
