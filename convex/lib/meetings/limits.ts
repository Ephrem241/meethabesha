/** Free-text limits for meeting requests. Pure; shared with the UI. */
export const TEXT_LIMITS = { message: 500, venue: 120, ownerNote: 300, reason: 300 } as const;
export type TextField = keyof typeof TEXT_LIMITS;
