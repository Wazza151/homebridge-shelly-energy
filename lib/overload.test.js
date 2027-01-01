// "Too much on at once": the limit, the wait and the way back.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { it } from 'vitest'

import { Engine } from './engine.js'
import { importBackup } from './import.js'
import { cleanOver, overNow, overStep } from './overload.js'

const quiet = {
  info() {},
  warn() {},
  error() {},
  debug() {},
}
function mk() {
  return new Engine({
    file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'over-')), 's.json'),
    log: quiet,
  })
}
// [seconds, watts] steps, a reading a second
function run(steps, limit = 7) {
  let q = null
  let t = 1e12
  const on = []
  for (const [s, w] of steps) {
    for (let i = 0; i < s; i++) {
      q = overStep(q, w, limit, t += 1000)
      on.push(q.on)
    }
  }
  return {
    q,
    on,
    t,
    first: on.indexOf(true) + 1,
  }
}

it('the limit as typed', () => {
  assert.deepEqual([7.25, '8', 0, -1, 0.2, 'x', null, 5000].map(cleanOver), [7.3, 8, 0, 0, 0, 0, 0, 100])
})

it('a kettle starting isn\'t an overload, and a steady one is', () => {
  assert.equal(run([
    [60, 5500],
    [5, 9000],
    [60, 6900],
    [20, 7500],
    [60, 3000],
  ]).first, 0, 'short bursts')
  const r = run([
    [60, 5500],
    [60, 7600],
  ])
  assert.equal(r.first, 91, 'after 30 seconds')
  assert.equal(r.q.top, 7600)
})

it('doesn\'t flicker around the limit, and ends once it\'s well under it', () => {
  const r = run([
    [40, 7500],
    [10, 6900],
    [10, 7100],
    [60, 6800],
    [10, 6000],
    [5, 7100],
  ])
  assert.equal(r.q.on, true)
  const end = run([
    [40, 7500],
    [40, 6000],
  ])
  assert.equal(end.q.on, false)
  assert.equal(end.on.lastIndexOf(true) + 1, 70)
})

it('readings that stopped say nothing', () => {
  const r = run([
    [40, 7500],
  ])
  assert.equal(overNow(r.q, r.t + 59e3), true)
  assert.equal(overNow(r.q, r.t + 61e3), false)
  // above it before and after ten minutes without readings: the wait starts again
  const a = overStep(overStep(null, 8000, 7, 1e12), 8000, 7, 1e12 + 600e3)
  assert.equal(a.on, false)
  assert.equal(overNow(null, 1), false)
})

it('off unless a limit is set; says so once; kept by a restart and a backup', () => {
  const e = mk()
  let said = 0
  e.on('over', ({ on }) => (said += on ? 1 : 0))
  let t = Date.now() - 300e3
  const feed = (s, w) => {
    for (let i = 0; i < s; i++) e.processSample(t += 1000, w)
  }
  assert.equal(e.settings.overKw, 0)
  feed(60, 9000)
  assert.equal(e.overNow(t), false)
  e.setSettings({ overKw: 7 })
  assert.equal(e.settings.features.alerts, true, 'Alerts is switched on with it')
  feed(60, 9000)
  assert.equal(e.overNow(t), true)
  assert.equal(said, 1)
  feed(60, 1000)
  assert.equal(e.overNow(t), false)
  e.save()
  assert.equal(new Engine({ file: e.file, log: quiet }).settings.overKw, 7)
  const other = mk()
  importBackup(other, JSON.parse(fs.readFileSync(e.file, 'utf8')))
  assert.equal(other.settings.overKw, 7)
})
