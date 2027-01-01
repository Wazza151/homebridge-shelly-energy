// Solar (Settings → Features → Solar, off by default). Mixed into Engine.prototype by lib/engine.js.
// Export only: the main clamp reads below zero while power goes back to the grid. That's counted as export (credited at the
// buy-back rate) and as no use.
// With a second clamp on the inverter: what the house uses is grid + solar, and that's what everything else is given.
// With the switch off nothing here changes a reading.
import { GAP } from './engine-shared.js'
import { dayKey, daysBack } from './engine-util.js'
import { fixedPerDay, hasPlan, moneyOf, priceAt } from './tariff.js'

const IDLE_W = 15 // an inverter's own draw at night isn't generation
const MAX_STEP = 10e3
const LEARN_DAYS = 7
const SPARE_KWH = 0.3 // less than this in the best hour isn't enough to run anything on
const SPARE_ON_W = 500
const SPARE_ON_MS = 2 * 60e3
const SPARE_OFF_W = 200
const SPARE_OFF_MS = 5 * 60e3
const SPARE_STALE = 2 * 60e3

// the hours around the biggest one that have at least half as much: { from, to, kwh } | null
function bestHours(spare) {
  const top = Math.max(...spare)
  if (!(top >= SPARE_KWH)) {
    return null
  }
  let from = spare.indexOf(top)
  let to = from + 1
  while (from > 0 && spare[from - 1] >= top / 2) from--
  while (to < 24 && spare[to] >= top / 2) to++
  return {
    from,
    to,
    kwh: spare.slice(from, to).reduce((a, b) => a + b, 0),
  }
}

export function cleanSolar(o) {
  const rate = +o?.rate
  return {
    rate: rate > 0 && rate <= 100
      ? rate
      : 0,
    gen: /^(?:em1|emeter):\d$/.test(o?.gen)
      ? o.gen
      : '',
    flip: o?.flip === true,
  }
}

const hours = () => Array.from({ length: 24 }).fill(0)

export const solarMethods = {
  // the settings that count: null while the switch is off
  solarOn() {
    return this.settings.features?.solar
      ? this.settings.solar
      : null
  },

  /**
   * One reading: `grid` watts at the main clamp (below zero = going out), its counts in and out (Wh), and the solar clamp's
   * { p, wh } when there is one. Returns { p, wh }: what the house is using, and a count of it.
   */
  solarSample(t, { grid, whIn = null, whOut = null, sun = null }) {
    const S = this.solarOn()
    if (!S || !Number.isFinite(grid)) {
      this.sunNow = null
      return { p: grid, wh: whIn }
    }
    if (S.flip) {
      grid = -grid
      ;[whIn, whOut] = [whOut, whIn]
    }
    const gen = S.gen && sun && Math.abs(sun.p) >= IDLE_W
      ? Math.abs(sun.p)
      : 0
    const whGen = S.gen
      ? sun?.wh ?? null
      : 0
    const last = this.solarLast
    const d = this.dayRec(t)
    if (d.imp == null) { // the day the switch was turned on: what's recorded so far all came from the grid
      d.imp = d.total
      d.impH = d.h
        ? [...d.h]
        : hours()
      d.exp = 0
      d.expH = hours()
      d.gen = 0
      d.genH = hours()
      d.sunPart = true // the clamp may have seen only part of this day
    }
    this.gapSolar = null
    if (last && t > last.t) {
      const gap = t - last.t
      const k = Math.min(gap, MAX_STEP) / 3.6e9 // W x ms -> kWh
      const h = new Date(t).getHours()
      for (const [name, w] of [
        [
          'imp',
          Math.max(grid, 0),
        ],
        [
          'exp',
          Math.max(-grid, 0),
        ],
        ['gen', gen],
      ]) {
        d[name] += w * k
        d[`${name}H`][h] += w * k
      }
      // after a gap, the rest from the meter's counts; fillGap() spreads it with the use
      if (gap > GAP) {
        const rose = (a, b) => (a != null && b != null && a >= b
          ? Math.max(0, (a - b) / 1000)
          : 0)
        this.gapSolar = {
          imp: rose(whIn, last.whIn),
          exp: rose(whOut, last.whOut),
          gen: S.gen
            ? rose(whGen, last.whGen)
            : 0,
        }
      }
    }
    this.solarLast = { t, whIn, whOut, whGen }
    this.trackSpare(t, grid)
    this.sunNow = S.gen ? gen : null // for the house picture on Today
    this.gridNow = grid
    const p = Math.max(0, grid + gen)
    let wh = whIn
    if (S.gen) {
      // use = in + made - out. The counts move at different moments, so it is never let slip back a little.
      wh = whIn != null && whOut != null && whGen != null
        ? whIn + whGen - whOut
        : null
      if (wh != null && this.lastWh != null && wh < this.lastWh && this.lastWh - wh < 1000) {
        wh = this.lastWh
      }
    }
    return { p, wh }
  },

  // the average export in each hour over the last 14 days that have it: the best stretch, { from, to, kwh, days } | null
  spareHours(now = Date.now()) {
    const sums = hours()
    let days = 0
    for (let i = 1; i <= 14; i++) {
      const d = this.energy[daysBack(now, i)]
      if (!d?.expH) {
        continue
      }
      days++
      d.expH.forEach((v, h) => (sums[h] += v))
    }
    const best = days >= 3
      ? bestHours(sums.map(v => v / days))
      : null
    return best
      ? { ...best, days }
      : null
  },

  /**
   * Spare solar right now, for the Cheap Power Now tile: on once power has gone back for a couple of minutes, off only after
   * some minutes of buying. An appliance started on the spare power doesn't turn it off while the panels still cover it.
   */
  spareNow(now = Date.now()) {
    return !!this.solarOn() && !!this.spare?.on && now - this.spare.t < SPARE_STALE
  },

  trackSpare(t, grid) {
    const x = this.spare && t - this.spare.t < SPARE_STALE
      ? this.spare
      : { on: false, since: null }
    const turning = x.on
      ? grid > SPARE_OFF_W
      : grid <= -SPARE_ON_W
    x.since = turning
      ? x.since ?? t
      : null
    if (turning && t - x.since >= (x.on ? SPARE_OFF_MS : SPARE_ON_MS)) {
      x.on = !x.on
      x.since = null
    }
    x.t = t
    this.spare = x
  },

  /** For Today and the Energy card: today, this bill so far, and the hours that usually have power to spare. */
  solarSummary(now = Date.now()) {
    const S = this.solarOn()
    if (!S) {
      return null
    }
    const T = this.settings.tariff
    const day = (key) => {
      const d = this.energy[key]
      if (!d) {
        return null
      }
      const m = moneyOf(T, key, d, S)
      const gen = d.gen || 0
      const exp = d.exp || 0
      return {
        imp: d.imp ?? d.total,
        exp,
        gen,
        self: Math.max(0, gen - exp),
        credit: m.credit,
        net: m.cost + fixedPerDay(T),
      }
    }
    const today = day(dayKey(now)) ?? {
      imp: 0,
      exp: 0,
      gen: 0,
      self: 0,
      credit: 0,
      net: 0,
    }
    const spare = this.spareHours(now)
    const month = this.monthStatus(now)
    return {
      clamp: !!S.gen,
      rate: S.rate,
      today,
      month: { net: month.cost, credit: month.credit ?? 0 },
      spare,
      forecast: this.solarForecast(now),
    }
  },

  // what the panels make per unit of sunshine, and what the house usually uses in each hour
  solarModel(now = Date.now()) {
    const sky = this.sky
    if (!sky) {
      return { weather: false }
    }
    const ratios = []
    const suns = []
    const use = hours()
    let useDays = 0
    for (let i = 1; i <= 49; i++) {
      const key = daysBack(now, i)
      const d = this.energy[key]
      // a day with the clamp only part of it, or a long gap, would make the panels look weak
      if (d?.gen > 0.2 && sky.day[key] > 1 && !d.sunPart && !(d.miss > 3 * 3600)) {
        ratios.push(d.gen / sky.day[key])
        suns.push(sky.day[key])
      }
      if (i <= 14 && d?.h) {
        useDays++
        d.h.forEach((v, h) => (use[h] += v))
      }
    }
    if (ratios.length < LEARN_DAYS) {
      return { weather: true, have: ratios.length, need: LEARN_DAYS }
    }
    // the middle one: a shaded or odd day doesn't move it
    const perMj = ratios.sort((a, b) => a - b)[Math.floor(ratios.length / 2)]
    return {
      weather: true,
      have: ratios.length,
      perMj,
      suns,
      use: use.map(v => (useDays
        ? v / useDays
        : 0)),
    }
  },

  /**
   * The week ahead: what the panels look like saving each day — what they make and you use (not bought at that hour's price)
   * plus what goes back (at the buy-back rate). null without a solar clamp.
   */
  solarWeek(now = Date.now()) {
    if (!this.solarOn()?.gen) {
      return null
    }
    const M = this.solarModel(now)
    if (M.perMj == null) {
      return M
    }
    const T = this.settings.tariff
    const { rate } = this.solarOn()
    const plan = hasPlan(T)
    const days = []
    for (let i = 0; i < 7; i++) {
      const d = new Date(now)
      d.setHours(12, 0, 0, 0)
      d.setDate(d.getDate() + i)
      const key = dayKey(d.getTime())
      const sun = this.sky.hour[key]
      if (!sun) {
        break
      }
      const day = {
        key,
        kwh: 0,
        saved: plan ? 0 : null,
      }
      sun.forEach((w, h) => {
        const made = w * 0.0036 * M.perMj
        const self = Math.min(made, M.use[h])
        day.kwh += made
        if (plan) {
          const at = new Date(d)
          at.setHours(h, 30, 0, 0)
          day.saved += self * priceAt(T, at) + (made - self) * rate
        }
      })
      days.push(day)
    }
    return { weather: true, days }
  },

  /**
   * Tomorrow's solar, from the sunshine forecast (this.sky, set by the platform when the weather is on) and what the panels
   * made per unit of sunshine on past days. null without a solar clamp.
   */
  solarForecast(now = Date.now()) {
    if (!this.solarOn()?.gen) {
      return null
    }
    const M = this.solarModel(now)
    if (M.perMj == null) {
      return M
    }
    const { perMj, use, suns } = M
    const sky = this.sky
    const next = new Date(now)
    next.setHours(12, 0, 0, 0)
    next.setDate(next.getDate() + 1)
    const key = dayKey(next.getTime())
    if (!(sky.day[key] >= 0) || !sky.hour[key]) {
      return { weather: true, have: M.have, need: LEARN_DAYS }
    }
    const usual = suns.reduce((a, b) => a + b, 0) / suns.length
    const spare = sky.hour[key].map((w, h) => Math.max(0, w * 0.0036 * perMj - use[h]))
    return {
      weather: true,
      kwh: perMj * sky.day[key],
      sky: sky.day[key] >= usual * 1.15
        ? 'sunnier than usual'
        : sky.day[key] <= usual * 0.85
          ? 'duller than usual'
          : 'about as sunny as usual',
      best: bestHours(spare),
    }
  },
}
