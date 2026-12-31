// Whole-house steps that aren't one clean jump: a compressor's surge and its smaller switch-off, a slow switch-on, neighbours in size.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { it } from 'vitest'

import { longestRun } from './engine-util.js'
import { Engine } from './engine.js'

function mk() {
  return new Engine({
    file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hs-')), 'state.json'),
    log: {
      info() {},
      warn() {},
      error() {},
      debug() {},
    },
  })
}
function run(e, t0, secs, load, list) {
  for (let i = 0; i < secs; i++) {
    const t = t0 + i * 1000
    if (list && i % 3 === 0) {
      e.setSource('shelly', list(i), t)
    }
    e.processSample(t, 300 + load(i) + (i % 3) - 1)
  }
  return t0 + secs * 1000
}
function known(e, name, watts, more = {}) {
  return Object.assign(e.newSig(name), { watts, baseW: watts, ...more })
}
// a freezer: a surge, 205 W, easing to 150 W
function freezer(i) {
  return i < 1
    ? 1100
    : 150 + 55 * Math.exp(-i / 60)
}

it('a microwave that takes a few seconds to come up is one switch-on, not two smaller things', () => {
  const e = mk()
  const m = known(e, 'Microwave', 930)
  const other = known(e, 'Hair dryer', 590)
  let t = run(e, Date.now() - 3600e3, 60, () => 0)
  t = run(e, t, 40, i => i < 4
    ? 340
    : 930)
  assert.ok(e.running[m.id])
  assert.ok(!e.running[other.id])
  run(e, t, 60, () => 0)
  assert.equal(m.runs, 1)
  assert.equal(e.events.length, 2)
  assert.ok(Math.abs(e.events[1].d - 930) < 15)
})

it('two things switched on some seconds apart stay two', () => {
  const e = mk()
  const a = known(e, 'Hair dryer', 590)
  const b = known(e, 'Lamp', 100)
  const t = run(e, Date.now() - 3600e3, 60, () => 0)
  run(e, t, 40, i => i < 5
    ? 590
    : 690)
  assert.ok(e.running[a.id] && e.running[b.id])
})

it('a start surge that lasts some seconds is one step, the size of what is left', () => {
  const e = mk()
  const vacuum = known(e, 'Vacuum cleaner', 1100)
  const t = run(e, Date.now() - 3600e3, 60, () => 0)
  run(e, t, 40, i => i < 5
    ? 1100
    : 200)
  assert.ok(!e.running[vacuum.id])
  assert.equal(vacuum.runs || 0, 0)
  assert.equal(e.events.length, 1)
  assert.ok(Math.abs(e.events[0].d - 200) < 15)
  assert.ok(e.events[0].spike > 5)
})

it('a freezer draws less by the end of a run: its switch-off is its own, not the TV\'s', () => {
  const e = mk()
  const f = known(e, 'Freezer', 200)
  const tv = known(e, 'TV', 131)
  let t = run(e, Date.now() - 24 * 3600e3, 60, () => 0)
  for (let k = 0; k < 8; k++) {
    t = run(e, t, 600, freezer)
    t = run(e, t, 900, () => 0)
  }
  assert.ok(Math.abs(f.offW - 150) < 10, `${f.offW}`)
  // now while the TV is on too
  t = run(e, t, 120, () => 131)
  assert.ok(e.running[tv.id])
  t = run(e, t, 600, i => 131 + freezer(i))
  assert.ok(e.running[f.id])
  const before = f.kwh
  t = run(e, t, 120, () => 131)
  assert.ok(!e.running[f.id])
  assert.ok(e.running[tv.id])
  // and its energy goes by what it eases to
  run(e, t, 600, i => 131 + freezer(i))
  const used = (f.kwh - before) * 1000 // Wh; 600 s of it is 26
  assert.ok(used > 22 && used < 30, `${used}`)
})

it('a fridge on a plug that starts with a surge is not counted as the freezer too', () => {
  const e = mk()
  const w = i => i < 3
    ? 700
    : 130
  const list = on => i => [
    {
      id: 'shrpc:plug1:0',
      name: 'Fridge',
      type: 'Outlet',
      on: true,
      values: {
        Watts: on
          ? w(i)
          : 1,
      },
      protocol: 'shelly',
    },
  ]
  let t = run(e, Date.now() - 6 * 3600e3, 60, () => 1, list(false))
  const fridge = e.track('shrpc:plug1:0')
  const other = known(e, 'Freezer', 140)
  for (let k = 0; k < 3; k++) {
    t = run(e, t, 300, w, list(true))
    assert.ok(!e.running[other.id])
    t = run(e, t, 300, () => 1, list(false))
  }
  assert.ok(e.events.some(x => x.sig === fridge.id && x.metered))
  assert.equal(other.runs || 0, 0)
  assert.ok(other.kwh < 0.001)
})

it('an appliance with a neighbour in size keeps its own size', () => {
  const e = mk()
  const cooktop = known(e, 'Cooktop', 870)
  known(e, 'Coffee maker', 930)
  for (let k = 0; k < 50; k++) {
    e.refineWatts(cooktop, 780) // the few steps far enough from the coffee maker
  }
  assert.equal(cooktop.watts, 870)
})

it('a toaster\'s own runs say how long it can be on', () => {
  assert.equal(longestRun({ name: 'Toaster' }), 1200)
  assert.equal(longestRun({
    name: 'Toaster',
    recentRuns: Array.from({ length: 10 }).fill(120),
  }), 360)
  assert.equal(longestRun({
    name: 'Kettle',
    recentRuns: Array.from({ length: 10 }).fill(60),
  }), 240)
  assert.equal(longestRun({
    name: 'TV',
    recentRuns: Array.from({ length: 10 }).fill(120),
  }), null)
})
