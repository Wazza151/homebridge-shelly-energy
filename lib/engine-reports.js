import { billPeriod } from './engine-shared.js'
// The engine's reports: the always-on load, the power graph, the week by hour, this month or bill, Ways to save and Where it went.
// Installed on Engine.prototype by lib/engine.js, so `this` is the engine.
import { dayKey, daysBack } from './engine-util.js'
import { weekAhead } from './forecast.js'
import { insights } from './insights.js'
import { liveFlow } from './live-flow.js'
import { biggestChanges, costChange, planCosts } from './money.js'
import { outcome } from './outcome.js'
import { costOf, fixedPerDay, hasPlan, moneyOf, priceAt } from './tariff.js'

// a day's record as it stood at this time of day: whole hours before it, part of the hour it's in
function upTo(d, now) {
  const t = new Date(now)
  const hr = t.getHours()
  const frac = t.getMinutes() / 60
  const sum = a => a.reduce((x, y) => x + (y || 0), 0)
  const cutH = a => a && a.map((v, i) => (i < hr
    ? v
    : i === hr
      ? v * frac
      : 0))
  const h = cutH(d.h)
  const oh = cutH(d.oh)
  const ratio = h && sum(d.h) > 0
    ? sum(h) / sum(d.h)
    : (hr + frac) / 24
  const ah = {}
  const apps = {}
  for (const [id, kwh] of Object.entries(d.apps || {})) {
    const x = cutH(d.ah?.[id])
    if (x) {
      ah[id] = x
    }

    apps[id] = x
      ? sum(x)
      : kwh * ratio
  }
  return {
    total: (d.total || 0) * ratio,
    h,
    other: oh
      ? sum(oh)
      : (d.other || 0) * ratio,
    oh,
    apps,
    ah,
  }
}

export const reportMethods = {
  /** Always-on load: the 5th percentile of the minute averages in a window (24 h by default), or null with under 30 minutes. */
  baseLoad(from = Date.now() - 86400e3, to = Date.now()) {
    const v = this.minutes
      .filter(m => m[0] > from && m[0] <= to)
      .map(m => m[1])
      .filter(x => x >= 0)
    if (v.length < 30) {
      return null
    }
    v.sort((a, b) => a - b)
    return v[Math.floor(v.length * 0.05)]
  },
  /**
   * Today's whole-house power for the graph on Today, in 5-minute steps from midnight (null where nothing was read), with
   * yesterday's for comparison, the always-on level and the peak. Includes the minute in progress, so it moves as you watch.
   * Worked out at most once every 15 s.
   */
  // these days hour by hour (kWh, the whole house), oldest first; the last 7 unless told. Hours still to come today are null. With
  // a plan, `p` is each hour's price per kWh that day (tax included), so the page can show which rate each hour was on, and its cost
  weekHours(now = Date.now(), keys = Array.from({ length: 7 }, (_, i) => daysBack(now, 6 - i))) {
    const today = dayKey(now)
    const hourNow = new Date(now).getHours()
    const T = this.settings.tariff
    const sun = !!this.solarOn()?.gen
    return keys.map((k) => {
      const hours = list => (list
        ? Array.from({ length: 24 }, (_, j) => (k === today && j > hourNow
            ? null
            : Math.round((list[j] || 0) * 1000) / 1000))
        : null)
      const [y, m, d] = k.split('-').map(Number)
      return {
        ...(sun
          ? {
              g: hours(this.energy[k]?.genH),
            }
          : {}),
        day: k,
        h: hours(this.energy[k]?.h),
        p: hasPlan(T)
          ? Array.from({ length: 24 }, (_, j) => Math.round(priceAt(T, new Date(y, m - 1, d, j, 30)) * 1e5) / 1e5)
          : null,
      }
    })
  },
  // the average day of each month these days are in, hour by hour: weekHours()'s shape, with `month` for the day, `n`, how many
  // days it's the average of, and `c`, what each hour cost on average. Today isn't over, so it's left out unless it's all there is
  monthHours(keys, now = Date.now()) {
    const today = dayKey(now)
    const months = new Map()
    for (const d of this.weekHours(now, keys)) {
      if (d.h && this.energy[d.day].total > 0) {
        const m = d.day.slice(0, 7)
        months.set(m, [
          ...(months.get(m) || []),
          d,
        ])
      }
    }
    return [...months].map(([month, all]) => {
      const whole = all.filter(d => d.day !== today)
      const days = whole.length ? whole : all
      const mean = f => Array.from({ length: 24 }, (_, j) => {
        const v = days.map(d => f(d, j)).filter(x => x != null)
        return v.length
          ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 1e4) / 1e4
          : null
      })
      const weekday = days.findLast(d => ![0, 6].includes(new Date(`${d.day}T12:00:00`).getDay())) || days.at(-1)
      return {
        month,
        n: days.length,
        h: mean((d, j) => d.h[j]),
        ...(days[0].g !== undefined
          ? {
              g: mean((d, j) => d.g?.[j]),
            }
          : {}),
        p: weekday.p, // the rates of a working day: the weekend's own are in `c`
        c: days[0].p
          ? mean((d, j) => (d.h[j] == null
              ? null
              : d.h[j] * d.p[j]))
          : null,
      }
    })
  },
  // the most the house used today, over 5 minutes, so a kettle starting isn't the peak: { w, t } | null
  dayPeak(now = Date.now()) {
    const key = Math.floor(now / 15e3)
    if (this.peakCache?.key === key && this.peakCache.n === this.minutes.length) {
      return this.peakCache.v
    }
    const STEP = 300e3
    const t0 = new Date(now).setHours(0, 0, 0, 0)
    const sum = []
    const n = []
    const add = (t, w) => {
      const i = Math.floor((t - t0) / STEP)
      sum[i] = (sum[i] || 0) + w
      n[i] = (n[i] || 0) + 1
    }
    for (const [t, w] of this.minutes) {
      if (t >= t0 && t <= now) {
        add(t, w)
      }
    }
    const cur = this.samples.filter(x => x.t >= Math.floor(now / 60e3) * 60e3 && x.t >= t0) // the minute in progress
    if (cur.length) {
      add(now, cur.reduce((a, x) => a + x.p, 0) / cur.length)
    }
    let v = null
    sum.forEach((s, i) => {
      const w = Math.round(s / n[i])
      if (!v || w > v.w) {
        v = { w, t: t0 + i * STEP }
      }
    })
    this.peakCache = { key, n: this.minutes.length, v }
    return v
  },
  // where the power is coming from and going now (lib/live-flow.js): null once the readings have stopped
  liveNow(now = Date.now()) {
    if (!this.now || Math.abs(now - this.now.t) > 60e3) {
      return null
    }
    const S = this.solarOn()
    return liveFlow({
      use: this.now.p + (this.batNow || 0), // the meter and the panels don't see a battery
      grid: S
        ? this.gridNow
        : this.now.p,
      sun: this.sunNow,
      bat: this.batNow,
      solar: !!S,
      hour: new Date(now).getHours(),
    })
  },
  /**
   * This month so far, and where it's heading: kWh and cost (with daily charges) so far, and a forecast from the average of the
   * last 14 days with readings. With a monthly budget: whether the forecast is over it. Worked out at most once a minute.
   */
  monthStatus(now = Date.now()) {
    const key = `${Math.floor(now / 60e3)}|${this.version}`
    if (this.monthCache?.key === key) {
      return this.monthCache.v
    }
    // the billing period (calendar months unless a bill day is set): so far, and where it's heading
    const T = this.settings.tariff
    const plan = hasPlan(T)
    const fixed = fixedPerDay(T)
    const B = billPeriod(now, this.settings.billDay)
    const dim = B.days
    const d0 = new Date(now)
    d0.setHours(0, 0, 0, 0)
    const dom = Math.round((d0 - B.start) / 86400e3) + 1 // today is day `dom` of the bill
    let kwh = 0
    let cost = 0
    let credit = 0
    let days = 0
    const solar = this.solarOn()
    for (let i = 0; i < dom; i++) {
      const t = new Date(B.start)
      t.setDate(t.getDate() + i)
      const k = dayKey(t.getTime())
      const e = this.energy[k]
      if (!e) {
        continue
      }
      days++
      kwh += e.total || 0
      const m = moneyOf(T, k, e, solar)
      cost += m.cost + fixed
      credit += m.credit
    }
    let n = 0
    let aK = 0
    let aC = 0
    for (let i = 1; i <= 14; i++) {
      const k = daysBack(now, i)
      const e = this.energy[k]
      if (!e) {
        continue
      }
      n++
      aK += e.total || 0
      aC += moneyOf(T, k, e, solar).cost
    }
    const leftToday = 1 - (now - d0.getTime()) / 86400e3
    const rest = dim - dom
    const last = new Date(B.end)
    last.setDate(last.getDate() - 1)
    const v = {
      kwh,
      cost: plan ? cost : null,
      credit: plan ? credit : 0,
      days,
      dim,
      dom,
      basis: n,
      plan,
      budget: this.settings.budget || null,
      billDay: this.settings.billDay || 1,
      from: dayKey(B.start.getTime()),
      to: dayKey(last.getTime()),
      forecastKwh: n
        ? kwh + (aK / n) * (rest + leftToday)
        : null,
      forecastCost: n && plan
        ? cost + (aC / n) * (rest + leftToday) + fixed * rest
        : null,
    }
    v.over = !!(v.budget && v.forecastCost != null && v.forecastCost > v.budget)
    this.monthCache = { key, v }
    return v
  },
  // The plugin's own sums against the meter's count, over the last 7 full days that have the count: how far apart they are.
  // ours: what the readings added up to, plus gaps filled from the count; meter: how far the count went.
  meterCheck(now = Date.now()) {
    let ours = 0
    let meter = 0
    let days = 0
    for (let i = 1; i <= 7; i++) {
      const e = this.energy[daysBack(now, i)]
      if (!e || e.wh0 == null || e.wh1 == null || e.whReset || e.wh1 < e.wh0) {
        continue
      }
      ours += (e.seen || 0) + (e.fill || 0)
      meter += (e.wh1 - e.wh0) / 1000
      days++
    }
    if (days < 2 || meter < 1) {
      return null
    }
    return {
      days,
      ours,
      meter,
      pct: (ours / meter - 1) * 100,
    }
  },
  // Settings → Data: when it last saved, how big the saved files are, and today's missing readings
  health(now = Date.now()) {
    const t = this.energy[dayKey(now)] || {}
    return {
      savedAt: this.savedAt || null,
      bytes: this.savedBytes || 0,
      histBytes: this.histBytes || 0,
      recovered: this.recovered || null,
      missMin: Math.round((t.miss || 0) / 60),
      fillKwh: t.fill || 0,
      counter: this.lastWh != null,
      pastDays: Object.values(this.energy).filter(d => d.hist).length,
      check: this.meterCheck(now),
    }
  },
  // Ways to save (lib/insights.js): worked out at most once a minute, or when something changed
  insights(now = Date.now()) {
    const key = `${this.version}:${Math.floor(now / 60e3)}`
    if (this.insightCache?.key !== key) {
      this.insightCache = {
        key,
        v: insights(this, now),
      }
    }
    return this.insightCache.v
  },
  dismissTip(key) {
    if (!key) {
      this.settings.tipsDismissed = {}
      this.changed()
      return
    } // show all again
    const t = this.insights().tips.find(x => x.key === key)
    this.settings.tipsDismissed[String(key).slice(0, 80)] = t
      ? (t.costYear ?? t.kwhYear ?? t.co2Year ?? 0)
      : 0
    const k = Object.keys(this.settings.tipsDismissed)
    if (k.length > 300) {
      delete this.settings.tipsDismissed[k[0]]
    }
    this.changed()
  },
  // "I've done this" on a tip: from tomorrow its figures are watched, to say what changed
  tipDone(key, now = Date.now()) {
    const t = this.insights(now).tips.find(x => x.key === key)
    if (!t?.canDo) {
      throw new Error('That tip isn\'t there any more.')
    }
    const S = this.settings
    S.tipsDone = [
      ...S.tipsDone.filter(d => d.key !== key),
      {
        key,
        at: dayKey(now),
        title: t.title,
        sig: t.sig || null,
        result: null,
      },
    ].slice(-20)
    this.changed()
  },
  tipUndone(key) {
    this.settings.tipsDone = this.settings.tipsDone.filter(d => d.key !== key)
    this.changed()
  },
  /**
   * What changed since each tip was acted on, newest first (lib/outcome.js): an appliance's own use, or the always-on load for the
   * tip about that, in money with a plan. temps: daily °C by date, when the weather is on. Once all its days are in, a result is kept.
   */
  outcomes(now = Date.now(), temps = {}) {
    const T = this.settings.tariff
    const plan = hasPlan(T)
    const out = []
    for (const d of this.settings.tipsDone) {
      const s = d.sig && this.sigById(d.sig)
      if (d.sig && !s) {
        continue // no longer there
      }
      if (!d.result) {
        const day = (k) => {
          const e = this.energy[k]
          if (!e || !(e.total > 0.05) || (!s && e.base == null)) {
            return null
          }
          const kwh = s
            ? e.apps?.[s.id] || 0
            : (e.base * 24) / 1000
          return {
            v: plan
              ? costOf(T, k, kwh, s
                  ? e.ah?.[s.id]
                  : Array.from({ length: 24 }).fill(kwh / 24))
              : kwh,
            temp: temps[k] ?? null,
          }
        }
        const [y, m, dd] = d.at.split('-').map(Number)
        const at = n => dayKey(new Date(y, m - 1, dd + n, 12).getTime())
        const today = dayKey(now)
        const before = []
        const after = []
        for (let i = 1; i <= 35; i++) {
          before.unshift(day(at(-i)))
          if (at(i) < today) {
            after.push(day(at(i)))
          }
        }
        const first = s
          ? before.findIndex(x => x?.v) // earlier, the appliance wasn't known yet
          : 0
        const r = outcome(before.slice(first < 0
          ? before.length
          : first).filter(Boolean), after.filter(Boolean))
        if (!r.whole) {
          out.unshift({
            ...d,
            name: s?.name || '',
            ...r,
            plan,
          })
          continue
        }
        d.result = {
          state: r.state,
          change: r.change,
          weather: r.weather,
          days: r.days,
          plan,
        }
        this.changed()
      }
      out.unshift({
        ...d,
        name: s?.name || '',
        ...d.result,
        whole: true,
      })
    }
    return out
  },
  // ---------- summaries for the settings page ----------
  // energy and cost over a list of days; `part` cuts one of them off at this time of day, to compare like with like
  tally(keys, part = null) {
    const T = this.settings.tariff
    const per = {}
    let total = 0
    let totalCost = 0
    let other = 0
    let otherCost = 0
    let daysWithData = 0
    for (const k of keys) {
      let d = this.energy[k]
      if (!d) {
        continue
      }

      daysWithData++
      if (part && k === part.key) {
        d = upTo(d, part.now)
      }

      total += d.total || 0
      totalCost += costOf(T, k, d.total, d.h)
      other += d.other || 0
      otherCost += costOf(T, k, d.other, d.oh)
      for (const [id, kwh] of Object.entries(d.apps || {})) {
        const x = (per[id] ??= { kwh: 0, cost: 0 })
        x.kwh += kwh
        x.cost += costOf(T, k, kwh, d.ah?.[id])
      }
    }
    return {
      per,
      total,
      totalCost,
      other,
      otherCost,
      daysWithData,
    }
  },
  rowsOf(per) {
    return Object.entries(per)
      .map(([id, x]) => {
        const s = this.sigById(id)
        return s
          ? {
              id,
              name: s.name,
              icon: s.icon,
              room: s.room || '',
              kwh: x.kwh,
              cost: x.cost,
              offMains: !!s.offMains,
              measured: !!(s.metered && !s.estimated), // read by a device, not worked out from the meter
            }
          : null
      })
      .filter(r => r && r.kwh > 0.0005)
      .sort((a, b) => b.kwh - a.kwh)
  },
  /**
   * The Energy card: a period (1 = today, 7 days, 30 = this month or bill, 182 = 6 months, 365 = 12 months), its bars for the
   * chart (hours, days or months), where the energy went, and the period before it up to the same time of day.
   */
  // where the power came from and went, with Solar on. A day from before it was switched on was all from the grid.
  sunOf(keys) {
    if (!this.solarOn()) {
      return null
    }
    const sun = { imp: 0, exp: 0, gen: 0 }
    for (const k of keys) {
      const d = this.energy[k]
      if (d) {
        sun.imp += d.imp ?? d.total
        sun.exp += d.exp || 0
        sun.gen += d.gen || 0
      }
    }
    return sun
  },
  report(days = 7, now = Date.now()) {
    days = [1, 7, 30, 182, 365].includes(+days)
      ? +days
      : 7
    const T = this.settings.tariff
    const plan = hasPlan(T)
    const today = new Date(now)
    today.setHours(12, 0, 0, 0)
    const shift = (d, n) => {
      const x = new Date(d)
      x.setDate(x.getDate() + n)
      return x
    }
    // the same day of an earlier month (the 31st becomes that month's last day)
    const monthsBack = (d, n) => {
      const x = new Date(d.getFullYear(), d.getMonth() - n, 1, 12)
      x.setDate(Math.min(d.getDate(), new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate()))
      return x
    }
    const range = (a, b) => {
      const out = []
      for (let d = new Date(a); d <= b; d = shift(d, 1)) out.push(dayKey(d.getTime()))
      return out
    }
    const months = days === 182
      ? 6
      : days === 365
        ? 12
        : 0
    let from, prevFrom, prevTo
    if (months) {
      from = new Date(today.getFullYear(), today.getMonth() - months + 1, 1, 12)
      prevFrom = monthsBack(from, months)
      prevTo = monthsBack(today, months)
    } else if (days === 30) {
      from = new Date(billPeriod(now, this.settings.billDay).start)
      from.setHours(12, 0, 0, 0)
      const before = billPeriod(shift(from, -1).getTime(), this.settings.billDay)
      prevFrom = new Date(before.start)
      prevFrom.setHours(12, 0, 0, 0)
      prevTo = shift(prevFrom, range(from, today).length - 1)
      if (prevTo >= from) {
        prevTo = shift(from, -1)
      }
    } else {
      from = shift(today, 1 - days)
      prevFrom = shift(from, -days)
      prevTo = shift(today, -days)
    }
    const keys = range(from, today)
    const cur = this.tally(keys)
    const prevKeys = range(prevFrom, prevTo)
    const prev = this.tally(prevKeys, {
      key: prevKeys.at(-1),
      now,
    })
    const fixed = fixedPerDay(T) * cur.daysWithData
    const comparable = cur.daysWithData > 0 && prev.daysWithData >= Math.ceil(cur.daysWithData * 0.9)
    const bar = (t, kwh) => ({ t, kwh })
    let bars = []
    if (days === 1) {
      const h = this.energy[keys[0]]?.h
      bars = Array.from({ length: new Date(now).getHours() + 1 }, (_, i) => {
        const a = new Date(today)
        a.setHours(i, 0, 0, 0)
        return bar(a.getTime(), h?.[i] || 0)
      })
    } else if (months) {
      for (let i = 0; i < months; i++) {
        const a = new Date(from.getFullYear(), from.getMonth() + i, 1)
        const b = new Date(from.getFullYear(), from.getMonth() + i + 1, 1)
        const last = shift(b, -1)
        last.setHours(12, 0, 0, 0)
        bars.push(
          bar(
            a.getTime(),
            range(new Date(a.getFullYear(), a.getMonth(), 1, 12), last < today
              ? last
              : today).reduce((s, k) => s + (this.energy[k]?.total || 0), 0),
          ),
        )
      }
    } else {
      bars = range(from, today).map((k, i) => {
        const a = shift(from, i)
        a.setHours(0, 0, 0, 0)
        return bar(a.getTime(), this.energy[k]?.total || 0)
      })
    }

    const base = (list) => {
      const v = list
        .map(k => this.energy[k]?.base)
        .filter(x => x != null)
        .sort((p, q) => p - q)
      return v.length >= 3
        ? Math.round(v[v.length >> 1])
        : null
    }
    const rows = this.rowsOf(cur.per)
    return {
      days,
      daysWithData: cur.daysWithData,
      ofDays: keys.length,
      from: from.getTime(),
      plan,
      bars,
      rows,
      other: { kwh: cur.other, cost: cur.otherCost },
      total: { kwh: cur.total, cost: cur.totalCost },
      fixed,
      offMains: rows.some(r => r.offMains),
      prev: comparable
        ? {
            rows: this.rowsOf(prev.per),
            other: { kwh: prev.other, cost: prev.otherCost },
            total: { kwh: prev.total, cost: prev.totalCost },
            fixed: fixedPerDay(T) * prev.daysWithData,
          }
        : null,
      // what it cost more or less than the period before, both at the prices of the plan as it is now
      change: comparable && plan
        ? costChange(
            { cost: cur.totalCost, fixed, days: cur.daysWithData },
            { cost: prev.totalCost, fixed: fixedPerDay(T) * prev.daysWithData, days: prev.daysWithData },
            months > 0,
          )
        : null,
      // the hours it was used in: each day, or the average day of each month
      hours: months
        ? this.monthHours(keys, now)
        : this.weekHours(now, keys),
      sun: this.sunOf(keys),
      co2: this.carbonTally(keys),
      base: days >= 7
        ? base(keys)
        : null,
      prevBase: days >= 7 && comparable
        ? base(prevKeys)
        : null,
      standby: this.standbyList(),
    }
  },
  /**
   * The last full month (or bill) in short: what it used and cost, against the one before it, its biggest changes and the
   * use on each day. Made of the same sums as the Energy card. null until there's a full one with readings.
   */
  lastMonth(now = Date.now()) {
    const T = this.settings.tariff
    const plan = hasPlan(T)
    const solar = this.solarOn()
    const period = (t) => {
      const B = billPeriod(t, this.settings.billDay)
      const keys = []
      for (let d = new Date(B.start); d < B.end; d.setDate(d.getDate() + 1)) keys.push(dayKey(d.getTime()))
      const sums = this.tally(keys)
      const fixed = fixedPerDay(T) * sums.daysWithData
      const have = keys.filter(k => this.energy[k])
      return {
        before: B.start.getTime() - 12 * 3600e3, // a time in the period before this one
        from: keys[0],
        to: keys.at(-1),
        of: keys.length,
        daily: keys.map(k => (this.energy[k]
          ? Math.round(this.energy[k].total * 100) / 100
          : null)),
        days: sums.daysWithData,
        kwh: sums.total,
        cost: plan
          ? sums.totalCost + fixed
          : null,
        // with Solar on: what the bill comes to, after what went back
        net: plan && solar
          ? have.reduce((s, k) => s + moneyOf(T, k, this.energy[k], solar).cost, 0) + fixed
          : null,
        rows: [
          ...this.rowsOf(sums.per),
          { id: '__other', kwh: sums.other, cost: sums.otherCost },
        ],
      }
    }
    const cur = period(period(now).before)
    if (!cur.days) {
      return null
    }
    const was = period(cur.before)
    const whole = p => p.days >= p.of * 0.9
    const same = whole(cur) && whole(was)
    const brief = ({ from, to, of, days, kwh, cost, net }) => ({ from, to, of, days, kwh, cost, net })
    return {
      ...brief(cur),
      daily: cur.daily, // kWh for each day, null without readings
      plan,
      prev: same
        ? brief(was)
        : null,
      changes: same
        ? biggestChanges(cur.rows, was.rows, 5).map(({ id, name, icon, room, kwh, cost }) => ({ id, name, icon, room, kwh, cost }))
        : [],
    }
  },
  /** What the last 30 days, and the last year when there is one, would have cost on the plan being tried (Settings). */
  trialCosts(now = Date.now()) {
    const { trial, tariff } = this.settings
    if (!trial || !hasPlan(tariff)) {
      return null
    }
    const solar = this.solarOn()
    const over = (days) => {
      const keys = Array.from({ length: days }, (_, i) => daysBack(now, i + 1))
      return planCosts(this.energy, keys, { tariff, solar }, {
        tariff: trial.tariff,
        solar: solar
          ? { ...solar, rate: trial.sell }
          : null,
      })
    }
    const month = over(30)
    const year = over(365)
    return {
      month: month.days
        ? month
        : null,
      year: year.days >= 330
        ? year
        : null,
    }
  },
  /** The week ahead and how last week's forecast went. temps: daily °C by date, when the weather is on. */
  weekAhead(now = Date.now(), temps = {}) {
    return {
      ...weekAhead({
        energy: this.energy,
        tariff: this.settings.tariff,
        saved: this.forecasts,
        today: dayKey(now),
        temps,
      }),
      gPerKwh: this.usualMix(now),
    }
  },
  /** Keeps what's forecast for each coming day the first time, to set beside what's then used. */
  recordForecast(now = Date.now(), temps = {}) {
    let added = false
    for (const d of this.weekAhead(now, temps).days) {
      if (d && !this.forecasts[d.key]) {
        this.forecasts[d.key] = { kwh: d.kwh, cost: d.cost }
        added = true
      }
    }
    if (added) {
      const oldest = daysBack(now, 21)
      for (const k of Object.keys(this.forecasts)) {
        if (k < oldest) {
          delete this.forecasts[k]
        }
      }
      this.dataChanged()
    }
  },
  standbyList() {
    return this.sigs
      .filter(s => s.metered && !s.estimated && (s.standbyW || 0) >= (this.settings.standbyThreshold || 1))
      .map(s => ({ id: s.id, name: s.name, w: Math.round(s.standbyW * 10) / 10 }))
      .sort((a, b) => b.w - a.w)
  },
  /** Energy and cost per appliance over the last `days` days (1 = today), plus Other, the total and the always-on load. */
  summary(days = 1, now = Date.now()) {
    days = Math.min(366, Math.max(1, Math.round(+days) || 1))
    const T = this.settings.tariff
    const plan = hasPlan(T)
    const keys = []
    for (let i = 0; i < days; i++) keys.push(daysBack(now, i))
    const { per, total, totalCost, other, otherCost, daysWithData } = this.tally(keys)
    const rows = this
      .rowsOf(per)
      .map(r => Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'offMains')))
    const base = this.baseLoad(now - 86400e3, now)
    const fixed = fixedPerDay(T) * daysWithData
    const standby = this.standbyList()
    const solar = this.solarOn()
    const net = solar && plan
      ? keys.reduce((s, k) => (this.energy[k]
          ? s + moneyOf(T, k, this.energy[k], solar).cost + fixedPerDay(T)
          : s), 0)
      : null
    return {
      net,
      days,
      daysWithData,
      plan,
      currency: this.settings.currency,
      rows,
      other: { kwh: other, cost: otherCost },
      total: { kwh: total, cost: totalCost },
      fixed,
      base: base == null
        ? null
        : Math.round(base),
      baseYearKwh: base == null
        ? null
        : Math.round(base * 8.76),
      standby,
    }
  },
}
