/**
 * Christmas season: 1 December to 7 January (Genna, Ethiopian Christmas),
 * both days included, in Ethiopian time (UTC+3, no daylight saving).
 */
export function isChristmasSeason(now: number = Date.now()): boolean {
  const addis = new Date(now + 3 * 60 * 60 * 1000);
  const month = addis.getUTCMonth();
  return month === 11 || (month === 0 && addis.getUTCDate() <= 7);
}
