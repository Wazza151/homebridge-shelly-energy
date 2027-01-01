// Extra help for recognising appliances from whole-house steps: teach mode (you switch an appliance, or run one whole cycle,
// while the engine watches), a second look when a run ends (its length may say it was something else), and whole cycles
// (an appliance known by its sequence of bursts). Installed on Engine.prototype by lib/engine.js, so `this` is the engine.

import { clean, sameName } from './engine-shared.js'
import { cleanIcon, median, tolFor, uid } from './engine-util.js'
import { loadKind, stepKind } from './patterns.js'

const TEACH_SWITCH = 15 * 60e3
const TEACH_CYCLE = 4 * 3600e3
const UNUSUAL = 2.5 // a run this many times longer or shorter than usual gets a second look
const FITS = 1.5 // and moves only to an appliance whose usual run it's within this of

// how many times longer or shorter than an appliance's usual run this one was; null when its usual run isn't known yet
function mismatch(s, dur) {
  const m = s?.recentRuns?.length >= 3
    ? median(s.recentRuns)
    : 0
  return m > 0 && dur > 0
    ? Math.max(dur / m, m / dur)
    : null
}
// A whole cycle is known by its main bursts (its heater, or whatever it draws most): their size, their energy together and how long
// they're spread over. How many bursts there are says little: a thermostat or a drum never repeats itself. The small ones around
// them only have to be there, when the cycle taught had plenty: a kettle or an oven has none.
const MAIN = 0.35 // a burst of at least this share of the biggest is a main one
const ENERGY = [0.6, 1.7] // how far the main bursts' energy may be from the cycle taught
const ENERGY_MANY = [0.25, 3] // and with plenty of small ones as well to know it by: a cooler wash heats far less
const SPAN = [0.4, 2] // and how long they're spread over
const MANY = 12 // small bursts in the cycle taught that say more than its energy does
const FEW = 0.2 // then a run needs this share of them
const BIG = 400 // W: a heater, not a drum or a pump
const TAIL = 600e3 // ms without a burst of its size after which it's over
const plain = e => !e.metered && !e.also && !e.withStage && !e.stage && !e.vary

/** Steps paired into bursts, oldest first: each switch-off with the newest open switch-on of about its size. */
function bursts(events) {
  const open = []
  const out = []
  for (const e of [...events].sort((a, b) => a.t - b.t)) {
    if (e.dir === 'on') {
      open.push(e)
      continue
    }
    const w = Math.abs(e.d)
    for (let i = open.length - 1; i >= 0; i--) {
      const on = open[i]
      if (Math.abs(Math.abs(on.d) - w) < tolFor(Math.max(Math.abs(on.d), w))) {
        out.push({
          on,
          off: e,
          w: Math.abs(on.d),
          dur: (e.t - on.t) / 1000,
        })
        open.splice(i, 1)
        break
      }
    }
  }
  // a heater's switch-off can differ from its switch-on by more than that, when a pump or motor goes on or off with it
  const used = new Set(out.flatMap(p => [p.on, p.off]))
  const offs = events.filter(e => e.dir === 'off' && !used.has(e) && Math.abs(e.d) >= BIG).sort((a, b) => a.t - b.t)
  for (const off of offs) {
    const w = Math.abs(off.d)
    const on = open.filter(e => e.d >= BIG && !used.has(e) && e.t < off.t && off.t - e.t < 2 * 3600e3 && Math.abs(e.d - w) < Math.max(e.d, w) * 0.3)
      .sort((a, b) => b.t - a.t)[0]
    if (on) {
      used.add(on)
      out.push({
        on,
        off,
        w: Math.abs(on.d),
        dur: (off.t - on.t) / 1000,
      })
    }
  }
  return out.sort((a, b) => a.on.t - b.on.t)
}

/** What a cycle's main bursts are like: their sizes (W), energy (Wh), how long they're spread over and the longest wait between. */
function mainOf(found) {
  const big = Math.max(...found.map(p => p.w))
  const main = found.filter(p => p.w >= big * MAIN)
  const end = Math.max(...main.map(p => p.off.t))
  let gap = 0
  let last = main[0].off.t
  for (const p of main) {
    gap = Math.max(gap, p.on.t - last)
    last = Math.max(last, p.off.t)
  }
  return {
    lo: Math.round(Math.min(...main.map(p => p.w))),
    hi: Math.round(big),
    wh: Math.round(main.reduce((a, p) => a + (p.w * p.dur) / 3600, 0)),
    span: Math.round((end - main[0].on.t) / 1000),
    gap: Math.round(gap / 1000),
    before: Math.round((main[0].on.t - found[0].on.t) / 1000),
    after: Math.round(Math.max(0, Math.max(...found.map(p => p.off.t)) - end) / 1000),
    small: found.length - main.length,
  }
}
// taught by an earlier version: worked out from the parts it kept
function mainFrom(P) {
  const big = Math.max(...P.parts.map(x => x.w))
  const main = P.parts.filter(x => x.w >= big * MAIN)
  return {
    lo: Math.min(...main.map(x => x.w)),
    hi: big,
    wh: main.reduce((a, x) => a + (x.w * x.n * (x.min + x.max)) / 2 / 3600, 0),
    span: P.span,
    whole: true, // the span of all its bursts: its main ones may be over sooner
    gap: P.gap / 1.5,
    before: P.span * 0.3,
    after: P.span * 0.5,
    small: P.parts.filter(x => !main.includes(x)).reduce((a, x) => a + x.n, 0),
  }
}
const within = (x, of, [lo, hi], slack = 0) => x >= of * lo - slack && x <= of * hi + slack

// items of about the same watts (and, when both are known, the same kind of load) together
function bySize(items, watts, kindOf) {
  const groups = []
  for (const x of [...items].sort((a, b) => watts(a) - watts(b))) {
    const w = watts(x)
    const k = kindOf(x)
    const g = groups.find(g => Math.abs(w - g.w) < tolFor(g.w) && !(k && g.kind && k !== g.kind))
    if (g) {
      g.items.push(x)
      g.w += (w - g.w) / g.items.length
      g.kind ??= k
    } else {
      groups.push({
        w,
        kind: k,
        items: [x],
      })
    }
  }
  return groups
}

export const learnMethods = {
  // ---------- teach mode ----------
  teachStart({ name, icon, room, mode, tap } = {}, now = Date.now()) {
    name = clean(name, 60)
    if (!name) {
      throw new Error('Give the appliance a name first')
    }
    if (!this.now || now - this.now.t > 15e3) {
      throw new Error('The meter isn\'t being read right now, so there\'s nothing to learn from')
    }
    const cycle = mode === 'cycle'
    const r = room
      ? this.cleanRoom(room)
      : ''
    const same = this.sigs.find(s => sameName(s.name, name) && (s.room || '') === r)
    if (same?.metered) {
      throw new Error(`"${same.name}" is measured by its own device, so it doesn't need teaching`)
    }
    if (same && (cycle || same.profile)) {
      throw new Error(`There's already an appliance called "${same.name}". Forget it first, or use another name`)
    }
    this.teach = {
      mode: cycle
        ? 'cycle'
        : 'switch',
      name,
      icon: cleanIcon(icon),
      room: r,
      tap: tap !== false,
      t0: now,
      until: now + (cycle
        ? TEACH_CYCLE
        : TEACH_SWITCH),
    }
    return this.teachStatus(now)
  },
  teachCancel() {
    this.teach = null
    return true
  },
  teachSteps() {
    return this.events.filter(e => e.t >= this.teach.t0 && !e.metered).reverse()
  },
  // switch mode: the size seen switching both on and off most often (something else cycling once is left out)
  teachBest(steps) {
    const groups = bySize(steps, e => Math.abs(e.d), () => null).map((g) => {
      const pairs = bursts(g.items)
      return { w: g.w, pairs }
    })
    return groups.sort((a, b) => b.pairs.length - a.pairs.length || b.w - a.w)[0] || null
  },
  teachStatus(now = Date.now()) {
    const T = this.teach
    if (!T || now > T.until) {
      this.teach = null
      return { active: false }
    }
    const steps = this.teachSteps()
    const best = T.mode === 'cycle'
      ? null
      : this.teachBest(steps)
    const pairs = T.mode === 'cycle'
      ? bursts(steps).length
      : best?.pairs.length || 0
    return {
      active: true,
      mode: T.mode,
      name: T.name,
      pairs,
      // the size it would learn, so you can see it's the right thing before pressing Done
      watts: best && pairs
        ? Math.round(best.w)
        : null,
      ready: pairs >= (T.mode === 'cycle'
        ? 3
        : 2),
      steps: steps.slice(-12).map(e => ({ t: e.t, d: e.d })),
      minutesLeft: Math.ceil((T.until - now) / 60e3),
    }
  },
  teachFinish(now = Date.now()) {
    const T = this.teach
    if (!T || now > T.until) {
      this.teach = null
      throw new Error('Teaching has timed out. Start it again')
    }
    const res = T.mode === 'cycle'
      ? this.teachCycle(T)
      : this.teachSwitch(T)
    this.teach = null
    this.changed()
    this.emit('sigs')
    return res
  },
  teachSwitch(T) {
    const best = this.teachBest(this.teachSteps())
    if (!best || best.pairs.length < 2) {
      throw new Error('Not enough yet: switch it on and off at least twice, leaving 10 seconds or more between switches')
    }
    const evs = best.pairs.flatMap(p => [p.on, p.off])
    // the engine may already have given these to something else: take that back first
    for (const e of [
      ...best.pairs.map(p => p.on),
      ...best.pairs.map(p => p.off),
    ]) {
      this.unclaim(e)
      e.taught = true
    }
    const on = best.pairs.map(p => p.on)
    const s = this.learn(evs.map(e => e.id), T.name, T.icon, { room: T.room, tap: T.tap })
    const mean = on.reduce((a, e) => a + Math.abs(e.d), 0) / on.length
    s.watts = s.baseW = mean
    s.taught = true
    const pf = on.map(e => e.pf).filter(x => x != null)
    const spike = on.map(e => e.spike).filter(x => x != null)
    const chs = new Set(on.map(e => e.ch).filter(Boolean))
    s.signature = {
      pf: pf.length
        ? median(pf)
        : null,
      spike: spike.length
        ? median(spike)
        : null,
      kind: loadKind(on),
      ch: chs.size === 1
        ? [...chs][0]
        : null,
    }
    this.version++
    const near = this.sigs.filter(x => x !== s && !x.metered && x.watts && Math.abs(x.watts - s.watts) < tolFor(s.watts))
    return {
      id: s.id,
      name: s.name,
      watts: Math.round(s.watts),
      warning: near.length
        ? `It's about the same size as "${near[0].name}", so the two may still be mixed up sometimes. A smart plug on one of them would settle it.`
        : null,
    }
  },
  // take a step away from whatever it was given to
  unclaim(e) {
    const from = e.sig && this.sigById(e.sig)
    if (from && !from.metered && !e.cycle) {
      this.takeBack(e, from)
    }
    e.sig = null
    delete e.dur
    delete e.counted
  },
  // a burst already explained by an appliance whose usual run it matches stays with that appliance (a fridge, during a wash)
  spokenFor(p, self) {
    const s = p.on.sig && this.sigById(p.on.sig)
    if (!s || s === self || s.variable) {
      return false
    }
    const m = mismatch(s, p.dur)
    return s.metered || (m != null && m <= FITS)
  },
  teachCycle(T) {
    const found = bursts(this.teachSteps().filter(plain)).filter(p => !this.spokenFor(p))
    const parts = bySize(found, p => p.w, p => stepKind(p.on)).map(g => ({
      w: Math.round(g.w),
      kind: g.kind || null,
      n: g.items.length,
      min: Math.min(...g.items.map(p => p.dur)),
      max: Math.max(...g.items.map(p => p.dur)),
    }))
    if (found.length < 3 || (parts.length < 2 && !parts.some(p => p.n >= 3))) {
      throw new Error('That wasn\'t distinctive enough to recognise later (it needs 3 or more bursts). Teach it by switching it on and off instead')
    }
    const t0 = found[0].on.t
    const end = Math.max(...found.map(p => p.off.t))
    let gap = 0
    let last = found[0].off.t
    for (const p of found.slice(1)) {
      gap = Math.max(gap, p.on.t - last)
      last = Math.max(last, p.off.t)
    }
    const s = this.newSig(T.name, {
      // no running watts of its own, so no live figure or Apple Home outlet: it's recognised when the cycle has finished
      exposed: false,
      taught: true,
      room: T.room,
      profile: {
        parts,
        span: (end - t0) / 1000,
        gap: Math.round(Math.min(3600, Math.max(300, (gap * 1.5) / 1000))),
        main: mainOf(found),
      },
    })
    s.icon = T.icon
    this.noteRoom(s.room)
    this.claimCycle(s, found, false)
    return {
      id: s.id,
      name: s.name,
      bursts: found.length,
      minutes: Math.round((end - t0) / 60e3),
      warning: null,
    }
  },
  // ---------- whole cycles ----------
  claimCycle(s, found, notify = true) {
    const run = uid()
    const first = Math.min(...found.map(p => p.on.t))
    const lastOff = found.reduce((a, p) => (p.off.t > a.t
      ? p.off
      : a), found[0].off)
    for (const p of found) {
      this.unclaim(p.on)
      this.unclaim(p.off)
      for (const e of [p.on, p.off]) {
        e.sig = s.id
        e.cycle = run
      }
      this.moveEnergy(null, s.id, p.on.t, p.off.t, p.w)
    }
    const span = (lastOff.t - first) / 1000
    lastOff.dur = span // one run, however many bursts it had
    lastOff.counted = true
    s.runs = (s.runs || 0) + 1
    s.totalSec = (s.totalSec || 0) + span
    s.lastSeen = lastOff.t
    s.lastCycleEnd = lastOff.t
    this.noteStart(s, first)
    this.recordRun(s, span)
    this.version++
    this.dataChanged()
    if (notify) {
      this.emit('finished', s, span)
      this.emit('sigs')
    }
  },
  checkCycles(t) {
    if (this.teach) {
      return
    }
    for (const s of this.sigs) {
      const P = s.profile
      if (!P) {
        continue
      }
      const M = P.main ??= mainFrom(P)
      const since = Math.max(s.lastCycleEnd || 0, t - ((M.before + M.span + M.after) * SPAN[1] + P.gap * 2) * 1000)
      const all = bursts(this.events.filter(e => e.t > since && plain(e) && !e.ok && !e.taught && !e.cycle))
      const main = all.filter(p => p.w >= M.lo * 0.88 && p.w <= M.hi * 1.12 && !this.spokenFor(p, s))
      // the latest main bursts with no wait between them much longer than the cycle's own
      const wait = Math.max(300, M.gap * 1.5) * 1000
      let group = []
      let end = 0
      for (const p of main) {
        if (group.length && p.on.t - end > wait) {
          group = []
        }
        group.push(p)
        end = Math.max(end, p.off.t)
      }
      if (!group.length || t - end < wait) {
        continue // nothing, or it may still be going
      }
      const from = group[0].on.t
      const wh = group.reduce((a, p) => a + (p.w * p.dur) / 3600, 0)
      if (wh < M.wh * 0.85 && t < from + (M.span + M.after) * 1150) {
        continue // only part of the way through, by its energy: the rest may be still to come
      }
      if (!within(wh, M.wh, M.small < MANY
        ? ENERGY
        : ENERGY_MANY) || !within((end - from) / 1000, M.span, M.whole
        ? [0, SPAN[1]]
        : SPAN, 300)) {
        continue
      }
      // its small bursts, before and after: they go with it for as long as they keep coming
      const small = all.filter(p => !group.includes(p) && p.w < M.lo * 0.88 && this.partFor(P, p) >= 0 && !this.spokenFor(p, s)
        && p.on.t > from - M.before * 1300 - 60e3 && p.off.t < end + M.after * 1500 + 60e3)
      let done = end
      for (const p of small.filter(p => p.off.t > end)) {
        if (p.on.t - done > Math.max(TAIL, P.gap * 1000)) {
          break
        }
        done = Math.max(done, p.off.t)
      }
      if (t - done < TAIL && t < end + M.after * 1500) {
        continue // still at it
      }
      const own = small.filter(p => p.off.t <= done)
      // a heater on just once could be a long boil or an oven
      const least = M.small >= MANY
        ? M.small * FEW
        : group.length < 2 && M.small >= 2
          ? 1
          : 0
      const near = all.some(p => !group.includes(p) && p.w < M.lo * 0.88 && p.on.t > from - M.before * 1300 - 60e3 && p.off.t < done + 60e3 && !this.spokenFor(p, s))
      if (own.length >= least || (M.small < MANY && near)) {
        this.claimCycle(s, [
          ...group,
          ...own,
        ].sort((a, b) => a.on.t - b.on.t))
      }
    }
  },
  // which part of a cycle a burst could be: its size, its kind of load and how long it lasted
  partFor(P, p) {
    const k = stepKind(p.on)
    return P.parts.findIndex(x =>
      Math.abs(p.w - x.w) < tolFor(x.w) && !(k && x.kind && k !== x.kind) && p.dur >= x.min * 0.5 && p.dur <= x.max * 2)
  },
  // ---------- a second look when a run ends ----------
  // the appliance a finished run belongs to when its length says it wasn't the one first chosen, else null. Moves the run.
  secondLook(ev, s) {
    const t0 = this.running[s.id]
    const dur = (ev.t - t0) / 1000
    const odd = mismatch(s, dur)
    if (this.teach || s.variable || ev.ok || this.activeStages[s.id]?.length || !(odd >= UNUSUAL)) {
      return null
    }
    const on = this.events.find(e => e.sig === s.id && e.dir === 'on' && e.t === t0)
    if (!on || !plain(on) || on.ok || on.taught) {
      return null
    }
    const w = Math.abs(on.d)
    const kind = stepKind(on)
    const fits = this.sigs
      .filter((x) => {
        if (x === s || x.metered || x.variable || !x.watts || this.running[x.id] || !(Math.abs(w - x.watts) < tolFor(x.watts))) {
          return false
        }
        const g = this.signatureOf(x)
        return !(kind && g.kind && kind !== g.kind)
          && !(g.pf != null && on.pf != null && Math.abs(g.pf - on.pf) > 0.15)
          && !(on.ch && g.ch && on.ch !== g.ch)
          && !x.notW?.some(v => Math.abs(w - v) <= v * 0.02 && Math.abs(v - x.watts) > x.watts * 0.03)
      })
      .map(x => ({
        x,
        m: mismatch(x, dur),
      }))
      .filter(o => o.m != null && o.m <= FITS)
      .sort((a, b) => a.m - b.m)
    if (!fits.length || (fits[1] && fits[1].m - fits[0].m < 0.1)) {
      return null // nothing fits, or two fit about as well
    }
    const to = fits[0].x
    this.moveEnergy(s.id, to.id, t0, ev.t, w)
    this.forgetStart(s, t0)
    delete this.running[s.id]
    this.running[to.id] = t0
    this.noteStart(to, t0)
    on.sig = to.id
    on.moved = ev.moved = s.id
    return to
  },
  // days of the week, like the hours: 0.85 (it usually starts on this day) to 1 (never has, or not enough known yet)
  dayFactor(s, t) {
    const n = s.days?.reduce((a, b) => a + b, 0) || 0
    if (n < 14) {
      return 1
    }
    return 1 - 0.15 * Math.min(1, (s.days[new Date(t).getDay()] / n) * 3.5)
  },
  forgetStart(s, t) {
    const d = new Date(t)
    if (s.hours?.[d.getHours()] >= 1) {
      s.hours[d.getHours()]--
    }
    if (s.days?.[d.getDay()] >= 1) {
      s.days[d.getDay()]--
    }
  },
}
