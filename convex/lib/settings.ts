import type { QueryCtx } from "../_generated/server";

/** Platform settings with defaults. Values are stored in the `settings` table. */
export const SETTINGS_DEFAULTS = {
  /** When true, unused credits from the previous period carry over on renewal/plan change. */
  creditsRollover: false,
  /** Support contact shown to customers. */
  supportEmail: "",
  /** Hours before a pending checkout is considered abandoned. */
  pendingPaymentTtlHours: 24,
  /** Hours a profile owner has to answer a meeting request (and how long each response link works). */
  meetingResponseTtlHours: 72,
};
export type Settings = typeof SETTINGS_DEFAULTS;
export type SettingKey = keyof Settings;

export async function getSettings(ctx: QueryCtx): Promise<Settings> {
  const rows = await ctx.db.query("settings").collect();
  const result: Record<string, unknown> = { ...SETTINGS_DEFAULTS };
  for (const row of rows) {
    if (row.key in SETTINGS_DEFAULTS) result[row.key] = row.value;
  }
  return result as Settings;
}
