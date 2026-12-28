/* eslint-disable */
  /**
   * Generated `api` utility.
   *
   * THIS CODE IS AUTOMATICALLY GENERATED.
   *
   * To regenerate, run `npx convex dev`.
   * @module
   */
  
  import type { ApiFromModules, FilterApi, FunctionReference } from "convex/server";
  import type * as admin from "../admin.js";
import type * as adminHome from "../adminHome.js";
import type * as adminProfiles from "../adminProfiles.js";
import type * as crons from "../crons.js";
import type * as discounts from "../discounts.js";
import type * as favorites from "../favorites.js";
import type * as http from "../http.js";
import type * as images from "../images.js";
import type * as imaging_engine from "../imaging/engine.js";
import type * as imaging_models_faceDetectorFull from "../imaging/models/faceDetectorFull.js";
import type * as imaging_models_movenetMultipose from "../imaging/models/movenetMultipose.js";
import type * as imaging_pipeline from "../imaging/pipeline.js";
import type * as inquiryAttachments from "../inquiryAttachments.js";
import type * as lib_access from "../lib/access.js";
import type * as lib_accounts from "../lib/accounts.js";
import type * as lib_audit from "../lib/audit.js";
import type * as lib_billing from "../lib/billing.js";
import type * as lib_botConfig from "../lib/botConfig.js";
import type * as lib_channel from "../lib/channel.js";
import type * as lib_dates from "../lib/dates.js";
import type * as lib_discounts from "../lib/discounts.js";
import type * as lib_discovery from "../lib/discovery.js";
import type * as lib_email from "../lib/email.js";
import type * as lib_homeProfiles from "../lib/homeProfiles.js";
import type * as lib_i18n_am from "../lib/i18n/am.js";
import type * as lib_i18n_en from "../lib/i18n/en.js";
import type * as lib_i18n_index from "../lib/i18n/index.js";
import type * as lib_imageTokens from "../lib/imageTokens.js";
import type * as lib_inquiries from "../lib/inquiries.js";
import type * as lib_meetings_access from "../lib/meetings/access.js";
import type * as lib_meetings_availability from "../lib/meetings/availability.js";
import type * as lib_meetings_booking from "../lib/meetings/booking.js";
import type * as lib_meetings_lifecycle from "../lib/meetings/lifecycle.js";
import type * as lib_meetings_limits from "../lib/meetings/limits.js";
import type * as lib_meetings_notify from "../lib/meetings/notify.js";
import type * as lib_meetings_status from "../lib/meetings/status.js";
import type * as lib_meetings_text from "../lib/meetings/text.js";
import type * as lib_meetings_time from "../lib/meetings/time.js";
import type * as lib_meetings_tokens from "../lib/meetings/tokens.js";
import type * as lib_permissions from "../lib/permissions.js";
import type * as lib_photos from "../lib/photos.js";
import type * as lib_planFeatures from "../lib/planFeatures.js";
import type * as lib_profiles from "../lib/profiles.js";
import type * as lib_push from "../lib/push.js";
import type * as lib_r2 from "../lib/r2.js";
import type * as lib_rateLimit from "../lib/rateLimit.js";
import type * as lib_reportReasons from "../lib/reportReasons.js";
import type * as lib_settings from "../lib/settings.js";
import type * as lib_siteTextPages from "../lib/siteTextPages.js";
import type * as lib_siteTexts from "../lib/siteTexts.js";
import type * as lib_social from "../lib/social.js";
import type * as lib_storage from "../lib/storage.js";
import type * as lib_subscriptions from "../lib/subscriptions.js";
import type * as lib_telegram_accounts from "../lib/telegram/accounts.js";
import type * as lib_telegram_api from "../lib/telegram/api.js";
import type * as lib_telegram_callbacks from "../lib/telegram/callbacks.js";
import type * as lib_telegram_initData from "../lib/telegram/initData.js";
import type * as lib_telegram_stats from "../lib/telegram/stats.js";
import type * as lib_telegram_types from "../lib/telegram/types.js";
import type * as lib_tiers from "../lib/tiers.js";
import type * as lib_unlock from "../lib/unlock.js";
import type * as lib_username from "../lib/username.js";
import type * as lib_validators from "../lib/validators.js";
import type * as lib_whatsapp from "../lib/whatsapp.js";
import type * as meetingAdmin from "../meetingAdmin.js";
import type * as meetingNotify from "../meetingNotify.js";
import type * as meetingOwner from "../meetingOwner.js";
import type * as meetings from "../meetings.js";
import type * as migrations from "../migrations.js";
import type * as passwordReset from "../passwordReset.js";
import type * as paymentAccounts from "../paymentAccounts.js";
import type * as payments from "../payments.js";
import type * as photos from "../photos.js";
import type * as plans from "../plans.js";
import type * as preferences from "../preferences.js";
import type * as profileInquiries from "../profileInquiries.js";
import type * as profiles from "../profiles.js";
import type * as push from "../push.js";
import type * as pushSend from "../pushSend.js";
import type * as reports from "../reports.js";
import type * as seed from "../seed.js";
import type * as settings from "../settings.js";
import type * as siteTexts from "../siteTexts.js";
import type * as subscriptions from "../subscriptions.js";
import type * as support from "../support.js";
import type * as telegram_admin from "../telegram/admin.js";
import type * as telegram_auth from "../telegram/auth.js";
import type * as telegram_bot from "../telegram/bot.js";
import type * as telegram_botData from "../telegram/botData.js";
import type * as telegram_linking from "../telegram/linking.js";
import type * as telegram_meetingOwners from "../telegram/meetingOwners.js";
import type * as telegram_notify from "../telegram/notify.js";
import type * as telegram_updates from "../telegram/updates.js";
import type * as telegram_views from "../telegram/views.js";
import type * as telegram_webhook from "../telegram/webhook.js";
import type * as telegramPayments from "../telegramPayments.js";
import type * as unlocks from "../unlocks.js";
import type * as users from "../users.js";
import type * as whatsapp_webhook from "../whatsapp/webhook.js";

  /**
   * A utility for referencing Convex functions in your app's API.
   *
   * Usage:
   * ```js
   * const myFunctionReference = api.myModule.myFunction;
   * ```
   */
  declare const fullApi: ApiFromModules<{
    "admin": typeof admin,
"adminHome": typeof adminHome,
"adminProfiles": typeof adminProfiles,
"crons": typeof crons,
"discounts": typeof discounts,
"favorites": typeof favorites,
"http": typeof http,
"images": typeof images,
"imaging/engine": typeof imaging_engine,
"imaging/models/faceDetectorFull": typeof imaging_models_faceDetectorFull,
"imaging/models/movenetMultipose": typeof imaging_models_movenetMultipose,
"imaging/pipeline": typeof imaging_pipeline,
"inquiryAttachments": typeof inquiryAttachments,
"lib/access": typeof lib_access,
"lib/accounts": typeof lib_accounts,
"lib/audit": typeof lib_audit,
"lib/billing": typeof lib_billing,
"lib/botConfig": typeof lib_botConfig,
"lib/channel": typeof lib_channel,
"lib/dates": typeof lib_dates,
"lib/discounts": typeof lib_discounts,
"lib/discovery": typeof lib_discovery,
"lib/email": typeof lib_email,
"lib/homeProfiles": typeof lib_homeProfiles,
"lib/i18n/am": typeof lib_i18n_am,
"lib/i18n/en": typeof lib_i18n_en,
"lib/i18n/index": typeof lib_i18n_index,
"lib/imageTokens": typeof lib_imageTokens,
"lib/inquiries": typeof lib_inquiries,
"lib/meetings/access": typeof lib_meetings_access,
"lib/meetings/availability": typeof lib_meetings_availability,
"lib/meetings/booking": typeof lib_meetings_booking,
"lib/meetings/lifecycle": typeof lib_meetings_lifecycle,
"lib/meetings/limits": typeof lib_meetings_limits,
"lib/meetings/notify": typeof lib_meetings_notify,
"lib/meetings/status": typeof lib_meetings_status,
"lib/meetings/text": typeof lib_meetings_text,
"lib/meetings/time": typeof lib_meetings_time,
"lib/meetings/tokens": typeof lib_meetings_tokens,
"lib/permissions": typeof lib_permissions,
"lib/photos": typeof lib_photos,
"lib/planFeatures": typeof lib_planFeatures,
"lib/profiles": typeof lib_profiles,
"lib/push": typeof lib_push,
"lib/r2": typeof lib_r2,
"lib/rateLimit": typeof lib_rateLimit,
"lib/reportReasons": typeof lib_reportReasons,
"lib/settings": typeof lib_settings,
"lib/siteTextPages": typeof lib_siteTextPages,
"lib/siteTexts": typeof lib_siteTexts,
"lib/social": typeof lib_social,
"lib/storage": typeof lib_storage,
"lib/subscriptions": typeof lib_subscriptions,
"lib/telegram/accounts": typeof lib_telegram_accounts,
"lib/telegram/api": typeof lib_telegram_api,
"lib/telegram/callbacks": typeof lib_telegram_callbacks,
"lib/telegram/initData": typeof lib_telegram_initData,
"lib/telegram/stats": typeof lib_telegram_stats,
"lib/telegram/types": typeof lib_telegram_types,
"lib/tiers": typeof lib_tiers,
"lib/unlock": typeof lib_unlock,
"lib/username": typeof lib_username,
"lib/validators": typeof lib_validators,
"lib/whatsapp": typeof lib_whatsapp,
"meetingAdmin": typeof meetingAdmin,
"meetingNotify": typeof meetingNotify,
"meetingOwner": typeof meetingOwner,
"meetings": typeof meetings,
"migrations": typeof migrations,
"passwordReset": typeof passwordReset,
"paymentAccounts": typeof paymentAccounts,
"payments": typeof payments,
"photos": typeof photos,
"plans": typeof plans,
"preferences": typeof preferences,
"profileInquiries": typeof profileInquiries,
"profiles": typeof profiles,
"push": typeof push,
"pushSend": typeof pushSend,
"reports": typeof reports,
"seed": typeof seed,
"settings": typeof settings,
"siteTexts": typeof siteTexts,
"subscriptions": typeof subscriptions,
"support": typeof support,
"telegram/admin": typeof telegram_admin,
"telegram/auth": typeof telegram_auth,
"telegram/bot": typeof telegram_bot,
"telegram/botData": typeof telegram_botData,
"telegram/linking": typeof telegram_linking,
"telegram/meetingOwners": typeof telegram_meetingOwners,
"telegram/notify": typeof telegram_notify,
"telegram/updates": typeof telegram_updates,
"telegram/views": typeof telegram_views,
"telegram/webhook": typeof telegram_webhook,
"telegramPayments": typeof telegramPayments,
"unlocks": typeof unlocks,
"users": typeof users,
"whatsapp/webhook": typeof whatsapp_webhook,
  }>;
  export declare const api: FilterApi<typeof fullApi, FunctionReference<any, "public">>;
  export declare const internal: FilterApi<typeof fullApi, FunctionReference<any, "internal">>;
  