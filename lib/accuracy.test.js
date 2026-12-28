// one appliance taken for another: the cases found by running a made-up household for three months

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, it, vi } from 'vitest'

import { longestRun, sameAsBase, tolOf } from './engine-util.js'
import { Engine } from './engine.js'
import { HapTiles } from './hap-tiles.js'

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
function home() {
  const e = mk()
  let t = Date.now() - 5 * 3600e3
  const run = (secs, w = 0) => {
    for (let i = 0; i < secs; i++, t += 1000) e.processSample(t, 300 + w)
  }
  run(30)
  return { e, run }
}
const kwh = (e, s) => Object.values(e.energy).reduce((a, d) => a + (d.apps[s.id] || 0), 0)

afterEach(() => vi.useRealTimers())

it('a TV beside the fridge isn\'t a second stage of it', () => {
  const { e, run } = home()
  const fridge = e.newSig('Fridge', {
    watts: 115,
    stages: [
      { id: 'x', watts: 116, count: 7 },
    ],
  })
  run(30, 115)
  assert.ok(e.running[fridge.id])
  run(30, 245)
  assert.ok(e.allocate(545).per[fridge.id] < 130, 'one fridge\'s worth, not two')
  assert.ok(sameAsBase(fridge, 130))
  assert.ok(!sameAsBase(fridge, 700))
})

it('a toaster left "on" is given back to Other, with nothing announced', () => {
  const { e, run } = home()
  const toaster = e.newSig('Toaster', { watts: 900 })
  const done = []
  e.on('finished', s => done.push(s.name))
  run(longestRun(toaster) + 60, 900)
  assert.ok(!e.running[toaster.id])
  assert.ok(kwh(e, toaster) < 0.001, String(kwh(e, toaster)))
  assert.deepEqual(done, [])
  assert.equal(toaster.runs, 0)
})

it('a heater\'s size is matched more closely than a motor\'s', () => {
  assert.equal(tolOf({ name: 'Kettle', watts: 2000 }), 160)
  assert.equal(tolOf({ name: 'Pool pump', watts: 2000 }), 300)
  const e = mk()
  e.newSig('Kettle', { watts: 2000 })
  assert.equal(e.matchSig(1800, false), null)
})

it('a variable load is never given far more than it was seen to draw', () => {
  const e = mk()
  const hp = e.newSig('Heat pump', { watts: 800, variable: true })
  e.running[hp.id] = Date.now()
  e.varBase[hp.id] = 300
  const a = e.allocate(5000)
  assert.equal(a.per[hp.id], 1600)
  assert.equal(a.other, 3400)
})

it('one "finished" alert for an element a thermostat switches on and off', () => {
  vi.useFakeTimers()
  const engine = {
    running: {},
    sigById: () => ({ name: 'Oven' }),
  }
  const said = []
  const tiles = new HapTiles({ api: {}, engine, log: quiet })
  tiles.pushAll = () => said.push(tiles.doneAt.size)
  tiles.finished('oven')
  vi.advanceTimersByTime(90e3)
  engine.running.oven = 1 // on again
  vi.advanceTimersByTime(5 * 60e3)
  assert.equal(tiles.doneAt.size, 0)
  delete engine.running.oven
  tiles.finished('oven')
  vi.advanceTimersByTime(5 * 60e3 + 10)
  assert.equal(tiles.doneAt.size, 1)
})
