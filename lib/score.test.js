// Checks carried over from the original author's tests, for what was added after 1.7.6.

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'

import { it } from 'vitest'

import { Recorder } from './recorder.js'
import { readRecording, score, scoreInThread } from './score.js'

const quiet = {
  info() {},
  warn() {},
  error() {},
  debug() {},
}
// stops a recording and waits until its file is complete, however long that takes
function finished(r) {
  const { out } = r.cur
  const closed = new Promise(resolve => out.once('close', resolve))
  r.stop()
  return closed
}

it('scoring: steps are named from the first half and the second half is checked against the measured device; clamps are recorded', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'he-rec-'))
  const r = new Recorder({ dir, log: quiet })
  r.start(24, { threshold: 40 })
  let t = Date.now() - 6 * 3600e3
  const dev = w => [
    {
      id: 'shrpc:k:0',
      name: 'Kettle plug',
      type: 'Outlet',
      on: w > 0,
      values: { Watts: w },
    },
  ]
  const step = (secs, w) => {
    for (let i = 0; i < secs; i++) {
      t += 1000
      r.sample(t, 300 + w, null, { 'em1:0': 100 + w, 'em1:1': 200, 'not a key': 1 })
      r.devices(dev(w), t)
    }
  }
  for (let k = 0; k < 8; k++) {
    step(100, 0)
    step(60, 2000)
  }
  step(100, 0)
  await finished(r)
  const file = r.list()[0].name
  const down = r.read(file)
  assert.deepEqual(readRecording(down).lines.find(x => x[0] === 'm')[4], { 'em1:0': 100, 'em1:1': 200 })
  const s = score(down)
  assert.ok(s.switches >= 7, JSON.stringify(s))
  assert.equal(s.right, s.switches, JSON.stringify(s))
  assert.equal(s.extra, 0)
})

it('the same check runs in its own thread, on a finished recording by its listed name only', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'he-rec-'))
  const r = new Recorder({ dir, log: quiet })
  r.start(24, { threshold: 40 })
  let t = Date.now() - 6 * 3600e3
  const dev = w => [
    {
      id: 'shrpc:k:0',
      name: 'Kettle plug',
      type: 'Outlet',
      on: w > 0,
      values: { Watts: w },
    },
  ]
  for (let k = 0; k < 8; k++) {
    for (const [secs, w] of [
      [100, 0],
      [60, 2000],
    ]) {
      for (let i = 0; i < secs; i++) {
        t += 1000
        r.sample(t, 300 + w)
        r.devices(dev(w), t)
      }
    }
  }
  await finished(r)
  assert.throws(() => r.path('../state.json'), /isn't one of/)
  const s = await scoreInThread(r.path(r.list()[0].name))
  assert.ok(s.switches >= 7 && s.right === s.switches, JSON.stringify(s))
})

it('a device that can\'t be told apart from another is listed as not learned, not left out', () => {
  const rows = [
    { v: 1, start: 0, threshold: 40 },
  ]
  let t = Date.now() - 6 * 3600e3
  const now = { Kettle: 0, Iron: 0, Lamp: 0 }
  const step = (secs, name, w) => {
    now[name] = w
    rows.push(['d', t, name, name, w > 0, w, 'Outlet'])
    for (let i = 0; i < secs; i++, t += 1000) {
      rows.push([
        'm',
        t,
        300 + now.Kettle + now.Iron,
        null,
      ])
    }
  }
  step(60, 'Lamp', 0) // never switches: nothing to say about it
  for (let k = 0; k < 8; k++) {
    step(100, 'Kettle', 0)
    step(60, 'Kettle', 2000)
    step(100, 'Kettle', 0)
    step(100, 'Iron', 0)
    step(60, 'Iron', 1950)
    step(100, 'Iron', 0)
  }
  const s = score(zlib.gzipSync(rows.map(x => JSON.stringify(x)).join('\n')))
  assert.deepEqual(s.devices.map(d => d.device), ['Kettle'])
  assert.deepEqual(s.notLearned, [
    { device: 'Iron', switches: 16 },
  ])
})
