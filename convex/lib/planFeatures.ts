/**
 * A plan's number of contact unlocks is set by the admin (Contact allowance)
 * and shown on its own. Benefit lines that repeat a count ("3 unique contact
 * unlocks") are dropped so they can never contradict it.
 */
const UNLOCK_COUNT = /\b\d+\s+(unique\s+)?contacts?\s+unlocks?\b/i;

export function stripUnlockCounts(features: string[]): string[] {
  return features.filter((f) => !UNLOCK_COUNT.test(f));
}
