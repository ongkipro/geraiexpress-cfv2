/** Change against the previous period in whole percent; null when that value is 0 or below, where a percentage misleads. */
export const pct = (now: number, before: number): number | null => (before <= 0 ? null : Math.round(((now - before) / before) * 100))
