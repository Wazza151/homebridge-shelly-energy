// "Did it work?": what changed after acting on a tip. The days after it are set against the days before, in whole weeks (so each
// weekday counts alike), allowing for warmer or colder weather when that's known. Pure functions.

const WEEK = 7
const NEED = 14 // days of readings on each side before anything is said
const MOST = 28 // and the most that are used
const HEAT_BELOW = 15.5 // °C daily mean, as in lib/forecast.js
const COOL_ABOVE = 21
const DEGREES = [
  t => Math.max(0, HEAT_BELOW - t),
  t => Math.max(0, t - COOL_ABOVE),
]

const mean = a => a.reduce((s, x) => s + x, 0) / a.length
function spread2(a) {
  const m = mean(a)
  return a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)
}

/** The tips acted on, as saved: what each was and when. The newest 20. */
export function cleanDone(list) {
  return (Array.isArray(list)
    ? list
    : [])
    .filter(d => d && typeof d.key === 'string' && d.key.length <= 80 && /^\d{4}-\d\d-\d\d$/.test(d.at))
    .slice(-20)
    .map(d => ({
      key: d.key,
      at: d.at,
      title: String(d.title || '').slice(0, 120),
      sig: d.sig
        ? String(d.sig).slice(0, 40)
        : null,
      result: d.result && Number.isFinite(d.result.change)
        ? d.result
        : null,
    }))
}

// how much more a day used for each degree colder (or warmer), from how days on the same side of the change differ
function perDegree(before, after, degrees) {
  let xx = 0
  let xy = 0
  let n = 0
  for (const side of [before, after]) {
    const mx = mean(side.map(d => degrees(d.temp)))
    const my = mean(side.map(d => d.v))
    for (const d of side) {
      const x = degrees(d.temp) - mx
      xx += x * x
      xy += x * (d.v - my)
      n++
    }
  }
  return xx / n < 0.5
    ? 0 // the weather hardly changed: nothing to learn from
    : Math.max(0, xy / xx)
}

/**
 * before, after: days in order, each { v, temp } (v: what's counted that day, in money or kWh; temp: °C or null). Returns
 * { state: 'wait', days, need } until there's enough, or { state: 'no-before' } when there wasn't enough to start from, then
 * { state: 'less' | 'more' | 'unclear', change, weather, days, whole }: change is per day (below 0 is a saving), weather whether the
 * weather was allowed for, whole whether it has all the days it will use.
 */
export function outcome(before, after) {
  const b = before.slice(-MOST)
  if (b.length < NEED) {
    return { state: 'no-before' }
  }
  if (after.length < NEED) {
    return { state: 'wait', days: after.length, need: NEED }
  }
  const weeks = n => Math.floor(Math.min(MOST, n) / WEEK) * WEEK
  const was = b.slice(-weeks(b.length))
  const now = after.slice(0, weeks(after.length))
  const weather = [
    ...was,
    ...now,
  ].every(d => Number.isFinite(d.temp))
  let adjust = 0
  if (weather) {
    for (const degrees of DEGREES) {
      adjust += perDegree(was, now, degrees) * (mean(was.map(d => degrees(d.temp))) - mean(now.map(d => degrees(d.temp))))
    }
  }
  const change = mean(now.map(d => d.v)) + adjust - mean(was.map(d => d.v))
  // within what these days go up and down by anyway: nothing can be said
  const sure = 2 * Math.sqrt(spread2(was.map(d => d.v)) / was.length + spread2(now.map(d => d.v)) / now.length)
  const clear = Math.abs(change) > Math.max(sure, 0.05 * mean(was.map(d => d.v)))
  return {
    state: clear
      ? change < 0
        ? 'less'
        : 'more'
      : 'unclear',
    change,
    weather,
    days: now.length,
    whole: now.length >= MOST,
  }
}
