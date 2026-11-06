/** Report reasons in a fixed order (mirrors `reportReason` in validators.ts). Pure, shared with the frontend. */
export const REPORT_REASONS = [
  "fake_profile",
  "wrong_information",
  "inappropriate_content",
  "contact_not_working",
  "underage_concern",
  "no_consent",
  "scam",
  "other",
] as const;
export type ReportReasonCode = (typeof REPORT_REASONS)[number];
