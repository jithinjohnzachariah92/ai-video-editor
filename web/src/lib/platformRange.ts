/** The dashboard's period from its URL (?from&to, ?days or ?all=1), shared by the Platform pages. */
import type { Range } from "@/lib/platformMetrics";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

export type Params = Record<string, string | string[] | undefined>;
export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** The period asked for, else the last `fallbackDays` days ending today. ?all=1 starts at `firstDay`. */
export const rangeFrom = (q: Params, firstDay: string | null, now = Date.now(), fallbackDays = 28): Range => {
  const today = iso(now);
  const from = one(q.from), to = one(q.to), days = Number(one(q.days));
  if (one(q.all) === "1" && firstDay) return { from: firstDay, to: today };
  if (from && to && DATE.test(from) && DATE.test(to) && from <= to) return { from, to };
  const n = Number.isFinite(days) && days >= 1 && days <= 3650 ? Math.round(days) : fallbackDays;
  return { from: iso(now - (n - 1) * 864e5), to: today };
};
