// Pure statistical trend/anomaly detection over daily counts. No Deno or network imports.

export type DailySeries = { label: string; days: number[] };   // oldest -> newest, one value per day
export type Anomaly = {
  label: string; direction: "up" | "down"; recent: number; baselineMean: number; baselineStd: number; zScore: number;
  severity: "low" | "medium" | "high"; summary: string;
};

export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
export function stddev(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
}

/**
 * Compares the mean of the last `recentDays` with the preceding baseline window using a z-score on daily values.
 * Requires at least 14 baseline days and a minimum absolute change so tiny counts do not raise alarms.
 */
export function detectAnomaly(s: DailySeries, recentDays = 7, minBaselineDays = 14, zThreshold = 2): Anomaly | null {
  if (s.days.length < recentDays + minBaselineDays) return null;
  const recent = s.days.slice(-recentDays);
  const baseline = s.days.slice(0, -recentDays);
  const bMean = mean(baseline);
  // floor std so a flat-zero baseline does not make every blip infinite
  const bStd = Math.max(stddev(baseline), 0.5);
  const rMean = mean(recent);
  const delta = rMean - bMean;
  const z = delta / (bStd / Math.sqrt(recentDays));
  if (Math.abs(z) < zThreshold || Math.abs(delta) < 0.5) return null;
  const direction = delta > 0 ? "up" : "down";
  const severity = Math.abs(z) >= 4 ? "high" : Math.abs(z) >= 3 ? "medium" : "low";
  const pct = bMean > 0 ? Math.round((delta / bMean) * 100) : null;
  return {
    label: s.label, direction, recent: round(rMean), baselineMean: round(bMean), baselineStd: round(bStd), zScore: round(z), severity,
    summary: `${s.label} averaged ${round(rMean)}/day over the last ${recentDays} days versus ${round(bMean)}/day before${pct !== null ? ` (${pct > 0 ? "+" : ""}${pct}%)` : ""}.`,
  };
}
const round = (n: number) => Math.round(n * 100) / 100;

/** Buckets ISO timestamps/dates into `days` daily counts ending today (UTC). */
export function bucketDaily(dates: string[], days: number, today = new Date()): number[] {
  const out = new Array<number>(days).fill(0);
  const end = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  for (const d of dates) {
    const t = Date.parse(d);
    if (Number.isNaN(t)) continue;
    const day = Date.UTC(new Date(t).getUTCFullYear(), new Date(t).getUTCMonth(), new Date(t).getUTCDate());
    const idx = days - 1 - Math.round((end - day) / 86400000);
    if (idx >= 0 && idx < days) out[idx]! += 1;
  }
  return out;
}
