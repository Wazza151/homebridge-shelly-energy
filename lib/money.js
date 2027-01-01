// Sums about money for the page: what a period cost against the one before it, what another company's plan would have cost, and
// the month in short. Pure functions.
import { fixedPerDay, hasPlan, moneyOf } from './tariff.js'

const ALIKE = 3 // months aren't all as long as each other: 6 or 12 of them may differ by this many days
const USED = 0.05 // kWh: less than this in a day means the meter wasn't being read

/**
 * What a period cost more (or, below 0, less) than the one before it, both at the same prices: { cost, pct }. cur and prev:
 * { cost, fixed, days }. null when they can't be set side by side: a different number of days, or nothing before.
 */
export function costChange(cur, prev, months = false) {
  if (!cur || !prev || !(prev.cost + prev.fixed > 0) || !(cur.days > 0)) {
    return null
  }
  if (Math.abs(cur.days - prev.days) > (months
    ? ALIKE
    : 0)) {
    return null
  }
  const was = prev.cost + prev.fixed
  const cost = cur.cost + cur.fixed - was
  return { cost, pct: (cost / was) * 100 }
}

/**
 * The same days priced on two plans: { days, of, kwh, mine, other }. Each plan is { tariff, solar } (solar: null, or
 * { rate } for power sent back). Days without readings are left out of both.
 */
export function planCosts(energy, keys, mine, other) {
  const out = {
    days: 0,
    of: keys.length,
    kwh: 0,
    mine: 0,
    other: 0,
  }
  for (const key of keys) {
    const d = energy[key]
    if (!d || !(d.total > USED)) {
      continue
    }
    out.days++
    out.kwh += mine.solar
      ? d.imp ?? d.total
      : d.total
    out.mine += moneyOf(mine.tariff, key, d, mine.solar).cost + fixedPerDay(mine.tariff)
    out.other += moneyOf(other.tariff, key, d, other.solar).cost + fixedPerDay(other.tariff)
  }
  return out
}

/** The biggest changes between two lists of { id, kwh, cost, … }: the ones that moved by at least half a kWh, largest first. */
export function biggestChanges(rows, before, most = 3) {
  const was = new Map(before.map(r => [r.id, r]))
  const now = new Map(rows.map(r => [r.id, r]))
  return [
    ...new Set([
      ...now.keys(),
      ...was.keys(),
    ]),
  ]
    .map((id) => {
      const a = now.get(id)
      const b = was.get(id)
      return {
        ...(a || b),
        kwh: (a?.kwh || 0) - (b?.kwh || 0),
        cost: (a?.cost || 0) - (b?.cost || 0),
      }
    })
    .filter(x => Math.abs(x.kwh) >= 0.5)
    .sort((a, b) => Math.abs(b.kwh) - Math.abs(a.kwh))
    .slice(0, most)
}

/** Another company's plan to try, as saved: its tariff, what it pays for power sent back, and a name. null when there's none. */
export function cleanTrial(t, cleanTariff) {
  if (!t || typeof t !== 'object') {
    return null
  }
  const tariff = cleanTariff(t.tariff)
  return hasPlan(tariff)
    ? {
        name: String(t.name || '').replace(/\s+/g, ' ').trim().slice(0, 40),
        tariff,
        sell: Math.min(1000, Math.max(0, +t.sell || 0)),
      }
    : null
}
