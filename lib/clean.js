// Clean power (Settings → Features → Clean power, off by default). Mixed into Engine.prototype by lib/engine.js.
// Electricity Maps gives how much CO2 a kWh from the grid makes in the hour we're in (lib/grid-carbon.js). Each hour's figure is kept, and
// from those come the cleaner hours of the day, the CO2 this home's power made, and the Clean Power Now tile. The hours still to
// come are this plugin's own estimate: what those hours usually are here, moved up or down by how today compares so far.
import { dayKey, daysBack } from './engine-util.js'
import { shiftKey } from './forecast.js'

const LOOK_BACK = 14 // days the usual hours come from
const MIN_DAYS = 3
const KEEP_DAYS = 400
const STALE = 2 * 3600e3 // an answer older than this says nothing about now
const SPREAD = 0.1 // the day's dirtiest hour must be at least this much above its cleanest, or no hour is worth waiting for
const CLEANER = 1 / 3 // the cleaner hours: in the lowest third between the day's cleanest and its dirtiest
const STAY = 0.05 // once on, the tile stays on until this much above that, so a small move doesn't flick it

const mean = a => a.reduce((s, x) => s + x, 0) / a.length
const isDay = k => /^\d{4}-\d\d-\d\d$/.test(k)
function weekend(key) {
  const [y, m, d] = key.split('-').map(Number)
  return [0, 6].includes(new Date(y, m - 1, d, 12).getDay())
}

function text(re, v) {
  return typeof v === 'string' && re.test(v)
    ? v
    : ''
}

export function cleanClean(o) {
  const zone = text(/^[A-Z][\w-]{1,30}$/i, o?.zone)
  const key = text(/^[\w.~+/=-]{8,200}$/, o?.key)
  return {
    zone,
    name: zone
      ? String(o?.name ?? '').replace(/[\p{Cc}<>]/gu, '').trim().slice(0, 80)
      : '',
    key,
    tile: o?.tile === true,
  }
}
/** For the settings page: whether there's a key, never the key itself. */
export const cleanPublic = ({ key, ...c }) => ({ ...c, hasKey: !!key })

export function cleanCarbon(o) {
  return Object.fromEntries(Object.entries(o && typeof o === 'object'
    ? o
    : {})
    .filter(([k, v]) => isDay(k) && Array.isArray(v) && v.length === 24)
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-KEEP_DAYS)
    .map(([k, v]) => [
      k,
      v.map(x => (Number.isFinite(x) && x >= 0
        ? x
        : null)),
    ]))
}

/** The hours of a day in its lowest third: { cut, hours: [true…] } | null when the day hardly changes. */
function cleaner(g) {
  const lo = Math.min(...g)
  const hi = Math.max(...g)
  if (!(hi > 0) || hi - lo < Math.max(5, lo * SPREAD)) {
    return null
  }
  const cut = lo + (hi - lo) * CLEANER
  return {
    cut,
    hours: g.map(x => x <= cut),
  }
}
/** The longest stretch of them: { from, to }. */
function stretch(hours) {
  let best = null
  for (let h = 0; h < 24; h++) {
    if (!hours[h] || hours[h - 1]) {
      continue
    }
    let to = h
    while (to < 24 && hours[to]) to++
    if (!best || to - h > best.to - best.from) {
      best = { from: h, to }
    }
  }
  return best
}

export const cleanMethods = {
  // the settings that count: null while the switch is off, or until it has a region and a key
  cleanOn() {
    const c = this.settings.clean
    return this.settings.features?.clean && c?.zone && c.key
      ? c
      : null
  },

  /** One answer: grams of CO2 per kWh, and the share made from fossil fuel. */
  noteCarbon({ g, fossil = null }, now = Date.now()) {
    const day = (this.carbon[dayKey(now)] ??= Array.from({ length: 24 }).fill(null))
    day[new Date(now).getHours()] = g
    this.carbonLast = { t: now, g, fossil }
    const keys = Object.keys(this.carbon).sort()
    for (const k of keys.slice(0, Math.max(0, keys.length - KEEP_DAYS))) {
      delete this.carbon[k]
    }
    this.trackClean(now)
    this.dataChanged()
  },

  forgetCarbon() {
    this.carbon = {}
    this.carbonLast = null
    this.cleanIs = false
  },

  carbonNow(now = Date.now()) {
    const c = this.cleanOn() && this.carbonLast
    return c && now - c.t < STALE && now >= c.t - 60e3
      ? c
      : null
  },

  /** What each hour of a day like this one usually is here, or null until there are three days of nearly every hour. */
  usualCarbon(key, now = Date.now()) {
    const past = []
    for (let i = 1; i <= LOOK_BACK; i++) {
      const k = daysBack(now, i)
      if (this.carbon[k]?.filter(x => x != null).length >= 18) {
        past.push({
          g: this.carbon[k],
          we: weekend(k),
        })
      }
    }
    if (past.length < MIN_DAYS) {
      return null
    }
    const like = past.filter(d => d.we === weekend(key))
    const days = like.length >= MIN_DAYS
      ? like
      : past
    const all = Array.from({ length: 24 }, (_, h) => {
      const v = days.map(d => d.g[h]).filter(x => x != null)
      return v.length
        ? mean(v)
        : null
    })
    const mid = mean(all.filter(x => x != null))
    return all.map(x => x ?? mid)
  },

  /** The usual cleaner hours here, for tips: { g: [24], best: { from, to } } | null. */
  usualClean(now = Date.now()) {
    const g = this.cleanOn() && this.usualCarbon(dayKey(now), now)
    const c = g && cleaner(g)
    return c
      ? {
          g,
          best: stretch(c.hours),
        }
      : null
  },

  carbonDays(now = Date.now()) {
    let n = 0
    for (let i = 1; i <= LOOK_BACK; i++) {
      n += this.carbon[daysBack(now, i)]?.filter(x => x != null).length >= 18
    }
    return n
  },

  /**
   * Today (day 0) or tomorrow (day 1) hour by hour: { key, g: [24], seen: [24 true when it was read], cut, hours, best } — g for the
   * hours not seen is an estimate. null until there are enough days. cut, hours and best are null on a day that hardly changes.
   */
  cleanDay(day = 0, now = Date.now()) {
    const key = shiftKey(dayKey(now), day)
    const usual = this.usualCarbon(key, now)
    if (!usual) {
      return null
    }
    const hr = new Date(now).getHours()
    const today = this.carbon[dayKey(now)] || []
    const base = day
      ? this.usualCarbon(dayKey(now), now)
      : usual
    // how the last hours compare with usual, wearing off over a day
    const last = []
    for (let h = hr; h >= Math.max(0, hr - 5); h--) {
      if (today[h] != null && base[h] > 0) {
        last.push(today[h] / base[h])
      }
    }
    const ratio = last.length
      ? Math.min(2, Math.max(0.5, mean(last)))
      : 1
    const seen = Array.from({ length: 24 }, (_, h) => !day && h <= hr && today[h] != null)
    const g = usual.map((u, h) => {
      if (seen[h]) {
        return today[h]
      }
      const ahead = Math.max(0, day * 24 + h - hr)
      return Math.round(u * (1 + (ratio - 1) * Math.max(0, 1 - ahead / 24)))
    })
    const c = cleaner(g)
    return {
      key,
      g,
      seen,
      cut: c?.cut ?? null,
      hours: c?.hours ?? null,
      best: c
        ? stretch(c.hours)
        : null,
    }
  },

  /** The grid is in one of today's cleaner hours: for the Clean Power Now tile. Off when there's no recent figure. */
  cleanNow(now = Date.now()) {
    return !!this.carbonNow(now) && this.trackClean(now)
  },
  trackClean(now) {
    const c = this.carbonNow(now)
    const cut = c && this.cleanDay(0, now)?.cut
    this.cleanIs = cut != null && cut !== false && c.g <= cut * (this.cleanIs
      ? 1 + STAY
      : 1)
    return this.cleanIs
  },

  /**
   * The CO2 made by a day's hours of use: { g: grams, kwh: the use it covers }. An hour with no figure takes the day's average; a day
   * with none isn't counted.
   */
  carbonOf(key, hours) {
    const c = this.carbon[key]
    const have = c?.filter(x => x != null)
    if (!have?.length || !hours) {
      return { g: 0, kwh: 0 }
    }
    const mid = mean(have)
    return hours.reduce((s, kwh, h) => ({
      g: s.g + (kwh || 0) * (c[h] ?? mid),
      kwh: s.kwh + (kwh || 0),
    }), { g: 0, kwh: 0 })
  },

  /** Over some days: grams from what came from the grid, how much of its kWh that covers, the biggest appliances, and what solar kept off. */
  carbonTally(keys) {
    if (!this.cleanOn()) {
      return null
    }
    const out = {
      g: 0,
      kwh: 0,
      of: 0,
      days: 0,
      sun: 0,
      apps: [],
    }
    const solar = this.solarOn()
    const per = {}
    for (const k of keys) {
      const d = this.energy[k]
      if (!d) {
        continue
      }
      const grid = solar && d.impH
        ? d.impH
        : d.h
      out.of += solar && d.imp != null
        ? d.imp
        : d.total || 0
      const c = this.carbonOf(k, grid)
      out.g += c.g
      out.kwh += c.kwh
      out.days += c.kwh > 0
      for (const [id, ah] of Object.entries(d.ah || {})) {
        per[id] = (per[id] || 0) + this.carbonOf(k, ah).g
      }
      if (solar && d.genH) {
        out.sun += this.carbonOf(k, d.genH.map((x, h) => Math.max(0, x - (d.expH?.[h] || 0)))).g
      }
    }
    if (!(out.kwh > 0.01) && !(out.sun > 0)) {
      return null
    }
    out.apps = Object.entries(per)
      .map(([id, g]) => ({
        id,
        g,
        s: this.sigById(id),
      }))
      .filter(x => x.s && x.g >= 50)
      .sort((a, b) => b.g - a.g)
      .slice(0, 3)
      .map(({ id, g, s }) => ({
        id,
        name: s.name,
        room: s.room || '',
        g,
      }))
    return out
  },

  /** The average gram per kWh of the last two weeks here, by when this home uses power; null until there are three days. */
  usualMix(now = Date.now()) {
    const t = { g: 0, kwh: 0, days: 0 }
    for (let i = 1; i <= LOOK_BACK; i++) {
      const k = daysBack(now, i)
      const c = this.carbonOf(k, this.energy[k]?.h)
      t.g += c.g
      t.kwh += c.kwh
      t.days += c.kwh > 0
    }
    return this.cleanOn() && t.days >= MIN_DAYS && t.kwh > 0
      ? t.g / t.kwh
      : null
  },

  /** For the Cleaner hours card on Today. */
  cleanSummary(now = Date.now()) {
    if (!this.cleanOn()) {
      return null
    }
    const hr = new Date(now).getHours()
    const today = this.cleanDay(0, now)
    const tomorrow = this.cleanDay(1, now)
    const c = this.carbonNow(now)
    const is = this.cleanNow(now)
    let left = 0
    if (is && today.hours) {
      let to = hr + 1
      while (to < 24 && today.hours[to]) to++
      left = Math.round((new Date(now).setHours(to, 0, 0, 0) - now) / 60e3)
    }
    const month = []
    for (let i = 0; i < 30; i++) {
      month.push(daysBack(now, i))
    }
    const solar = !!this.solarOn()?.gen
    return {
      g: c?.g ?? null,
      fossil: c?.fossil ?? null,
      is,
      left,
      hour: hr,
      today,
      tomorrow: tomorrow && { key: tomorrow.key, best: tomorrow.best },
      have: this.carbonDays(now),
      need: MIN_DAYS,
      used: this.carbonTally([
        dayKey(now),
      ])?.g ?? null,
      sun: solar
        ? { today: this.carbonTally([
            dayKey(now),
          ])?.sun ?? 0, month: this.carbonTally(month)?.sun ?? 0 }
        : null,
    }
  },
}
