import { clean, MAX_EVENTS, MAX_SIGS, PAIR_FIT, RECENT_RUNS, sameName, VARIABLE_NAMES, VARY_MOST, W } from './engine-shared.js'
// The engine's whole-house steps: detecting them, telling what they are (size, power factor, start spike, habits), matching
// them to appliances (two at once, variable loads, stages), naming steps, and sharing the house's watts between appliances.
// Installed on Engine.prototype by lib/engine.js, so `this` is the engine.
import { cleanIcon, daysBack, longestRun, mad, median, offSize, sameAsBase, tolFor, tolOf, uid } from './engine-util.js'
import { clusters, loadKind, runsOf, stepKind, suggestFor } from './patterns.js'
import { english } from './words.js'

const SURGE = 8e3 // a compressor's start surge can last long enough to look like a big step on, then a step back down
const RAMP = 6e3 // a microwave or a pump can take this long to come up, seen as two smaller steps
const EASED = 120e3 // a compressor is down to what it settles at about this long after it starts
const SHORTEST = 2.5 // a run this many times shorter than its shortest usual ones isn't its own
const ROUGH_RUNS = 10 // whole cycles seen before one's figures are more than a guess
// what lets a label say "Confident" (confidence() below)
const ODD_ENDS = 0.15 // of its runs at most ended without a switch-off of its own
const SHORT_RUN = 60 // s: its usual run is at least this long
const STEADY_DAYS = 7 // over at least this many full days
const LAST_DAYS = 12
const NEW_HABIT = 5 // unusual runs of one length in a row that are a new habit instead
const ENDS = 8 // switch-offs remembered while learning the size of an appliance's own

export const stepMethods = {
  // Split the measured total: measured appliances get their own reading first, learned ones their learned draw, the rest is "Other"
  allocate(p) {
    const per = {}
    const pos = Math.max(p, 0)
    let onMains = 0
    let offMains = 0
    for (const s of this.sigs) {
      if (s.metered) {
        const w = this.meterNow(s.id)
        if (w <= 0) {
          continue
        }
        per[s.id] = w
        if (s.offMains) {
          offMains += w
        } else {
          onMains += w
        }
      }
    }
    const rest = Math.max(0, pos - onMains)
    const step = {}
    const vary = []
    let sum = 0
    for (const id of Object.keys(this.running)) {
      const s = this.sigById(id)
      if (!s || s.metered) {
        continue
      }
      if (s.variable) {
        vary.push(s)
        continue
      }
      const w = this.curTotalWatts(s) - (this.lastT - this.running[id] > EASED
        ? s.watts - offSize(s)
        : 0)
      step[id] = w
      sum += w
    }
    const scale = sum > rest && sum > 0
      ? rest / sum
      : 1
    for (const id in step) per[id] = step[id] * scale
    let other = Math.max(0, rest - sum * scale)
    // a load that varies (a heat pump, an EV charger): whatever is left above what "Other" was when it started is its
    if (vary.length) {
      const base = Math.max(...vary.map(s => this.varBase[s.id] ?? 0))
      const free = Math.max(0, other - base)
      const tw = vary.reduce((a, s) => a + (s.watts || 1), 0)
      // never far above what it was seen to draw: the rest is something else that came on while it was running
      for (const s of vary) {
        per[s.id] = Math.min((free * (s.watts || 1)) / tw, s.watts * VARY_MOST)
        other -= per[s.id]
      }
    }
    return { per, other, offMains }
  },
  // a variable load's own share now, from the latest reading
  varShare(s, p = this.samples.at(-1)?.p ?? 0) {
    return this.allocate(p).per[s.id] || 0
  },
  // a "running" learned appliance must have stopped if the house draws clearly less than it needs for 30 s
  checkImpossible(t, p) {
    for (const id of Object.keys(this.running)) {
      const s = this.sigById(id)
      if (!s) {
        delete this.running[id]
        continue
      }
      if (s.metered) {
        continue
      }
      // a variable load is finished once its share has stayed near nothing for 10 minutes (its off step was missed)
      if (s.variable) {
        if (this.varShare(s, p) < Math.max(20, s.watts * 0.1)) {
          this.varLow[id] = (this.varLow[id] || 0) + 1
        } else {
          delete this.varLow[id]
        }
        if (this.varLow[id] >= 600) {
          delete this.varLow[id]
          this.endVariable(s, t)
        }
        continue
      }
      const max = longestRun(s)
      if (max && t - this.running[id] > max * 1000) {
        this.dropRun(s, t)
        continue
      }
      const w = this.curTotalWatts(s)
      if (p < w - tolFor(w)) {
        this.impossible[id] = (this.impossible[id] || 0) + 1
      } else {
        delete this.impossible[id]
      }
      if (this.impossible[id] >= 30) {
        const dur = (t - this.running[id]) / 1000
        s.runs = (s.runs || 0) + 1
        s.totalSec = (s.totalSec || 0) + dur
        s.oddEnds = (s.oddEnds || 0) + 1 // a run that ended without a matching step: a sign it varies its power
        delete this.running[id]
        delete this.impossible[id]
        delete this.activeStages[id]
        this.lastOffAt[id] = t
        this.dataChanged()
        this.emit('finished', s, dur)
      }
    }
  },
  // it wasn't this appliance after all: give the time back to "Other", with no run counted and nothing announced. The
  // lifetime total behind its Apple Home tile stays, as that must never go down.
  dropRun(s, t) {
    const start = this.running[s.id]
    this.moveEnergy(s.id, null, start, t, this.curTotalWatts(s))
    const ev = this.events.find(e => (e.sig === s.id || e.also === s.id) && e.dir === 'on' && e.t === start)
    if (ev?.also) {
      // half of a guess that two came on together: the other half was a guess too
      const other = this.sigById(ev.sig === s.id
        ? ev.also
        : ev.sig)
      ev.sig = null
      delete ev.also
      if (other && this.running[other.id] === start) {
        this.moveEnergy(other.id, null, start, t, this.curTotalWatts(other))
        delete this.running[other.id]
        delete this.activeStages[other.id]
      }
    } else if (ev) {
      ev.sig = null
    }
    delete this.running[s.id]
    delete this.impossible[s.id]
    delete this.activeStages[s.id]
    this.dataChanged()
  },
  endVariable(s, t) {
    const dur = (t - this.running[s.id]) / 1000
    s.runs = (s.runs || 0) + 1
    s.totalSec = (s.totalSec || 0) + dur
    delete this.running[s.id]
    delete this.activeStages[s.id]
    delete this.varBase[s.id]
    delete this.varLow[s.id]
    this.lastOffAt[s.id] = t
    this.recordRun(s, dur)
    this.dataChanged()
    this.emit('finished', s, dur)
  },
  // ---------- step detection ----------
  detect(t) {
    const n = this.samples.length
    if (n < 2 * W) {
      return
    }

    if (t - this.lastEventT < 2 * W * 1000) {
      return this.detectClose(t)
    }

    const P = (a, b) => this.samples.slice(a, b).map(s => s.p)
    const range = a => Math.max(...a) - Math.min(...a)
    const loose = d => Math.max(20, Math.abs(d) * 0.25)
    const after = P(n - W, n)
    // the level it stepped from: the window just before, or, when that's still moving (a motor's start spike, a ramp), the last
    // steady window up to 8 readings further back
    let ref = n - W
    let d = median(after) - median(P(ref - W, ref))
    if (range(P(ref - W, ref)) > loose(d)) {
      ref = null
      for (let end = n - W - 1; end >= Math.max(W, n - W - 8); end--) {
        const win = P(end - W, end)
        const dd = median(after) - median(win)
        // not a level from before the last step: that would count the same step again
        if (this.lastStepT != null && this.samples[end - W].t < this.lastStepT) {
          // nothing steady since that step (it's still easing down): from the level it reached
          const at = this.samples.findIndex(x => x.t >= this.lastStepT) + W
          if (at <= n - W && at + W <= n) {
            const dd2 = median(after) - median(P(at, at + W))
            if (Math.abs(dd2) >= this.settings.threshold * 1.5) {
              ref = Math.min(at + W, n - W)
              d = median(after) - median(P(ref - W, ref))
            }
          }
          break
        }
        if (range(win) <= loose(dd)) {
          ref = end
          d = dd
          break
        }
      }
      if (ref == null) {
        return
      }
    }
    if (Math.abs(d) < this.settings.threshold) {
      return
    }
    if (range(after) > loose(d)) {
      return
    }
    // still settling
    this.takeStep(t, ref - W, ref, n, d)
  },
  // Just after a step the usual windows still straddle it, so a second switch a few seconds later is looked for on its own: at
  // least two steady readings since the last step, then one sharp jump to a new steady level. A drop straight after a switch-on
  // counts only when it goes back to where the house was before it: a motor's start surge settles at its running draw instead.
  detectClose(t) {
    const S = this.samples
    const n = S.length
    const k = n - W
    if (k < 2 || this.lastStepT == null) {
      return
    }

    const a = S[k - 2]
    const b = S[k - 1]
    if (a.t < this.lastStepT || S[k].t - a.t > 5000) {
      return
    }

    const after = S.slice(k).map(s => s.p)
    const level = (a.p + b.p) / 2
    const d = median(after) - level
    const near = Math.max(20, Math.abs(level) * 0.03)
    if (Math.abs(d) < this.settings.threshold) {
      return
    }

    if (d < 0 && this.lastStep?.d > 0 && Math.abs(median(after) - this.lastStep.before) > Math.max(20, this.lastStep.d * 0.05)) {
      return
    }

    if (Math.abs(a.p - b.p) > near || Math.max(...after) - Math.min(...after) > Math.max(near, Math.abs(d) * 0.1)) {
      return
    }

    // the jump must stand well clear of the jitter either side of it, so a load that wanders (an inverter) isn't cut into steps
    const jitter = Math.max(10, Math.abs(a.p - b.p), Math.max(...after) - Math.min(...after))
    if ((S[k].p - b.p) / d < 0.7 || Math.abs(S[k].p - b.p) < 4 * jitter) {
      return
    }

    this.takeStep(t, k - 2, k, n, d)
  },
  // a step found: the readings [from, to) are the level before it, the last W the level after
  takeStep(t, from, to, n, d) {
    this.lastEventT = t
    this.lastStepT = this.samples[to].t
    this.lastStep = {
      d,
      before: median(this.samples.slice(from, to).map(s => s.p)),
    }
    const ch = this.stepChannel(from, to, n, d)
    this.handleEvent(this.samples[to].t, d, {
      ...this.stepSignature(from, to, n, d),
      ...(ch
        ? { ch }
        : {}),
    })
  },
  // which clamp or phase a step happened on (when the meter's reading is several added up): the one that changed by at least
  // three quarters of it, 'multi' when two or more share it, or null when that isn't clear
  stepChannel(from, to, n, d) {
    const before = this.samples.slice(from, to)
    const after = this.samples.slice(n - W, n)
    if (![
      ...before,
      ...after,
    ].every(s => s.c)) {
      return null
    }

    const shares = Object.keys(after[0].c).map(k => [k, (median(after.map(s => s.c[k] ?? 0)) - median(before.map(s => s.c[k] ?? 0))) / d])
    const one = shares.find(([, x]) => x >= 0.75 && x <= 1.25)
    if (one) {
      return one[0]
    }

    return shares.filter(([, x]) => x >= 0.25).length >= 2
      ? 'multi'
      : null
  },
  /**
   * What else the meter says about a step, beyond its size: its power factor (from the change in real and reactive power; about
   * 1 for heaters and kettles, lower for motors and compressors) and, switching on, its start spike (the highest reading around
   * the step against where it settled; motors and compressors jump well past it for a moment). Either is null when unknown.
   */
  stepSignature(from, ref, n, d) {
    const S = this.samples
    const bq = S.slice(from, ref)
      .map(s => s.q)
      .filter(q => q != null)
    const aq = S.slice(n - W, n)
      .map(s => s.q)
      .filter(q => q != null)
    let pf = null
    if (bq.length >= 2 && aq.length >= 2) {
      const dq = median(aq) - median(bq)
      pf = Math.round((Math.abs(d) / Math.hypot(d, dq)) * 100) / 100
    }
    let spike = null
    if (d > 0) {
      const pre = median(S.slice(from, ref).map(s => s.p))
      const peak = Math.max(...S.slice(ref, n).map(s => s.p))
      spike = Math.round(((peak - pre) / d) * 100) / 100
    }
    return { pf, spike }
  },
  // an appliance's own signature from its steps: median power factor and start spike, with how many steps they come from
  signatureOf(s) {
    const key = `${this.version}|${this.events.length}`
    if (this.sigCache?.key !== key) {
      this.sigCache = {
        key,
        m: new Map(),
      }
    }
    let v = this.sigCache.m.get(s.id)
    if (!v) {
      const on = this.events.filter(
        e => e.sig === s.id && e.dir === 'on' && !e.stage && !e.metered && !e.also && !e.withStage && !e.vary && !e.cycle,
      )
      const pfs = on.map(e => e.pf).filter(x => x != null)
      const sp = on.map(e => e.spike).filter(x => x != null)
      const chs = on.map(e => e.ch).filter(Boolean)
      const top = chs.length >= 3
        ? ([
            ...new Set(chs),
          ].find(c => chs.filter(x => x === c).length >= chs.length * 0.8) ?? null)
        : null
      // kept on the appliance, so it's still known once its old steps have dropped out of the list
      const old = s.signature || {}
      v = {
        pf: pfs.length >= 3
          ? median(pfs)
          : old.pf ?? null,
        spike: sp.length >= 3
          ? median(sp)
          : old.spike ?? null,
        n: pfs.length,
        kind: loadKind(on) ?? old.kind ?? null,
        ch: chs.length >= 3
          ? top
          : (old.ch ?? null),
      }
      if (v.pf != null || v.spike != null || v.kind || v.ch) {
        s.signature = {
          pf: v.pf,
          spike: v.spike,
          kind: v.kind,
          ch: v.ch,
        }
      }

      this.sigCache.m.set(s.id, v)
    }
    return v
  },
  // the appliance a step belongs to: the closest in size; when its power factor is known, not one whose power factor is clearly
  // different (a heater and a pump of the same size), and between two close in size the one whose power factor fits better
  matchSig(w, onlyRunning, f = {}, t = Date.now()) {
    let best = null
    let be = Infinity
    for (const s of this.sigs) {
      if (s.metered || !s.watts) {
        continue
      }
      if (onlyRunning && !this.running[s.id]) {
        continue
      }
      if (s.variable && this.running[s.id]) {
        continue
      } // its steps while it runs are matchVariable's
      let e = Math.abs(w - (onlyRunning
        ? offSize(s)
        : s.watts))
      // a microwave varies more than a heater, and the meter can tell it from one
      const tol = stepKind(f) === 'm' && this.signatureOf(s).kind === 'm'
        ? tolFor(s.watts)
        : tolOf(s)
      if (!(e < tol * (onlyRunning ? 1.4 : 1))) {
        continue
      }

      // a size you've said isn't this one (when it differs from its usual size, so it can't rule the appliance out altogether)
      if (s.notW?.some(x => Math.abs(w - x) <= x * 0.02 && Math.abs(x - s.watts) > s.watts * 0.03)) {
        continue
      }

      if (f.ch) {
        const c = this.signatureOf(s).ch
        if (c && c !== f.ch) {
          continue
        }
      } // on another circuit: not this one
      if (!onlyRunning && (f.pf != null || f.spike != null)) {
        const g = this.signatureOf(s)
        const k = stepKind(f)
        const gk = g.kind
        if (k && gk && k !== gk) {
          continue
        } // a motor-like step isn't a heater, and the other way round
        if (g.pf != null && f.pf != null) {
          if (Math.abs(g.pf - f.pf) > 0.15) {
            continue
          }
          e += Math.abs(g.pf - f.pf) * tolFor(s.watts) * 2
        }
      }
      // habits break near ties: a switch-on at an hour it usually starts, a switch-off after about as long as it usually runs
      e *= onlyRunning
        ? this.lengthFactor(s, t)
        : this.hourFactor(s, t) * this.dayFactor(s, t)
      if (e < be) {
        be = e
        best = s
      }
    }
    return best
  },
  /**
   * A switch-off that fits nothing running, while one thing with a compressor's start surge is: kept as what that one's may be. When half of the last
   * few agree, that's the size it ends at (a freezer comes on at 205 W and is at 155 W by the time it stops).
   */
  learnEnd(w, t) {
    const on = this.sigs.filter(s => this.running[s.id] && !s.metered && !s.variable && !s.stages?.length && s.offW == null
      && this.signatureOf(s).spike >= 1.5 && t - this.running[s.id] > EASED && w > s.watts * 0.5 && w < s.watts)
    if (on.length !== 1) {
      return null
    }
    const s = on[0]
    s.ends = [
      ...(s.ends || []),
      Math.round(w),
    ].slice(-ENDS)
    const near = s.ends.filter(x => Math.abs(x - w) < Math.max(12, w * 0.08))
    if (near.length < ENDS / 2) {
      return null
    }
    s.offW = median(near)
    delete s.ends
    return s
  },
  // Two steps the same way within a few seconds that together are an appliance's own size were one: it came up (or went down) slowly.
  // The first is taken back, and the two are one step. A big step on, then most of it off again, is a motor's start surge: one step
  // too, the size of what's left.
  joinRamp(t, d, f) {
    const e = this.events[0]
    if (!e || e.metered || e.stage || e.also || e.withStage || e.vary || e.cycle || e.ok || (e.ch || null) !== (f.ch || null)) {
      return null
    }
    const net = e.d + d
    if (e.d > 0 && d < 0 && t - e.t <= SURGE && net >= this.settings.threshold && net < e.d * 0.5) {
      const from = e.sig && this.sigById(e.sig)
      if (from) {
        this.takeBack(e, from)
      }
      this.events.shift()
      return {
        t: e.t,
        d: net,
        f: { ch: e.ch, spike: Math.round((e.d / net) * 100) / 100, joined: true },
      }
    }
    if (Math.sign(e.d) !== Math.sign(d) || t - e.t > RAMP) {
      return null
    }
    const sum = Math.abs(e.d + d)
    const off = d < 0
    const from = e.sig && this.sigById(e.sig)
    if (from && off && e.dur == null) {
      e.sig = null // it wasn't running: nothing to take back
    }
    const var_ = x => Math.sqrt(Math.max(0, 1 / x.pf ** 2 - 1)) * Math.abs(x.d)
    const both = e.pf && f.pf
      ? { ...f, pf: Math.round((sum / Math.hypot(sum, var_(e) + var_({ pf: f.pf, d }))) * 100) / 100 }
      : f
    // two things it knows, one after the other, aren't a heater coming up in two steps
    const next = !off && from && this.running[from.id] === e.t && this.matchSig(d, false, f, t)
    if (!off && !(next && next !== from) && Math.min(e.d, d) >= sum * 0.15 && this.cycleHeater(sum) && !this.cycleHeater(e.d) && !(from && this.running[from.id] !== e.t)) {
      if (from && e.sig) {
        this.takeBack(e, from)
      }
      this.events.shift()
      return {
        t: e.t,
        d: e.d + d,
        f: { ...both, joined: true },
      }
    }
    // on its own size, not just near it, and not what either step already fits better
    const s = this.matchSig(sum, off, both, t)
    const size = s && (off
      ? offSize(s)
      : s.watts)
    if (!s || s === from || (!off && this.running[s.id]) || Math.abs(sum - size) > tolOf(s) * 0.7) {
      return null
    }
    if (from && e.sig) {
      this.takeBack(e, from)
    }
    this.events.shift()
    return {
      t: e.t,
      d: e.d + d,
      f: { ...both, joined: true },
    }
  },
  // how sure its figures are, with the reason in words: 'exact' (its own device measures it), 'good' (in our tests three in four
  // such were within 30% of the truth), 'rough' (a machine known by its whole cycle: about six in ten), or 'unsure' (about a third).
  // wait: true when there's nothing to do about it but wait or add a plug, so it isn't pointed out.
  // The limits come from made-up homes of real recordings, and were checked on other homes, half of them with other appliances
  confidence(s) {
    if (s.profile) {
      const n = s.runs || 0
      return n < ROUGH_RUNS
        ? { level: 'unsure', wait: true, why: `Only ${n === 1
            ? 'one cycle'
            : `${n} cycles`} so far.` }
        : { level: 'rough', why: 'Recognised by its whole cycle, from the house meter alone. A plug would make it exact.' }
    }
    if (s.metered) {
      return s.estimated
        ? { level: 'good', why: 'Its device says when it is on; its watts are learned or typed, not measured.' }
        : { level: 'exact', why: 'Measured by its own device.' }
    }
    const on = this.events
      .filter(e => e.sig === s.id && e.dir === 'on' && !e.stage && !e.also && !e.withStage && !e.vary && !e.metered)
      .map(e => Math.abs(e.d))
    const runs = Math.max(s.runs || 0, on.length)
    const kind = this.signatureOf(s).kind
    const near = this.sigs.filter(
      x => x !== s && !x.metered && x.watts && Math.abs(x.watts - s.watts) < tolFor(Math.max(x.watts, s.watts)),
    )
    const apart = near.filter(x => kind && this.signatureOf(x).kind && this.signatureOf(x).kind !== kind)
    const same = near.filter(x => !apart.includes(x))
    const spread = on.length >= 3
      ? mad(on) / (median(on) || 1)
      : 0
    if (runs < 3) {
      return {
        level: 'unsure',
        why: `Only ${runs === 1
          ? 'one run'
          : `${runs} runs`} so far: it gets surer as it sees more.`,
      }
    }
    if (same.length) {
      return {
        level: 'unsure',
        why: `About the same size as ${same
          .slice(0, 2)
          .map(x => `"${x.name}"`)
          .join(
            ' and ',
          )}, so their steps can be mixed up.${kind ? '' : ' A meter that reports power factor would help tell them apart.'}`,
      }
    }
    // a washing machine's or dishwasher's heater is the size of a kettle, and its steps are easily taken for one
    const heater = this.sigs.find(x => x !== s && !x.metered && x.profile?.main && s.watts > x.profile.main.lo - tolFor(s.watts) && s.watts < x.profile.main.hi + tolFor(s.watts))
    if (heater) {
      return { level: 'unsure', wait: true, why: `About the same size as the heater in "${heater.name}", so their steps can be mixed up.` }
    }
    if (spread > 0.1) {
      return { level: 'unsure', why: 'Its switch-ons vary in size, so some may be something else.' }
    }
    if ((s.oddEnds || 0) / runs > ODD_ENDS) {
      return { level: 'unsure', wait: true, why: 'Its switch-off is often missed, so its run times and energy can be wrong.' }
    }
    if (s.recentRuns?.length >= 3 && median(s.recentRuns) < SHORT_RUN) {
      return { level: 'unsure', wait: true, why: 'Its runs are very short, and many things switch on for a moment.' }
    }
    const days = this.daysOf(s)
    if (days.length < STEADY_DAYS) {
      return { level: 'unsure', wait: true, why: `Only ${days.length === 1
        ? 'one full day'
        : `${days.length} full days`} so far: it takes ${STEADY_DAYS}.` }
    }
    const extra = [
      apart.length
        ? `told apart from ${apart
          .slice(0, 2)
          .map(x => `"${x.name}"`)
          .join(' and ')} by how it draws power`
        : '',
      s.variable ? 'it varies, so its share of the house is worked out' : '',
    ].filter(Boolean)
    return {
      level: 'good',
      why: `its switch-ons are all about the same size${extra.length
        ? `; ${extra.join('; ')}`
        : ''}.`.replace(
        /^./,
        c => c.toUpperCase(),
      ),
    }
  },
  // its energy on each of the last full days there are readings for, from the first day it was known
  daysOf(s, now = Date.now()) {
    const out = []
    for (let i = LAST_DAYS; i >= 1; i--) {
      const d = this.energy[daysBack(now, i)]
      const kwh = d?.apps?.[s.id] || 0
      if (d?.total > 0 && (out.length || kwh > 0)) {
        out.push(kwh)
      }
    }
    return out
  },
  // 0.6 (it usually starts at this hour) to 1 (never has, or not enough known): from the hours of its last starts
  hourFactor(s, t) {
    const H = s.hours
    if (!H) {
      return 1
    }
    const n = H.reduce((a, b) => a + b, 0)
    if (n < 5) {
      return 1
    }
    const h = new Date(t).getHours()
    const near = H[h] + 0.5 * (H[(h + 23) % 24] + H[(h + 1) % 24])
    return 1 - 0.4 * Math.min(1, (near / n) * 3)
  },
  // 1 (as long as its usual runs) to 2 (three times longer or shorter): from its recent run lengths, once it has three
  lengthFactor(s, t) {
    const R = s.recentRuns
    if (!R || R.length < 3 || !this.running[s.id]) {
      return 1
    }
    const dur = (t - this.running[s.id]) / 1000
    const m = median(R)
    if (!(m > 0) || !(dur > 0)) {
      return 1
    }
    return 1 + Math.min(1, Math.abs(Math.log(dur / m)) / Math.log(3))
  },
  noteStart(s, t) {
    const H = (s.hours ??= Array.from({ length: 24 }).fill(0))
    H[new Date(t).getHours()]++
    if (H.reduce((a, b) => a + b, 0) > 200) {
      for (let i = 0; i < 24; i++) H[i] = H[i] / 2
    } // recent habits count more
    const D = (s.days ??= Array.from({ length: 7 }).fill(0))
    D[new Date(t).getDay()]++
    if (D.reduce((a, b) => a + b, 0) > 100) {
      for (let i = 0; i < 7; i++) D[i] = D[i] / 2
    }
  },
  // a running variable load: a step down that leaves it next to nothing is its switch-off; any other step it can explain (down,
  // or up by no more than its usual size) is it turning itself up or down. A step that matches a fixed appliance goes to that.
  matchVariable(w, dir, fixed) {
    for (const s of this.sigs) {
      if (!s.variable || s.metered || !this.running[s.id]) {
        continue
      }
      if (dir === 'off') {
        const left = this.varShare(s)
        if (left < Math.max(30, s.watts * 0.5) && w >= s.watts * 0.6) {
          return { sig: s, end: true }
        }
        if (!fixed || !this.running[fixed.id]) {
          // a switch-off the size of a step up earlier in this run: that was something else switched on and off (a kettle while the
          // heat pump runs), not the heat pump turning itself up. Both go back to unclaimed, so it's found and can be named.
          const pulse = this.events.find(
            e =>
              e.dir === 'on'
              && e.t >= this.running[s.id]
              && (e.vary
                ? e.sig === s.id
                : !e.sig)
              && Math.abs(e.d - w) < tolFor(w),
          )
          if (pulse) {
            return { sig: s, pulse }
          }
          if (left >= Math.max(30, s.watts * 0.2)) {
            return { sig: s }
          }
        }
      } else if (!fixed && w <= Math.max(s.watts, 200)) {
        return { sig: s }
      }
    }
    return null
  },
  // a switch-on the size of two known things together. Only when one answer is clearly best: a near tie between two answers
  // leaves the step unclaimed rather than guessing.
  matchOnPair(w, f = {}) {
    if (this.cycleHeater(w)) {
      return null
    }
    const k = stepKind(f)
    const fits = s => !k || !this.signatureOf(s).kind || this.signatureOf(s).kind === k || !f.pf
    const idle = this.sigs.filter(s => !s.metered && s.watts && !this.running[s.id])
    const opts = []
    for (let i = 0; i < idle.length; i++) {
      for (let j = i + 1; j < idle.length; j++) {
        const sum = idle[i].watts + idle[j].watts
        opts.push({
          e: Math.abs(w - sum),
          tol: tolFor(sum),
          pair: [idle[i], idle[j]],
        })
      }
      for (const st of (idle[i].stages || []).filter(x => !sameAsBase(idle[i], x.watts))) {
        const sum = idle[i].watts + st.watts
        opts.push({
          e: Math.abs(w - sum),
          tol: tolFor(sum),
          sig: idle[i],
          stage: st,
        })
      }
    }
    const ok = opts
      .filter(o => o.e < o.tol * PAIR_FIT && (o.pair
        ? o.pair.some(fits)
        : fits(o.sig)))
      .sort((a, b) => a.e - b.e)
    if (!ok.length || (ok[1] && ok[1].e - ok[0].e < ok[0].tol * 0.3)) {
      return null
    }
    return ok[0]
  },
  // is it the size of the heater of an appliance known by its whole cycle?
  cycleHeater(w) {
    return this.sigs.find((s) => {
      const M = s.profile?.main
      return M && w >= M.lo * 0.93 && w <= M.hi * 1.07
    }) || null
  },
  // is something nobody has named, of this size, still on? Each of its switch-offs since ends one of them.
  unnamedOn(w) {
    let on = 0
    for (const e of this.events.filter(x => !x.sig && !x.also && this.lastT - x.t < 4 * 3600e3).reverse()) {
      if (e.dir === 'on' && Math.abs(e.d - w) < w * 0.05) {
        on++
      } else if (e.dir === 'off' && on && Math.abs(-e.d - w) < tolFor(w)) {
        on--
      }
    }
    return on > 0
  },
  matchPair(w) {
    // the switch-off of a step nobody claimed, of the same size, isn't two other things either
    if (this.unnamedOn(w)) {
      return null
    }
    const on = this.sigs.filter(s => this.running[s.id] && !s.metered)
    const ok = []
    for (let i = 0; i < on.length; i++) {
      for (let j = i + 1; j < on.length; j++) {
        const sum = on[i].watts + on[j].watts
        const e = Math.abs(w - sum)
        if (e < tolFor(sum) * PAIR_FIT) {
          ok.push({
            e,
            tol: tolFor(sum),
            pair: [on[i], on[j]],
          })
        }
      }
    }
    ok.sort((a, b) => a.e - b.e)
    // as for switching on: a near tie between two answers is left unclaimed rather than guessed
    if (!ok.length || (ok[1] && ok[1].e - ok[0].e < ok[0].tol * 0.3)) {
      return null
    }

    return ok[0].pair
  },
  // base draw plus whichever of its learned extra stages (a dryer's heating element…) are on in this run
  curTotalWatts(s) {
    const active = this.activeStages[s.id]
    if (!active?.length || !s.stages?.length) {
      return s.watts
    }
    return s.watts + active.reduce((sum, id) => sum + (s.stages.find(x => x.id === id)?.watts || 0), 0)
  },
  // a step that is a known extra level of something already running, before treating it as a new appliance
  matchRunningLevel(w, dir) {
    let best = null
    let be = Infinity
    if (dir === 'on') {
      for (const s of this.sigs) {
        if (s.metered || !this.running[s.id] || !s.stages?.length) {
          continue
        }
        const active = this.activeStages[s.id] || []
        for (const st of s.stages) {
          if (active.includes(st.id) || sameAsBase(s, st.watts)) {
            continue
          }
          const e = Math.abs(st.watts - w)
          if (e < tolFor(st.watts) && e < be) {
            be = e
            best = { kind: 'stageUp', sig: s, stage: st }
          }
        }
      }
      return best
    }
    for (const s of this.sigs) {
      if (s.metered || !this.running[s.id]) {
        continue
      }
      const active = this.activeStages[s.id]
      if (!active?.length) {
        continue
      }
      const total = this.curTotalWatts(s)
      const eTotal = Math.abs(total - w)
      if (eTotal < tolFor(total) && eTotal < be) {
        be = eTotal
        best = { kind: 'fullStop', sig: s }
      }
      for (const id of active) {
        const st = s.stages.find(x => x.id === id)
        if (!st) {
          continue
        }
        const e = Math.abs(st.watts - w)
        if (e < tolFor(st.watts) && e < be) {
          be = e
          best = { kind: 'stageDown', sig: s, stage: st }
        }
      }
    }
    return best
  },
  applyStage(ev, m) {
    const { kind, sig: s, stage } = m
    ev.sig = s.id
    s.lastSeen = ev.t
    if (kind === 'fullStop') {
      this.applyMatch(ev, s)
      delete this.activeStages[s.id]
      return
    }
    ev.stage = stage.id
    const active = (this.activeStages[s.id] ??= [])
    if (kind === 'stageUp') {
      active.push(stage.id)
      ev.stageOn = true
    } else {
      const i = active.indexOf(stage.id)
      if (i >= 0) {
        active.splice(i, 1)
      }
      ev.stageOn = false
    }
  },
  applyMatch(ev, s) {
    ev.sig = s.id
    s.lastSeen = ev.t
    if (ev.dir === 'on') {
      this.running[s.id] = ev.t
      this.noteStart(s, ev.t)
    } else if (this.running[s.id]) {
      const other = this.secondLook(ev, s)
      if (other) {
        s = other
        ev.sig = s.id
        s.lastSeen = ev.t
      }
      const dur = (ev.t - this.running[s.id]) / 1000
      if (!other && this.notItsRun(ev, s, dur)) {
        return
      }
      ev.dur = dur
      s.runs = (s.runs || 0) + 1
      s.totalSec = (s.totalSec || 0) + dur
      delete this.running[s.id]
      delete this.activeStages[s.id]
      this.lastOffAt[s.id] = ev.t
      ev.counted = true
      this.recordRun(s, dur)
      if (!this.teach) {
        this.emit('finished', s, dur)
      }
    }
  },
  // the shortest its runs can be, in seconds: from its shorter recent ones, with plenty to spare; 0 until five are known. There's no
  // longest: a heater left on is still that heater, and "running too long" has to say so. Not for a kettle, a toaster or a microwave: one
  // cup is a real run, however long most of them are
  shortestRun(s) {
    const R = s.recentRuns
    if (!(R?.length >= 5) || s.variable || s.metered || s.profile || longestRun(s)) {
      return 0
    }
    return [...R].sort((a, b) => a - b)[Math.round((R.length - 1) * 0.1)] / SHORTEST
  },
  // a run far shorter than any of its own, that fits nothing else either, was something nobody has named: the steps and the time go
  // back to "Other". Several in a row of about the same length, with none of its usual ones between, are its new habit.
  notItsRun(ev, s, dur) {
    const on = this.events.find(e => e.sig === s.id && e.dir === 'on' && e.t === this.running[s.id])
    if (this.teach || !on || on.ok || on.taught || ev.ok || this.activeStages[s.id]?.length || dur >= this.shortestRun(s)) {
      delete s.oddRuns
      return false
    }
    if (this.noteOdd(s, dur)) {
      return false
    }
    this.forgetStart(s, this.running[s.id])
    this.moveEnergy(s.id, null, this.running[s.id], ev.t, s.watts)
    on.sig = ev.sig = null
    delete this.running[s.id]
    return true
  },
  noteOdd(s, dur) {
    s.oddRuns = [
      ...(s.oddRuns || []),
      Math.round(dur),
    ].slice(-NEW_HABIT)
    const S = [...s.oddRuns].sort((a, b) => a - b)
    if (S.length < NEW_HABIT || S.at(-1) > S[0] * 2) {
      return false
    }
    s.recentRuns = [
      ...(s.recentRuns || []),
      ...s.oddRuns.slice(0, -1),
    ].slice(-RECENT_RUNS)
    delete s.oddRuns
    return true
  },
  // a named appliance's watts follow it slowly (an ageing element, a changed setting): only from a switch-on that fits it
  // closely and no other appliance, and never more than 20% from what it was named at
  refineWatts(s, w) {
    if (s.metered || s.variable || !s.watts || Math.abs(w - s.watts) > tolFor(s.watts) * 0.7) {
      return
    }

    // one near it in size: only the steps furthest from that one would count, and it would drift away from its own size
    if (this.sigs.some(x => x !== s && !x.metered && x.watts && Math.min(Math.abs(w - x.watts), Math.abs(s.watts - x.watts)) < tolFor(x.watts))) {
      return
    }

    if (!s.baseW || Math.abs(s.watts - s.baseW) > s.baseW * 0.21) {
      s.baseW = s.watts
    }

    s.watts = Math.min(s.baseW * 1.2, Math.max(s.baseW * 0.8, s.watts * 0.95 + w * 0.05))
  },
  // a finished run joins the appliance's recent runs (its usual length, for "running long" and the time left)
  recordRun(s, dur) {
    if (dur > 0) {
      s.recentRuns = [
        ...(s.recentRuns || []),
        dur,
      ].slice(-RECENT_RUNS)
    }
  },
  handleEvent(t, d, f = {}) {
    const one = this.joinRamp(t, d, f)
    if (one) {
      ;({ t, d, f } = one)
    }
    const w = Math.abs(d)
    const dir = d > 0
      ? 'on'
      : 'off'
    const ev = {
      id: uid(),
      t,
      d: Math.round(d),
      dir,
      sig: null,
      ...(f.pf != null
        ? { pf: f.pf }
        : {}),
      ...(f.spike != null
        ? { spike: f.spike }
        : {}),
      ...(f.ch
        ? { ch: f.ch }
        : {}),
      ...(f.joined
        ? { joined: true }
        : {}),
    }
    const meterSig = this.matchMeterChange(t, d)
    const stageMatch = meterSig
      ? null
      : this.matchRunningLevel(w, dir)
    const s
      = meterSig || stageMatch
        ? null
        : dir === 'off'
          ? this.matchSig(w, true, { ch: f.ch }, t) || this.learnEnd(w, t) || this.matchSig(w, false, f, t)
          : this.matchSig(w, false, f, t)
    const vary
      = meterSig || stageMatch || (s && this.running[s.id] && dir === 'off')
        ? null
        : this.matchVariable(w, dir, s)
    const pNow = this.samples.at(-1)?.p ?? 0
    if (vary?.end) {
      this.applyMatch(ev, vary.sig)
      delete this.varBase[vary.sig.id]
      delete this.varLow[vary.sig.id]
    } else if (vary?.pulse) {
      // something else on and off during its run: both unclaimed
      vary.pulse.sig = null
      delete vary.pulse.vary
    } else if (vary) {
      // it turned itself up or down
      ev.sig = vary.sig.id
      ev.vary = true
      vary.sig.lastSeen = t
    } else if (meterSig) {
      ev.sig = meterSig
      ev.metered = true
    } else if (stageMatch) {
      this.applyStage(ev, stageMatch)
    } else if (s) {
      if (s.variable && dir === 'on') {
        this.varBase[s.id] = this.allocate(pNow - d).other
      }
      this.applyMatch(ev, s)
      if (dir === 'on') {
        this.refineWatts(s, w)
      }
    } else if (dir === 'off') {
      const pair = this.matchPair(w)
      if (pair) {
        const e2 = { ...ev }
        this.applyMatch(ev, pair[0])
        this.applyMatch(e2, pair[1])
        ev.also = pair[1].id
        ev.dur ??= e2.dur
      }
    } else {
      // two things switched on in the same second: two known appliances, or an appliance and one of its own stages
      const two = this.matchOnPair(w, f)
      if (two?.stage) {
        this.applyMatch(ev, two.sig)
        ;(this.activeStages[two.sig.id] ??= []).push(two.stage.id)
        ev.withStage = two.stage.id
      } else if (two) {
        this.applyMatch(ev, two.pair[0])
        this.applyMatch({ ...ev }, two.pair[1])
        ev.also = two.pair[1].id
      }
    }
    this.events.unshift(ev)
    if (this.events.length > MAX_EVENTS) {
      this.events.length = MAX_EVENTS
    }
    this.dataChanged()
    const got = ev.sig && this.sigById(ev.sig)
    if (got && !got.metered) {
      this.signatureOf(got)
    }
    // keeps its stored signature up to date
    this.emit('event', ev, s)
  },
  // ---------- "Was this right?" ----------
  // the newest plain switches (not ones measured by a device, shared between two, or a level within a run)
  recentSwitches(n = 8) {
    const out = []
    for (const e of this.events) {
      if (e.metered || e.also || e.withStage || e.stage || e.vary || e.cycle) {
        continue
      }

      out.push({
        id: e.id,
        t: e.t,
        d: e.d,
        dir: e.dir,
        sig: e.sig && this.sigById(e.sig)
          ? e.sig
          : null,
        ok: !!e.ok,
      })
      if (out.length >= n) {
        break
      }
    }
    return out
  },
  // your answer about one switch: sigId is what it really was (the same one: it was right; null: none of them)
  answerStep(id, sigId) {
    const ev = this.events.find(e => e.id === id)
    if (!ev || ev.metered || ev.also || ev.withStage || ev.stage || ev.vary || ev.cycle) {
      throw new Error('That switch isn\'t in the list any more. Reload and try again.')
    }

    const to = sigId
      ? this.sigById(sigId)
      : null
    const from = ev.sig
      ? this.sigById(ev.sig)
      : null
    const w = Math.abs(ev.d)
    if (sigId && (!to || to.metered)) {
      throw new Error('Unknown appliance')
    }

    if (to === from && ev.ok) {
      return true
    }
    // answered already: once is enough
    if (to !== from) {
      if (from) {
        this.takeBack(ev, from)
        from.notW = [
          ...(from.notW || []),
          w,
        ].slice(-20)
      }
      ev.sig = null
      delete ev.dur
      delete ev.counted
      if (to) {
        this.giveTo(ev, to)
      }
    }
    ev.ok = true
    if (to) {
      to.notW = (to.notW || []).filter(x => Math.abs(w - x) > x * 0.02)
      // your word counts for more than a guess: its usual size moves a fifth of the way to a switch-on you confirm
      if (ev.dir === 'on' && to.watts && !to.variable && Math.abs(w - to.watts) < tolFor(to.watts) * 2) {
        to.watts = to.watts * 0.8 + w * 0.2
        to.baseW = to.watts
      } else if (!to.watts) {
        to.watts = to.baseW = w
      }
    }
    if (from) {
      delete from.signature
    }
    // worked out again without this one
    this.changed()
    this.emit('sigs')
    if (from) {
      this.signatureOf(from)
    }

    if (to) {
      this.signatureOf(to)
    }

    return true
  },
  // undo what a wrongly given switch did to an appliance's runs and to the daily figures
  takeBack(ev, s) {
    if (ev.dir === 'on') {
      if (this.running[s.id] === ev.t) {
        this.moveEnergy(s.id, null, ev.t, Date.now(), this.curTotalWatts(s))
        delete this.running[s.id]
        delete this.activeStages[s.id]
        return
      }
      const off = this.events.find(e => e.sig === s.id && e.dir === 'off' && e.dur > 0 && Math.abs(e.t - e.dur * 1000 - ev.t) < 1000)
      if (off) {
        this.moveEnergy(s.id, null, ev.t, off.t, s.watts)
        this.uncount(s, off.dur)
        delete off.dur
        off.sig = null
        delete off.counted
      }
    } else if (ev.dur > 0) {
      // it didn't stop then after all
      this.uncount(s, ev.dur)
      if (!this.running[s.id] && Date.now() - ev.t < 12 * 3600e3) {
        this.running[s.id] = ev.t - ev.dur * 1000
      }
    }
  },
  uncount(s, dur) {
    s.runs = Math.max(0, (s.runs || 0) - 1)
    s.totalSec = Math.max(0, (s.totalSec || 0) - dur)
    const i = (s.recentRuns || []).lastIndexOf(dur)
    if (i >= 0) {
      s.recentRuns.splice(i, 1)
    }
  },
  giveTo(ev, s) {
    ev.sig = s.id
    s.lastSeen = Math.max(s.lastSeen || 0, ev.t)
    if (ev.dir === 'on') {
      // still on only if nothing since says otherwise
      const later = this.events.find(e => e.dir === 'off' && !e.metered && e.t > ev.t && (e.sig === s.id || !e.sig) && Math.abs(Math.abs(e.d) - Math.abs(ev.d)) < tolFor(Math.abs(ev.d)))
      if (later) {
        const dur = (later.t - ev.t) / 1000
        later.sig = s.id
        later.dur = dur
        later.counted = true
        s.runs = (s.runs || 0) + 1
        s.totalSec = (s.totalSec || 0) + dur
        this.recordRun(s, dur)
        this.moveEnergy(null, s.id, ev.t, later.t, Math.abs(ev.d))
      } else if (!this.running[s.id] && Date.now() - ev.t < 12 * 3600e3) {
        this.running[s.id] = ev.t
        this.noteStart(s, ev.t)
        this.moveEnergy(null, s.id, ev.t, Date.now(), Math.abs(ev.d))
      }
    } else if (this.running[s.id] && this.running[s.id] < ev.t) {
      const dur = (ev.t - this.running[s.id]) / 1000
      ev.dur = dur
      ev.counted = true
      s.runs = (s.runs || 0) + 1
      s.totalSec = (s.totalSec || 0) + dur
      this.recordRun(s, dur)
      delete this.running[s.id]
      delete this.activeStages[s.id]
      this.lastOffAt[s.id] = ev.t
    }
  },
  // move w watts between t0 and t1 in the daily figures, from one appliance to another (null = "Other"), never below 0. The
  // lifetime totals behind the Apple Home tiles are left alone: they must never go down.
  moveEnergy(from, to, t0, t1, w) {
    const hz = () => Array.from({ length: 24 }).fill(0)
    for (let a = t0; a < t1;) {
      const h = new Date(a)
      h.setMinutes(60, 0, 0)
      const b = Math.min(t1, h.getTime())
      const d = this.dayRec(a)
      const hr = new Date(a).getHours()
      const src = from
        ? ((d.ah ??= {})[from] ??= hz())
        : (d.oh ??= hz())
      const take = Math.min((w * (b - a)) / 3.6e9, src[hr] || 0)
      src[hr] -= take
      if (from) {
        d.apps[from] = Math.max(0, (d.apps[from] || 0) - take)
      } else {
        d.other = Math.max(0, (d.other || 0) - take)
      }

      if (to) {
        d.apps[to] = (d.apps[to] || 0) + take
        ;((d.ah ??= {})[to] ??= hz())[hr] += take
      } else {
        d.other = (d.other || 0) + take
        ;(d.oh ??= hz())[hr] += take
      }
      a = b
    }
  },
  // forget which clamp or phase an appliance is on: it's learned again from its next switches
  forgetCircuit(id) {
    const s = this.sigById(id)
    if (!s) {
      throw new Error('Unknown appliance')
    }

    for (const e of this.events) {
      if (e.sig === s.id || e.also === s.id) {
        delete e.ch
      }
    }
    if (s.signature) {
      delete s.signature.ch
    }

    this.changed()
  },
  // ---------- naming steps ----------
  learn(eventIds, name, icon, home = {}) {
    name = clean(name, 60)
    const evs = this.events.filter(e => eventIds.includes(e.id) && !e.metered)
    if (!name || !evs.length) {
      throw new Error('Need a name and at least one power step')
    }
    for (const ev of evs) {
      if (ev.sig) {
        ev.sig = null
        delete ev.dur
      }
    }
    // which appliance: the one asked for (a suggestion's), else the one of this name in this room; with no room given, the only
    // one of this name. Names are unique per room, so "Downlights" can be in the dining room and the hall.
    const room = home.room != null
      ? this.cleanRoom(home.room)
      : null
    const same = this.sigs.filter(x => sameName(x.name, name))
    let s = home.sigId
      ? this.sigById(home.sigId)
      : same.find(x => room != null && (x.room || '') === room) || (!room && same.length === 1
        ? same[0]
        : null)
    if (home.sigId && !s) {
      throw new Error('Unknown appliance')
    }
    if (s?.profile) {
      throw new Error(`"${s.name}" is recognised by its whole cycle. Forget it first to name steps as it`)
    }
    if (s?.metered) {
      // steps from before its device was tracked: just credit them to it (its watts come from the device)
      for (const ev of evs) {
        ev.sig = s.id
        ev.metered = true
      }
      this.changed()
      return s
    }
    if (!s) {
      if (this.sigs.length >= MAX_SIGS) {
        throw new Error(`Up to ${MAX_SIGS} appliances.`)
      }
      s = this.newSig(name, VARIABLE_NAMES.test(english(name))
        ? { variable: true }
        : {})
    }
    if (cleanIcon(icon)) {
      s.icon = cleanIcon(icon)
    }
    if (home.room != null) {
      s.room = this.cleanRoom(home.room)
      this.noteRoom(s.room)
    }
    if (home.tap === false) {
      s.noTile = true
      delete s.tileAuto
    }
    this.pairTile(s)
    for (const ev of evs) ev.sig = s.id
    // rebuild every run of this appliance in order: a second "on" inside an open run is a stage of it, not a new run
    const mine = this.events.filter(e => e.sig === s.id || e.also === s.id).sort((a, b) => a.t - b.t)
    let on = null
    let curW = 0
    let active = []
    let wattsSum = 0
    let wattsN = 0
    const durs = []
    s.runs = 0
    s.totalSec = 0
    s.stages = []
    delete s.hours
    delete s.days
    delete this.running[s.id]
    delete this.activeStages[s.id]
    for (const e of mine) {
      if (e.vary) {
        continue
      } // a variable load turning itself up or down: not a switch
      // a step shared with another appliance (both switched together) counts as this one's own usual size
      const shared = e.also != null || e.withStage != null
      const w = shared
        ? s.watts || Math.abs(e.d)
        : Math.abs(e.d)
      if (e.sig === s.id && !e.withStage) {
        delete e.stage
        delete e.stageOn
      }
      if (!on) {
        if (e.dir !== 'off') {
          on = e
          curW = w
          active = []
          if (!shared) {
            wattsSum += w
            wattsN++
          }
          if (!e.taught) {
            this.noteStart(s, e.t)
          } // teaching it says nothing about when it's usually used
          const ws = e.withStage && s.stages.find(x => x.id === e.withStage)
          if (ws) {
            curW += ws.watts
            active.push(ws.id)
          } else if (e.withStage) {
            delete e.withStage
          }
        }
      } else if (e.dir === 'on') {
        if (s.watts
          ? sameAsBase(s, w)
          : sameAsBase({ watts: curW }, w)) {
          continue
        }
        let st = s.stages.find(x => Math.abs(x.watts - w) < tolFor(x.watts))
        if (!st) {
          st = {
            id: uid(),
            watts: w,
            count: 0,
          }
          s.stages.push(st)
        }
        st.watts = (st.watts * st.count + w) / (st.count + 1)
        st.count++
        active.push(st.id)
        curW += w
        e.stage = st.id
        e.stageOn = true
      } else if (Math.abs(w - curW) < tolFor(curW) || s.variable) {
        e.dur = (e.t - on.t) / 1000
        if (!on.taught) {
          s.runs++
          s.totalSec += e.dur
          durs.push(e.dur)
        } // nor how long it usually runs
        // runs from before it had a name were counted as "Other": credit them to it in the daily figures
        if (!e.counted) {
          this.creditFromOther(s.id, on.t, e.t, wattsN
            ? wattsSum / wattsN
            : s.watts || Math.abs(on.d))
          e.counted = true
        }
        on = null
        curW = 0
        active = []
      } else {
        const i = active
          .map(id => s.stages.find(x => x.id === id))
          .findIndex(st => st && Math.abs(st.watts - w) < tolFor(st.watts))
        if (i >= 0) {
          curW -= s.stages.find(x => x.id === active[i]).watts
          e.stage = active[i]
          e.stageOn = false
          active.splice(i, 1)
        }
      }
    }
    s.watts = wattsN
      ? wattsSum / wattsN
      : 0
    s.count = wattsN
    s.baseW = s.watts
    if (mine.filter(e => e.dir === 'on' && !e.stage).length >= 3) {
      delete s.signature
    }
    // worked out again from what it's been given
    s.recentRuns = durs.slice(-RECENT_RUNS) // the runs it already had are its "normal" for spotting unusual ones
    if (on && Date.now() - on.t < 12 * 3600e3 && (!this.now || this.now.p >= curW - tolFor(curW))) {
      this.running[s.id] = on.t
      if (active.length) {
        this.activeStages[s.id] = active
      }
    }
    // other unclaimed steps of its size are its too, unless their kind (heater-like or motor-like) says they're something else
    const kind = loadKind(mine)
    const chans = new Set(mine.map(e => e.ch).filter(Boolean))
    const ch = chans.size === 1
      ? [...chans][0]
      : null
    for (const e of this.events) {
      if (
        !e.sig
        && !e.metered
        && s.watts
        && Math.abs(Math.abs(e.d) - s.watts) < tolOf(s)
        && !(kind && stepKind(e) && stepKind(e) !== kind)
        && !(ch && e.ch && e.ch !== ch)
      ) {
        e.sig = s.id
      }
    }
    this.settings.dismissed = this.settings.dismissed.filter(x => x.name !== s.name)
    this.changed()
    this.emit('sigs')
    return s
  },
  // a run that happened before the appliance had a name was counted as "Other": move it across in the daily figures, hour by
  // hour, never below 0. The lifetime totals behind the Apple Home tiles (s.kwh, otherKwh) are left alone: they must never go down.
  creditFromOther(id, t0, t1, w) {
    for (let a = t0; a < t1;) {
      const h = new Date(a)
      h.setMinutes(60, 0, 0)
      const b = Math.min(t1, h.getTime())
      const d = this.dayRec(a)
      const hr = new Date(a).getHours()
      const hz = () => Array.from({ length: 24 }).fill(0)
      const want = (w * (b - a)) / 3.6e9
      const oh = (d.oh ??= hz())
      const take = Math.min(want, oh[hr] || 0)
      oh[hr] -= take
      d.other = Math.max(0, (d.other || 0) - take)
      d.apps[id] = (d.apps[id] || 0) + take
      ;((d.ah ??= {})[id] ??= hz())[hr] += take
      a = b
    }
  },
  // name a repeating-step group (from patterns()) in one go
  nameCluster(key, name, icon, home = {}) {
    const c = clusters(this.events).find(x => x.key === key)
    if (!c) {
      throw new Error('Those steps have changed since the page loaded. Reload and try again.')
    }
    return this.learn(
      c.evs.map(e => e.id),
      name,
      icon,
      home,
    )
  },
  dismissSuggestion(name, w) {
    this.settings.dismissed.push({
      name: clean(name, 60),
      w: +w || 0,
    })
    if (this.settings.dismissed.length > 200) {
      this.settings.dismissed.shift()
    }
    this.changed()
  },
  patterns() {
    const ran = runsOf(this.events)
    return clusters(this.events)
      .slice(0, 40)
      .map(c => ({
        key: c.key,
        mean: c.mean,
        n: c.n,
        on: c.on,
        off: c.off,
        last: c.last,
        kind: c.kind,
        ch: c.ch,
        suggestion: suggestFor(c, {
          sigs: this.sigs,
          devEvents: this.devEvents,
          dismissed: this.settings.dismissed,
          events: this.events,
          ran,
          running: this.running,
          low: this.lowVolts,
        }),
      }))
  },
  /**
   * Make two appliances learned from steps one (a spa's pump and heater named separately): the steps of `fromId` join `intoId`
   * (as stages of its runs where they happen inside them), its daily and lifetime energy move across, and it's removed.
   */
  mergeSig(fromId, intoId) {
    const a = this.sigById(fromId)
    const b = this.sigById(intoId)
    if (!a || !b || a === b) {
      throw new Error('Unknown appliance')
    }
    if (a.devId || b.devId) {
      throw new Error(
        'One of these is measured by its own device. To count two devices as one, use "Add another device to it" in its Edit panel instead.',
      )
    }
    // its steps from whole-house readings (one a device used to measure still has that device's readings: learn() skips those)
    const evIds = this.events.filter(e => e.sig === a.id && !e.metered).map(e => e.id)
    // a step it shared with another appliance (both switched together) is now shared with the one it joins
    for (const e of this.events) {
      if (e.also === a.id) {
        e.also = b.id
      }
    }
    for (const d of Object.values(this.energy)) {
      if (d?.apps?.[a.id] != null) {
        d.apps[b.id] = (d.apps[b.id] || 0) + d.apps[a.id]
        delete d.apps[a.id]
      }
      if (d?.ah?.[a.id]) {
        const x = d.ah[b.id] || Array.from({ length: 24 }).fill(0)
        d.ah[b.id] = x.map((v, i) => v + (d.ah[a.id][i] || 0))
        delete d.ah[a.id]
      }
    }
    b.kwh = (b.kwh || 0) + (a.kwh || 0)
    this.sigs = this.sigs.filter(x => x !== a)
    for (const k of [
      this.meter,
      this.meterRun,
      this.running,
      this.activeStages,
      this.lastOffAt,
    ]) delete k[a.id]
    try {
      if (evIds.length) {
        this.learn(evIds, b.name, null, { sigId: b.id })
      } // rebuilds its runs: a step inside one of them becomes a stage
    } finally {
      this.changed()
      this.emit('sigs')
    }
    return b
  },
}
