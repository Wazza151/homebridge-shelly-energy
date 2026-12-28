// The week ahead: each day is the middle value (median) of the same weekday over the last six weeks, so one unusual day doesn't
// move it. With the weather on, it's nudged by how this home's use has followed cold and warm days. Pure functions.
import { dayKey } from './engine-util.js'
import { costOf, fixedPerDay, hasPlan } from './tariff.js'

const MIN_DAYS = 14 // readings needed before there's a forecast
const LOOK_BACK = 42 // days
const HEAT_BELOW = 15.5 // °C daily mean: colder than this and heating is likely
const COOL_ABOVE = 21
const USED = 0.05 // kWh: less than this in a day means the meter wasn't being read

export function shiftKey(key, n) {
  const [y, m, d] = key.split('-').map(Number)
  return dayKey(new Date(y, m - 1, d + n, 12).getTime())
}
function weekday(key) {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d, 12).getDay()
}
const mean = a => a.reduce((s, x) => s + x, 0) / a.length
export function median(a) {
  const v = [...a].sort((p, q) => p - q)
  const i = v.length >> 1
  return v.length % 2
    ? v[i]
    : (v[i - 1] + v[i]) / 2
}
const heating = t => Math.max(0, HEAT_BELOW - t)
const cooling = t => Math.max(0, t - COOL_ABOVE)

/** The days a forecast made at the start of `asOf` can learn from. */
function history(energy, asOf) {
  const out = []
  for (let i = 1; i <= LOOK_BACK; i++) {
    const key = shiftKey(asOf, -i)
    const d = energy[key]
    if (d && d.total > USED) {
      out.push({ key, ...d })
    }
  }
  return out
}

function sameDay(days, key) {
  const same = days.filter(d => weekday(d.key) === weekday(key))
  return same.length >= 2
    ? same
    : days
}

// kWh per degree colder (or warmer), from how far each day was from its weekday's usual. Never negative, and very unusual days
// (a big EV charge) are left out.
function slope(days, temps, degrees) {
  const pts = days
    .filter(d => temps[d.key] != null)
    .map(d => ({
      x: degrees(temps[d.key]),
      r: d.total - median(sameDay(days, d.key).map(s => s.total)),
    }))
  if (pts.length < MIN_DAYS) {
    return 0
  }
  const mid = median(pts.map(p => p.r))
  const spread = median(pts.map(p => Math.abs(p.r - mid)))
  const fair = pts.filter(p => Math.abs(p.r - mid) <= 4 * spread + 0.5)
  const mx = mean(fair.map(p => p.x))
  const mr = mean(fair.map(p => p.r))
  const xx = fair.reduce((s, p) => s + (p.x - mx) ** 2, 0)
  if (xx / fair.length < 0.5) {
    return 0 // the weather hardly changed: nothing to learn from
  }
  return Math.max(0, fair.reduce((s, p) => s + (p.x - mx) * (p.r - mr), 0) / xx)
}

/** One day's forecast, made with what was known at the start of `asOf`. null until there are two weeks of readings. */
export function forecastDay(energy, tariff, key, asOf, temps = {}) {
  const days = history(energy, asOf)
  if (days.length < MIN_DAYS) {
    return null
  }
  const pool = sameDay(days, key)
  const base = median(pool.map(d => d.total))
  let adjust = 0
  const temp = temps[key] ?? null
  if (temp != null) {
    for (const degrees of [heating, cooling]) {
      const usual = pool.filter(d => temps[d.key] != null).map(d => degrees(temps[d.key]))
      if (usual.length) {
        adjust += slope(days, temps, degrees) * (degrees(temp) - mean(usual))
      }
    }
  }
  adjust = Math.max(-base / 2, Math.min(base / 2, adjust))
  const kwh = base + adjust
  let cost = null
  if (hasPlan(tariff)) {
    // the usual shape of such a day, so time-of-use rates apply to the right hours
    const hours = Array.from({ length: 24 }, (_, h) => pool.reduce((s, d) => s + (d.h?.[h] || 0), 0))
    const sum = hours.reduce((s, x) => s + x, 0)
    cost = costOf(tariff, key, kwh, sum > 0
      ? hours.map(x => (x * kwh) / sum)
      : null) + fixedPerDay(tariff)
  }
  return { key, kwh, cost, temp, adjust }
}

/** The next seven days from `today`, and the last seven: what was forecast for each beside what was used. */
export function weekAhead({ energy, tariff, saved = {}, today, temps = {} }) {
  const have = history(energy, today).length
  const days = have < MIN_DAYS
    ? []
    : Array.from({ length: 7 }, (_, i) => forecastDay(energy, tariff, shiftKey(today, i), today, temps))
  const last = []
  for (let i = 7; i >= 1; i--) {
    const key = shiftKey(today, -i)
    const d = energy[key]
    if (!d || !(d.total > USED)) {
      continue
    }
    // what was said at the time, or else worked out now from only the days before that week
    const said = saved[key]
    const f = said || forecastDay(energy, tariff, key, shiftKey(today, -7), temps)
    if (!f) {
      continue
    }
    last.push({
      key,
      forecast: f.kwh,
      forecastCost: f.cost,
      used: d.total,
      usedCost: hasPlan(tariff)
        ? costOf(tariff, key, d.total, d.h) + fixedPerDay(tariff)
        : null,
      after: !said,
    })
  }
  return {
    days,
    last,
    have,
    need: MIN_DAYS,
    plan: hasPlan(tariff),
  }
}
