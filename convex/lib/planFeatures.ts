/**
 * A plan's number of contact unlocks is set by the admin (Contact allowance)
 * and shown on its own. Benefit lines that repeat a count ("3 unique contact
 * unlocks", "2 super vvip girls unlock") are dropped so they can never contradict it.
 */
// Any number followed later on the same line by "unlock".
const UNLOCK_COUNT = /\b\d+\b.*\bunlock/i;

export function stripUnlockCounts(features: string[]): string[] {
  return features.filter((f) => !UNLOCK_COUNT.test(f));
}
