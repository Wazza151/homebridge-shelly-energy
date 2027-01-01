// Gaps in the readings. fillGap() (lib/engine.js) spreads what the meter counted evenly over a gap; when the meter keeps
// minute records, reshapeGap() moves that same energy into the hours it was really used. Totals never change, so a wrong or
// missing answer can't add or lose energy.
import { dayKey } from './engine-util.js'

const COVER = 0.8 // the records must reach this much of the gap, or it stays as it was

/**
 * gap: { from, to, parts: [{ key, hour, total, imp, exp, gen }] } (kWh as spread), rows: [{ t, use, imp, exp, gen }] (Wh).
 * Returns true when something was moved.
 */
export function reshapeGap(engine, gap, rows) {
  const inside = rows.filter(r => r.t >= gap.from - 30e3 && r.t < gap.to)
  if (inside.length < ((gap.to - gap.from) / 60e3) * COVER) {
    return false
  }
  const at = new Map(gap.parts.map(p => [`${p.key}|${p.hour}`, p]))
  let moved = false
  // [what was spread, the record's figure, the day's total field, its hours field]
  for (const [name, from, sum, split] of [
    ['total', 'use', 'total', 'h'],
    ['total', 'use', 'other', 'oh'],
    ['imp', 'imp', 'imp', 'impH'],
    ['exp', 'exp', 'exp', 'expH'],
    ['gen', 'gen', 'gen', 'genH'],
  ]) {
    const amount = gap.parts.reduce((s, p) => s + (p[name] || 0), 0)
    if (!(amount > 0)) {
      continue
    }
    const weight = new Map()
    for (const r of inside) {
      const t = Math.max(r.t, gap.from)
      const k = `${dayKey(t)}|${new Date(t).getHours()}`
      if (at.has(k)) {
        weight.set(k, (weight.get(k) || 0) + Math.max(0, r[from] || 0))
      }
    }
    const all = [
      ...weight.values(),
    ].reduce((a, b) => a + b, 0)
    if (!(all > 0)) {
      continue
    }
    for (const [k, p] of at) {
      const d = engine.energy[p.key]
      if (!d?.[split]) {
        continue
      }
      const change = (amount * (weight.get(k) || 0)) / all - (p[name] || 0)
      d[split][p.hour] = Math.max(0, d[split][p.hour] + change)
      d[sum] = Math.max(0, (d[sum] || 0) + change)
      if (sum === 'total') {
        d.fill = Math.max(0, (d.fill || 0) + change)
      }
      moved ||= Math.abs(change) > 1e-6
    }
  }
  if (moved) {
    engine.histDue = true // it may be a day that's over (Engine.save)
    engine.dataChanged()
  }
  return moved
}

// ---------- past days on a new install ----------
const HISTORY_DAYS = 60 // the most a meter keeps (Pro 3EM)

// only while the plugin has recorded no day of its own before today
export function wantsHistory(engine, source, now = Date.now()) {
  const today = dayKey(now)
  const own = Object.keys(engine.energy).some(k => k < today && !engine.energy[k].hist)
  return !own && engine.history?.source !== source
}

// one past day from the meter's records; all of it is Other, as nothing says which appliance ran
function addDay(engine, key, rows, solar) {
  const hz = () => Array.from({ length: 24 }).fill(0)
  const d = {
    total: 0,
    apps: {},
    other: 0,
    peak: 0,
    peakT: 0,
    h: hz(),
    oh: hz(),
    hist: true,
  }
  if (solar) {
    Object.assign(d, {
      imp: 0,
      exp: 0,
      gen: 0,
      impH: hz(),
      expH: hz(),
      genH: hz(),
    })
  }
  for (const r of rows) {
    const hr = new Date(r.t).getHours()
    const use = r.use / 1000
    d.total += use
    d.other += use
    d.h[hr] += use
    d.oh[hr] += use
    for (const name of solar
      ? ['imp', 'exp', 'gen']
      : []) {
      d[name] += r[name] / 1000
      d[`${name}H`][hr] += r[name] / 1000
    }
  }
  engine.energy[key] = d
}

/**
 * Days before today, newest first, until the meter has no more. `read(from, to)` gives a day's rows (as reshapeGap takes
 * them) or null. `source` names the clamps read: another choice of clamp replaces what the last one gave.
 */
export async function loadHistory(engine, source, read, { now = Date.now(), stopped = () => false } = {}) {
  for (const k of Object.keys(engine.energy)) {
    if (engine.energy[k].hist) {
      delete engine.energy[k]
    }
  }
  let days = 0
  for (let i = 1; i <= HISTORY_DAYS; i++) {
    const from = new Date(now)
    from.setHours(0, 0, 0, 0)
    from.setDate(from.getDate() - i)
    const to = new Date(from)
    to.setDate(to.getDate() + 1)
    const rows = (await read(from.getTime(), to.getTime()))?.filter(r => r.t >= from && r.t < to)
    if (stopped()) {
      return days
    }
    if (!rows?.length) {
      break
    }
    const key = dayKey(from.getTime())
    // a day with much of it missing would read as a quiet day
    if (rows.length >= ((to - from) / 60e3) * COVER && !engine.energy[key]) {
      addDay(engine, key, rows, engine.solarOn())
      days++
    }
  }
  engine.history = { source, days }
  engine.histDue = true
  engine.dataChanged()
  return days
}
