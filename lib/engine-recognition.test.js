// Checks carried over from the original author's tests, for what was added after 1.7.6.

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { it } from 'vitest'

import { dayKey, Engine } from './engine.js'

const quiet = {
  info() {},
  warn() {},
  error() {},
  debug() {},
}
function mk() {
  return new Engine({
    file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'he-')), 'state.json'),
    log: quiet,
  })
}
let rnd = 7
const noise = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647 - 0.5) * 6

function perClamp(e, t0, secs, load) {
  for (let i = 0; i < secs; i++) {
    const v = load(i)
    if (typeof v === 'number') {
      e.processSample(t0 + i * 1000, v)
    } else {
      e.processSample(t0 + i * 1000, v.a + v.b, null, null, { 'em1:0': v.a, 'em1:1': v.b })
    }
  }
  return t0 + secs * 1000
}
const steps = e => e.events.map(x => x.d).reverse()

it('a second switch 2 to 10 seconds after the first is found, not lost', () => {
  for (const gap of [2, 3, 4, 5, 6, 8, 10]) {
    const e = mk()
    perClamp(e, Date.now() - 200e3, 100, i => 200 + (i >= 30
      ? 2000
      : 0) + (i >= 30 + gap
      ? 500
      : 0))
    assert.deepEqual(steps(e), [2000, 500], `gap ${gap}`)
    const off = mk()
    perClamp(off, Date.now() - 200e3, 100, i => 2700 - (i >= 30
      ? 2000
      : 0) - (i >= 30 + gap
      ? 500
      : 0))
    assert.deepEqual(steps(off), [-2000, -500], `off, gap ${gap}`)
  }
})

it('a start surge that settles after a moment is one step, not a switch-on and a switch-off', () => {
  const e = mk()
  perClamp(e, Date.now() - 200e3, 100, i => 200 + (i < 30
    ? 0
    : i < 32
      ? 2400
      : 900))
  assert.ok(steps(e).every(d => d > 0), String(steps(e)))
})

it('a named appliance\'s watts follow it slowly, and only so far', () => {
  const e = mk()
  let t = Date.now() - 9 * 3600e3
  const runs = (w, k) => {
    for (let i = 0; i < k; i++) {
      t = perClamp(e, t, 40, () => 300)
      t = perClamp(e, t, 40, () => 300 + w)
    }
    t = perClamp(e, t, 40, () => 300)
  }
  runs(1000, 3)
  const s = e.learn(e.events.map(x => x.id), 'Heater')
  runs(1060, 15)
  assert.ok(s.watts > 1025 && s.watts <= 1061, String(s.watts))
  for (let w = 1120; w <= 1600; w += 60) runs(w, 12)
  assert.ok(s.watts <= 1200.5, `held within 20%: ${s.watts}`)
})

it('a switch-off that two pairs explain about equally is left unclaimed', () => {
  const e = mk()
  const mkSig = (name, w) => Object.assign(e.newSig(name), { watts: w })
  const a = mkSig('A', 600)
  const b = mkSig('B', 1400)
  const c = mkSig('C', 900)
  const d = mkSig('D', 1110)
  for (const s of [a, b, c, d]) e.running[s.id] = Date.now() - 1000
  assert.equal(e.matchPair(2005), null, 'A+B = 2000 and C+D = 2010')
  delete e.running[c.id]
  assert.deepEqual(e.matchPair(2005).map(s => s.name), ['A', 'B'])
})

it('an appliance keeps its signature after its old steps have gone, across a restart', () => {
  const e = mk()
  const s = Object.assign(e.newSig('Pump'), { watts: 800 })
  for (let i = 0; i < 4; i++) {
    e.events.unshift({
      id: `p${i}`,
      t: Date.now() - i * 1000,
      d: 800,
      dir: 'on',
      sig: s.id,
      pf: 0.7,
      spike: 1.8,
      ch: 'em1:1',
    })
  }
  e.changed()
  assert.equal(e.signatureOf(s).pf, 0.7)
  e.events = []
  e.changed()
  e.save()
  const again = new Engine({ file: e.file, log: quiet })
  const p = again.sigs[0]
  assert.deepEqual(again.signatureOf(p), {
    pf: 0.7,
    spike: 1.8,
    n: 0,
    kind: 'm',
    ch: 'em1:1',
  })
  assert.equal(again.matchSig(800, false, { pf: 1, spike: 1 }), null, 'a heater-like step still isn\'t the pump')
})

it('the same size on two clamps: two appliances, told apart by circuit', () => {
  const e = mk()
  let t = Date.now() - 9 * 3600e3
  const use = (k, times) => {
    for (let i = 0; i < times; i++) {
      t = perClamp(e, t, 40, () => ({ a: 200, b: 100 }))
      t = perClamp(e, t, 40, () => ({ a: 200 + (k === 'a'
        ? 1000
        : 0), b: 100 + (k === 'b'
        ? 1000
        : 0) }))
    }
    t = perClamp(e, t, 40, () => ({ a: 200, b: 100 }))
  }
  use('a', 3)
  use('b', 3)
  const groups = e.patterns()
  assert.deepEqual(groups.map(g => g.ch).sort(), ['em1:0', 'em1:1'])
  const one = e.nameCluster(groups.find(g => g.ch === 'em1:0').key, 'Kitchen heater')
  const two = e.nameCluster(e.patterns().find(g => g.ch === 'em1:1').key, 'Garage heater')
  assert.equal(e.signatureOf(one).ch, 'em1:0')
  assert.equal(e.signatureOf(two).ch, 'em1:1')
  use('b', 1)
  assert.equal(e.events[0].sig, two.id)
  use('a', 1)
  assert.equal(e.events[0].sig, one.id)
  e.setSettings({
    em: { host: '192.168.1.50', channel: 'sum' },
  })
  assert.ok(e.events.every(x => !x.ch) && !e.signatureOf(one).ch, 'another meter: circuits are forgotten')
})

it('a switch-off 3 seconds or more after a switch-on is found; a start surge still isn\'t a switch-off', () => {
  for (const len of [3, 4, 5, 6, 8]) {
    const e = mk()
    perClamp(e, Date.now() - 200e3, 100, i => 300 + (i >= 30 && i < 30 + len
      ? 2000
      : 0))
    assert.deepEqual(steps(e), [2000, -2000], `on for ${len}s`)
  }
  for (const surge of [1, 2, 3]) { // longer surges read as a real drop, as before
    const e = mk()
    perClamp(e, Date.now() - 200e3, 100, i => (i < 30
      ? 300
      : i < 30 + surge
        ? 2700
        : 1100))
    assert.ok(steps(e).every(d => d > 0), `surge ${surge}s: ${steps(e)}`)
  }
})

it('noise and a wandering load don\'t turn into many more steps', () => {
  const count = (f) => {
    const e = mk()
    perClamp(e, Date.now() - 4000e3, 3000, f)
    return e.events.length
  }
  assert.ok(count(() => 500 + noise()) <= 1)
  assert.ok(count(i => 1500 + 300 * Math.sin(i / 9) + noise() * 6) <= 320, 'an inverter\'s wander')
})

it('"Was this right?": a wrong guess moves the run and its energy, and that size isn\'t guessed again', () => {
  const e2 = mk()
  let t = Date.now() - 2 * 3600e3
  const k = Object.assign(e2.newSig('Kettle'), { watts: 2000 })
  const other = Object.assign(e2.newSig('Heater'), { watts: 900 })
  t = perClamp(e2, t, 60, () => 300)
  t = perClamp(e2, t, 600, () => 2200)
  perClamp(e2, t, 60, () => 300)
  const ev = e2.recentSwitches()[1]
  assert.equal(ev.sig, k.id)
  assert.equal(k.runs, 1)
  const kwh = id => Object.values(e2.energy).reduce((x, d) => x + (d.apps[id] || 0), 0)
  const before = kwh(k.id)
  assert.ok(before > 0.2)
  e2.answerStep(ev.id, other.id)
  assert.equal(k.runs, 0)
  assert.equal(other.runs, 1)
  assert.ok(kwh(k.id) < 0.02, String(kwh(k.id)))
  assert.ok(kwh(other.id) > 0.2)
  assert.deepEqual(k.notW, [1900])
  assert.equal(e2.matchSig(1900, false), null, 'not the kettle again at that size')
  assert.equal(e2.matchSig(2000, false), k, 'still the kettle at its own size')
  assert.throws(() => e2.answerStep('nope', null), /isn't in the list/)
})

it('a circuit can be forgotten and is learned again', () => {
  const e = mk()
  const s = Object.assign(e.newSig('Pump'), {
    watts: 800,
    signature: {
      pf: null,
      spike: null,
      kind: null,
      ch: 'em1:1',
    },
  })
  assert.equal(e.view().sigs[0].circuit, 'em1:1')
  e.forgetCircuit(s.id)
  assert.equal(e.view().sigs[0].circuit, null)
})

it('the Energy report: each period\'s bars add up, and compares with the period before up to the same time of day', () => {
  const e = mk()
  const s = Object.assign(e.newSig('Dryer'), { watts: 2000 })
  const now = new Date(2026, 11, 27, 12, 0).getTime()
  const day = (i) => {
    const d = new Date(now)
    d.setDate(d.getDate() - i)
    return dayKey(d.getTime())
  }
  for (let i = 0; i < 800; i++) {
    const h = Array.from({ length: 24 }).fill(i === 0
      ? 0
      : 1)
    if (i === 0) {
      h.fill(1, 0, 12)
    }
    const dry = i < 7
      ? 3
      : 1
    e.energy[day(i)] = {
      total: h.reduce((a, b) => a + b, 0),
      h,
      apps: { [s.id]: dry },
      other: h.reduce((a, b) => a + b, 0) - dry,
      base: i < 7
        ? 150
        : 100,
    }
  }
  for (const [days, bars] of [
    [1, 13],
    [7, 7],
    [30, 27],
    [182, 6],
    [365, 12],
  ]) {
    const r = e.report(days, now)
    assert.equal(r.bars.length, bars, `${days}`)
    assert.ok(Math.abs(r.bars.reduce((a, b) => a + b.kwh, 0) - r.total.kwh) < 1e-6, `${days} adds up`)
    assert.ok(r.prev, `${days} has an earlier period`)
  }
  assert.equal(e.report(1, now).prev.total.kwh, 12, 'yesterday up to noon, not the whole day')
  const w = e.report(7, now)
  assert.equal(w.total.kwh, 156)
  assert.equal(w.prev.total.kwh, 156)
  assert.equal(w.base, 150)
  assert.equal(w.prevBase, 100)
  assert.equal(w.rows[0].kwh, 21)
  const since = new Date(2026, 11, 25, 9, 0).getTime()
  assert.deepEqual(e.report(7, now, since).bars.map(b => b.before), [
    true,
    true,
    true,
    true,
    false,
    false,
    false,
  ])
  assert.deepEqual(e.report(365, now, since).bars.map(b => b.before).filter(Boolean).length, 11)
  assert.equal(mk().report(7, now).prev, null, 'nothing earlier: no comparison')
})

it('a heater easing down as it warms up is one switch-on, not two', () => {
  const e = mk()
  const warm = [
    1818,
    2238,
    2238,
    2205,
    2176,
    2167,
    2162,
    2160,
    2157,
  ]
  perClamp(e, Date.now() - 200e3, 100, i => 155 + (i < 30
    ? 0
    : (warm[i - 30] ?? 2157) - 155))
  assert.equal(steps(e).filter(d => d > 1500).length, 1)
})

it('a guess that two came on together, taken back, leaves the step free for the appliance it was', () => {
  const e = mk()
  let t = perClamp(e, Date.now() - 4 * 3600e3, 60, () => 300)
  const iron = e.newSig('Iron', { watts: 1500 })
  const jug = e.newSig('Kettle', { watts: 1100 })
  t = perClamp(e, t, 60, () => 2900)
  assert.ok(e.running[iron.id] && e.running[jug.id], 'guessed as both')
  perClamp(e, t, 25 * 60, () => 2900) // longer than a kettle can be on
  assert.deepEqual(Object.keys(e.running), [])
  const ev = e.events.find(x => x.d > 2000)
  assert.equal(ev.sig, null)
  assert.ok(!('also' in ev))
})

it('the size of a known cycle\'s heater is never guessed to be two other things', () => {
  const e = mk()
  const t = perClamp(e, Date.now() - 3600e3, 60, () => 300)
  e.newSig('Iron', { watts: 1500 })
  e.newSig('Cooktop', { watts: 1100 })
  e.newSig('Dishwasher', {
    profile: {
      parts: [],
      span: 2400,
      gap: 300,
      main: {
        lo: 2590,
        hi: 2610,
        wh: 1100,
        span: 2300,
        gap: 700,
        before: 0,
        after: 0,
        small: 0,
      },
    },
  })
  perClamp(e, t, 60, () => 2900)
  assert.deepEqual(Object.keys(e.running), [])
  assert.equal(e.events[0].sig, null)
})

it('a run far shorter than its own goes back to Other; a heater left on is still that heater', () => {
  const e = mk()
  let t = perClamp(e, Date.now() - 8 * 3600e3, 60, () => 300)
  const cycle = (on, off = 300) => {
    t = perClamp(e, t, on, () => 1300)
    t = perClamp(e, t, off, () => 300)
  }
  for (let i = 0; i < 6; i++) cycle(600)
  const s = e.learn(e.events.map(x => x.id), 'Heater')
  const runs = s.runs
  cycle(20)
  assert.equal(s.runs, runs, 'not one of its runs')
  assert.equal(e.events[0].sig, null)
  cycle(3 * 3600)
  assert.equal(s.runs, runs + 1)
  assert.equal(e.events[0].sig, s.id)
})

it('two that go off together both stop, when something unnamed of that size has been on and off before', () => {
  const e = mk()
  let t = perClamp(e, Date.now() - 6 * 3600e3, 60, () => 300)
  t = perClamp(e, t, 600, () => 510) // something nobody has named
  t = perClamp(e, t, 600, () => 300)
  const tv = e.newSig('TV', { watts: 150 })
  const bar = e.newSig('Soundbar', { watts: 60 })
  t = perClamp(e, t, 60, () => 450)
  t = perClamp(e, t, 1800, () => 510)
  assert.ok(e.running[tv.id] && e.running[bar.id])
  t = perClamp(e, t, 60, () => 300)
  assert.deepEqual(Object.keys(e.running), [])
  assert.equal(e.events[0].sig && e.events[0].also && true, true)
  // and while an unnamed one of that size is still on, its switch-off isn't theirs
  t = perClamp(e, t, 60, () => 450)
  t = perClamp(e, t, 60, () => 510)
  t = perClamp(e, t, 60, () => 720)
  perClamp(e, t, 60, () => 510)
  assert.ok(e.running[tv.id] && e.running[bar.id], 'the unnamed one went off, not these')
})

it('one cup in the kettle is still the kettle, however long most boils take; a toaster and a microwave too', () => {
  for (const name of [
    'Kettle',
    'Toaster',
    'Microwave',
    'Wasserkocher',
  ]) {
    const e = mk()
    let t = perClamp(e, Date.now() - 4 * 3600e3, 60, () => 300)
    const boil = (on) => {
      t = perClamp(e, t, on, () => 2300)
      t = perClamp(e, t, 300, () => 300)
    }
    for (let i = 0; i < 6; i++) boil(200)
    const s = e.learn(e.events.map(x => x.id), name)
    const runs = s.runs
    boil(60)
    assert.equal(s.runs, runs + 1, name)
    assert.deepEqual(e.events.slice(0, 2).map(x => x.sig), [s.id, s.id])
  }
})

it('two known appliances that come on seconds apart aren\'t joined into a cycle\'s heater of that size', () => {
  const e = mk()
  let t = perClamp(e, Date.now() - 3600e3, 60, () => 300)
  const heater = e.newSig('Heater', { watts: 1200 })
  const kettle = e.newSig('Kettle', { watts: 800 })
  e.newSig('Dishwasher', {
    profile: {
      parts: [],
      span: 2400,
      gap: 300,
      main: {
        lo: 1990,
        hi: 2010,
        wh: 900,
        span: 2300,
        gap: 700,
        before: 0,
        after: 0,
        small: 0,
      },
    },
  })
  t = perClamp(e, t, 4, () => 1500)
  t = perClamp(e, t, 60, () => 2300)
  assert.ok(e.running[heater.id] && e.running[kettle.id])
  assert.deepEqual(steps(e).filter(d => d > 0).sort((a, b) => a - b), [800, 1200])
  perClamp(e, t, 60, () => 1500)
  assert.deepEqual(Object.keys(e.running), [heater.id])
})

it('a cycle\'s heater that comes up in two steps is still one, when only one of them looks like something known', () => {
  const e = mk()
  const t = perClamp(e, Date.now() - 3600e3, 60, () => 300)
  e.newSig('Heater', { watts: 1200 })
  e.newSig('Dishwasher', {
    profile: {
      parts: [],
      span: 2400,
      gap: 300,
      main: {
        lo: 1990,
        hi: 2010,
        wh: 900,
        span: 2300,
        gap: 700,
        before: 0,
        after: 0,
        small: 0,
      },
    },
  })
  const t2 = perClamp(e, t, 4, () => 1500)
  perClamp(e, t2, 60, () => 2300)
  assert.deepEqual(Object.keys(e.running), [])
  assert.deepEqual(steps(e).filter(d => d > 0), [2000])
})
