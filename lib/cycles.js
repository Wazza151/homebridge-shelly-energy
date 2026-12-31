// Cycles (programmes) of an appliance measured by its own plug: a dishwasher's Eco and Quick, a washing machine's Cotton and
// Synthetics. Each finished run keeps its power pattern minute by minute; runs with a similar length and pattern are one cycle.
// While a run is going, its pattern so far is compared with each cycle's usual pattern, and the closest gives the time left.
//
// On the appliance (saved): cycles: [{ id, t, dur, kwh, prog, prof: [W per minute, null where unknown] }] (the newest 40),
//                           progs:  [{ id, name }] (at most 12; the figures come from their runs).
import { median, uid } from './engine-util.js'

const MAX_RUNS = 40
const MAX_PROGS = 12
const PER_PROG = 10
const MAX_MIN = 360
const MIN_SECS = 300
const SAME_LEN = [0.8, 1.25]
const SAME_SHAPE = 0.4 // a finished run joins a cycle within these
const REFS = 5 // newest runs of a cycle a run is compared with
const PAUSE_KEEP = 5 // min of a pause that count: the rest may be longer or shorter another day
const STRETCH = 0.12 // how much longer or shorter the stages may be, as a share of the run
const STEP_COST = 0.1
const AGREE_MIN = 6 // min the runs it's like may differ in how long is left, or this share of the whole run
const AGREE = 0.12
const MOST = 0.7 // and this share of them have to
const SEEN = 2 // a cycle's usual length counts once it has run this often
const HEATS = 400 // W, averaged over a minute: a heater was on in it
const LAST = 3 // min: no more than this after a pause is only the end of the programme
const ENDS = 0.08 // a run with no more than this share of its cycle to go, and no pause to come, is over when it goes quiet
const PAUSE_SLACK = 0.1 // how far, as a share of the run so far, a cycle's pause may come earlier or later than usual

/** Minute buckets ({ sums, ns }) -> watts per minute for the first `mins` minutes; null where nothing was read. */
function profile(b, mins) {
  const out = []
  for (let i = 0; i < Math.min(mins, MAX_MIN); i++) {
    out.push(b?.ns?.[i]
      ? Math.round(b.sums[i] / b.ns[i])
      : null)
  }
  return out
}
const kwhOf = prof => prof.reduce((a, w) => a + (w || 0), 0) / 60 / 1000

/**
 * A pattern without the length of its pauses: a machine often waits longer one day than the next. Quiet stretches (under `quiet` W)
 * are kept to their first PAUSE_KEEP minutes. Returns the watts and, for each, the minute it was.
 */
export function compact(prof, quiet) {
  const w = []
  const at = []
  let still = 0
  prof.forEach((x, i) => {
    still = x != null && x < quiet
      ? still + 1
      : 0
    if (x != null && still <= PAUSE_KEEP) {
      w.push(x)
      at.push(i)
    }
  })
  return { w, at }
}

/**
 * How far apart two patterns (from compact) are when their stages may be a little longer or shorter than each other's: the average
 * difference along the best way of lining them up, as a share of the second's average draw (0 = the same). whole: from start to end;
 * otherwise `a` is a run so far, lined up with the start of `b`. Returns { d, j } (j: where in `b` the end of `a` falls), or null.
 */
export function align(a, b, whole = true) {
  const n = a.length
  const m = b.length
  const band = Math.max(3, Math.ceil(Math.min(n, m) * STRETCH))
  if (!n || !m || n - m > band || (whole && m - n > band)) {
    return null
  }
  const step = Math.max(30, a.reduce((x, y) => x + y, 0) / n) * STEP_COST // stretching costs a little, so the straight way wins when it's as good
  let prev = new Float64Array(m + 1).fill(Infinity)
  prev[0] = 0
  for (let i = 1; i <= n; i++) {
    const cur = new Float64Array(m + 1).fill(Infinity)
    for (let j = Math.max(1, i - band); j <= Math.min(m, i + band); j++) {
      cur[j] = Math.abs(a[i - 1] - b[j - 1]) + Math.min(prev[j - 1], prev[j] + step, cur[j - 1] + step)
    }
    prev = cur
  }
  // measured against what the second drew as far as they were lined up, not what it draws later
  let sum = 0
  let best = null
  for (let j = 1; j <= m; j++) {
    sum += b[j - 1]
    if (Number.isFinite(prev[j]) && (!whole || j === m)) {
      const d = prev[j] / n / Math.max(30, sum / j)
      if (!best || d < best.d) {
        best = { d, j: j - 1 }
      }
    }
  }
  return best
}

const quietOf = s => s.learn?.runW ?? 5
const newest = (s, p) => (s.cycles || []).filter(c => c.prog === p.id).slice(-REFS)

/** Each cycle's figures from its newest runs: usual length (s), energy (kWh), pattern, runs seen. */
export function progStats(s) {
  return (s.progs || [])
    .map((p) => {
      const runs = (s.cycles || []).filter(c => c.prog === p.id).slice(-PER_PROG)
      if (!runs.length) {
        return null
      }
      const dur = median(runs.map(c => c.dur))
      const mins = Math.ceil(dur / 60)
      const prof = Array.from({
        length: Math.min(mins, MAX_MIN),
      }, (_, i) => {
        const v = runs.map(c => c.prof[i]).filter(x => x != null)
        return v.length
          ? median(v)
          : null
      })
      return {
        id: p.id,
        name: p.name,
        dur: Math.round(dur),
        kwh: Math.round(median(runs.map(c => c.kwh)) * 1000) / 1000,
        n: runs.length,
        prof,
      }
    })
    .filter(Boolean)
}

/** A finished run: kept, and put in the cycle it matches, or a new one. Returns { cycle, prog, isNew }. */
export function addRun(s, { t, dur, buckets }) {
  if (!(dur >= MIN_SECS)) {
    return null
  }
  const prof = profile(buckets, Math.ceil(dur / 60))
  if (prof.filter(x => x != null).length < prof.length * 0.6) {
    return null
  } // mostly unread (a restart mid-run): not a pattern to learn
  const quiet = quietOf(s)
  const own = compact(prof, quiet)
  let best = null
  for (const p of s.progs || []) {
    const ds = newest(s, p).map((c) => {
      const ref = compact(c.prof, quiet)
      const len = own.w.length / ref.w.length
      return len < SAME_LEN[0] || len > SAME_LEN[1]
        ? null
        : align(own.w, ref.w)?.d
    }).filter(d => d != null)
    const d = ds.length
      ? median(ds)
      : null
    if (d != null && d <= SAME_SHAPE && (!best || d < best.d)) {
      best = { p, d }
    }
  }
  s.progs ??= []
  s.cycles ??= []
  let prog = best && s.progs.find(p => p.id === best.p.id)
  let isNew = false
  if (!prog) {
    isNew = true
    const used = new Set(s.progs.map(p => p.name))
    let k = 1
    while (used.has(`Cycle ${k}`)) k++
    prog = {
      id: uid(),
      name: `Cycle ${k}`,
    }
    s.progs.push(prog)
  }
  const cycle = {
    id: uid(),
    t,
    dur: Math.round(dur),
    kwh: Math.round(kwhOf(prof) * 1000) / 1000,
    prog: prog.id,
    prof,
  }
  s.cycles.push(cycle)
  if (s.cycles.length > MAX_RUNS) {
    s.cycles.splice(0, s.cycles.length - MAX_RUNS)
  }
  // at most 12 cycles: the one least used (oldest first) makes room
  while (s.progs.length > MAX_PROGS) {
    const count = id => s.cycles.filter(c => c.prog === id).length
    const drop = s.progs.filter(p => p.id !== prog.id).sort((a, b) => count(a.id) - count(b.id))[0]
    s.progs = s.progs.filter(p => p !== drop)
    s.cycles = s.cycles.filter(c => c.prog !== drop.id)
  }
  s.progs = s.progs.filter(p => s.cycles.some(c => c.prog === p.id)) // a cycle whose runs have all aged out
  return { cycle, prog, isNew }
}
/** Undo addRun (a run that turned out to be a pause inside a longer one). */
export function removeRun(s, cycleId) {
  if (!cycleId || !s.cycles) {
    return
  }
  s.cycles = s.cycles.filter(c => c.id !== cycleId)
  s.progs = (s.progs || []).filter(p => s.cycles.some(c => c.prog === p.id))
}

/** A run so far, lined up with the newest runs of each cycle: [{ p, d, refs: [{ c, at, left }] }], at and left in minutes. */
function lineUp(s, buckets, sec) {
  const quiet = quietOf(s)
  const mins = Math.floor(sec / 60)
  const so = compact(profile(buckets, mins), quiet)
  if (so.w.length < 3) {
    return []
  }
  const last = so.at.at(-1)
  const waited = Math.max(0, mins - 1 - last) // minutes of the present pause that were left out
  return progStats(s).map((p) => {
    const refs = newest(s, p).map((c) => {
      const ref = compact(c.prof, quiet)
      const got = align(so.w, ref.w, false)
      if (!got) {
        return null
      }
      const at = ref.at[got.j]
      const next = ref.at[got.j + 1] ?? c.prof.length
      return {
        c,
        d: got.d,
        at,
        left: Math.max(c.prof.length - next, c.prof.length - 1 - at - waited),
      }
    }).filter(Boolean)
    return refs.length && {
      p,
      d: median(refs.map(x => x.d)),
      refs,
    }
  }).filter(x => x && x.d <= SAME_SHAPE)
}

/**
 * How long a quiet spell that began `quietSec` into a run may still last (s), from the learned cycles that have a pause there and
 * go on after it; 0 if none has. So a long soak isn't taken for the end, while the appliance's other cycles still finish promptly.
 */
export function pauseAhead(s, buckets, quietSec, runW) {
  const mins = Math.floor(quietSec / 60)
  const own = profile(buckets, mins)
  // has this run just had a pause about as long as that one? Then that's the one
  const had = (len, slack) => {
    let n = 0
    for (let i = Math.max(0, mins - slack - len); i < mins; i++) {
      n = own[i] != null && own[i] < runW
        ? n + 1
        : 0
      if (n >= Math.max(2, len * 0.7)) {
        return true
      }
    }
    return false
  }
  let longest = 0
  for (const { p, refs } of lineUp(s, buckets, quietSec)) {
    if (p.n < SEEN) {
      continue
    }
    for (const { c: { prof }, at } of refs) {
      const slack = Math.max(2, Math.ceil(at * PAUSE_SLACK))
      const low = i => prof[i] != null && prof[i] < runW
      // each quiet spell around here: a short one just before mustn't hide the long one
      for (let i = Math.max(0, at - slack); i <= at + slack && i < prof.length; i++) {
        if (!low(i)) {
          continue
        }
        const from = i
        while (i < prof.length && (prof[i] == null || low(i))) i++
        if (i > at + 1 && i < prof.length && !had(i - from, slack)) {
          const sec = (i - from) * 60
          // a pump-out that ends it comes about as long after each time: not there by then, it isn't coming
          longest = Math.max(longest, prof.length - i <= LAST
            ? sec * 1.15 + 180
            : sec * 1.5 + 120)
        } // still to come, and it goes on after it: a pause, not one it has had already nor the end
      }
    }
  }
  return longest
}

/** Is a run that went quiet `quietSec` in at the end of a cycle it's known to be in? Then there's no need to wait for long. */
export function atEnd(s, buckets, quietSec) {
  const m = matchRun(s, buckets, quietSec)
  return !!m?.known && m.dur - quietSec <= Math.max(120, m.dur * ENDS)
}

/**
 * Two finished runs that turned out to be the two parts of one: their patterns are put together, `restW` between them, and learned
 * as one run. A name you gave the first part's cycle goes along.
 */
export function joinRuns(s, a, b, restW) {
  const name = s.progs.find(p => p.id === a.prog)?.name
  const dur = (b.t - a.t) / 1000 + b.dur
  const second = Math.floor((b.t - a.t) / 60000)
  const sums = [...a.prof]
  while (sums.length < second) sums.push(restW)
  sums.length = second
  sums.push(...b.prof)
  removeRun(s, a.id)
  removeRun(s, b.id)
  const got = addRun(s, {
    t: a.t,
    dur,
    buckets: {
      sums,
      ns: sums.map(w => (w == null
        ? 0
        : 1)),
    },
  })
  if (got?.isNew && name && !/^Cycle \d+$/.test(name)) {
    got.prog.name = name
  }
  return got
}

/**
 * The cycle a run is most likely in, from its pattern so far (minute buckets) and how long it has been going. Early on (or when
 * patterns don't tell them apart) the one seen most often. dur: how long the run will take in all, from where it is in the cycle
 * now, so a longer pause than usual has already been allowed for.
 * Returns { id, name, dur, n, sure, known, heats } or null when it's like none of them. known: dur can be relied on (the cycle has run
 * more than once, this run follows its pattern, and its other runs, and any other cycles it could still be, say much the same).
 * heats: whether its heater usually comes on again from here to the end.
 */
export function matchRun(s, buckets, elapsedSec) {
  const P = progStats(s)
  if (!P.length) {
    return null
  }
  if (elapsedSec < 180) {
    const p = P.sort((a, b) => b.n - a.n)[0]
    return {
      id: p.id,
      name: p.name,
      dur: p.dur,
      n: p.n,
      sure: P.length === 1 && p.n >= SEEN,
      known: false,
    }
  }
  const fits = lineUp(s, buckets, elapsedSec).sort((a, b) => a.d - b.d || b.p.n - a.p.n)
  if (!fits.length) {
    return null
  } // a cycle not seen before
  // patterns too alike so far: the more usual of the close ones
  const close = fits.filter(x => x.d <= fits[0].d + 0.1)
  const { p, refs } = [...close].sort((a, b) => b.p.n - a.p.n || a.d - b.d)[0]
  const left = median(refs.map(x => x.left))
  const near = x => Math.abs(x - left) <= Math.max(AGREE_MIN, (elapsedSec / 60 + left) * AGREE)
  const said = close.flatMap(x => x.refs).map(x => near(x.left))
  return {
    id: p.id,
    name: p.name,
    dur: Math.round(elapsedSec + left * 60),
    n: p.n,
    sure: close.length === 1 && p.n >= SEEN,
    known: p.n >= SEEN && said.filter(Boolean).length >= said.length * MOST,
    heats: refs.filter(x => x.c.prof.slice(x.at + 1).some(w => w >= HEATS)).length > refs.length / 2,
  }
}
