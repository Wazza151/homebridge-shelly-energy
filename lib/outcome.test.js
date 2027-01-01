// "Did it work?": what changed after acting on a tip, on made-up homes where the answer is known.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { it } from 'vitest'

import { dayKey } from './engine-util.js'
import { Engine } from './engine.js'
import { cleanDone, outcome } from './outcome.js'

const quiet = {
  info() {},
  warn() {},
  error() {},
  debug() {},
}
// the same "random" numbers each time
function rng(seed) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}
function flat(n, f) {
  return Array.from({ length: n }, (_, i) => ({
    v: f(i),
    temp: null,
  }))
}

it('says nothing until there are two weeks on each side', () => {
  const r = rng(1)
  const b = flat(28, () => 10 + r())
  assert.equal(outcome(b.slice(0, 13), b).state, 'no-before')
  assert.deepEqual(outcome(b, b.slice(0, 5)), { state: 'wait', days: 5, need: 14 })
})

it('a known saving comes out about right, and no saving comes out as no clear change', () => {
  let wrong = 0
  let off = 0
  const N = 200
  for (let seed = 1; seed <= N; seed++) {
    const r = rng(seed * 7919)
    const day = i => 8 + 4 * r() + (i % 7 > 4
      ? 2
      : 0)
    const saved = outcome(flat(28, day), flat(28, i => day(i) * 0.7))
    assert.equal(saved.whole, true)
    if (saved.state !== 'less') {
      wrong++
    }
    off += saved.change / N
    if (outcome(flat(28, day), flat(28, day)).state !== 'unclear') {
      wrong++
    }
  }
  assert.ok(Math.abs(off - -0.3 * (10 + 4 / 7)) < 0.25, `${off}`)
  assert.ok(wrong <= N * 2 * 0.06, `${wrong} of ${N * 2} wrong`)
})

it('a colder month isn\'t taken for a failed tip, when the weather is known', () => {
  const r = rng(42)
  const side = (temp, extra) => Array.from({ length: 28 }, () => {
    const t = temp + 6 * (r() - 0.5)
    return { temp: t, v: 5 + Math.max(0, 15.5 - t) * 1.2 + extra + r() }
  })
  const before = side(13, 0)
  const after = side(8, -3)
  const known = outcome(before, after)
  assert.equal(known.state, 'less')
  assert.equal(known.weather, true)
  assert.ok(Math.abs(known.change + 3) < 0.8, `${known.change}`)
  const blind = outcome(before.map(d => ({ ...d, temp: null })), after)
  assert.equal(blind.state, 'more', 'without the temperatures it looks worse')
  assert.equal(blind.weather, false)
})

it('saved data is checked: old or damaged entries are dropped', () => {
  assert.deepEqual(cleanDone('x'), [])
  assert.deepEqual(cleanDone([
    null,
    { key: 'a' },
    { key: 'a', at: 'soon' },
  ]), [])
  assert.deepEqual(cleanDone([
    {
      key: 'shift:1',
      at: '2026-05-01',
      title: 'T',
      result: { change: 'x' },
    },
  ]), [
    {
      key: 'shift:1',
      at: '2026-05-01',
      title: 'T',
      sig: null,
      result: null,
    },
  ])
})

it('the whole way: a tip is acted on, watched, and its result kept', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'he-out-')), 'state.json')
  const e = new Engine({ file, log: quiet })
  e.setSettings({
    tariff: {
      mode: 'tou',
      rate: 0.3,
      periods: [
        {
          name: 'Night',
          from: 21,
          to: 7,
          rate: 0.15,
          days: 'all',
        },
      ],
    },
  })
  const dry = e.newSig('Dryer', { icon: 'dry_cleaning', watts: 2200 })
  const start = new Date(2026, 5, 20, 12)
  const on = n => new Date(2026, 5, 20 + n, 12).getTime()
  const put = (n, hour) => {
    const ah = Array.from({ length: 24 }).fill(0)
    ah[hour] = 1.5 + ((n + 60) % 3) * 0.2
    e.energy[dayKey(on(n))] = {
      total: 5,
      other: 3,
      h: Array.from({ length: 24 }).fill(5 / 24),
      oh: Array.from({ length: 24 }).fill(3 / 24),
      apps: { [dry.id]: ah[hour] },
      ah: { [dry.id]: ah },
      base: 100,
    }
  }
  for (let n = -30; n < 0; n++) put(n, 18)
  const key = `shift:${dry.id}`
  assert.equal(e.insights(start.getTime()).tips.find(t => t.key === key).canDo, true)
  assert.throws(() => e.tipDone('shift:nothing', start.getTime()), /isn't there/)
  e.tipDone(key, start.getTime())
  assert.equal(e.insights(start.getTime()).tips.find(t => t.key === key).done, true)
  for (let n = 0; n <= 40; n++) put(n, 23)
  assert.equal(e.outcomes(on(6))[0].state, 'wait')
  const [mid] = e.outcomes(on(16))
  assert.equal(mid.state, 'less')
  assert.equal(mid.whole, false)
  // about 1.7 kWh a day at 0.15 less
  assert.ok(Math.abs(mid.change + 1.7 * 0.15) < 0.02, `${mid.change}`)
  const [end] = e.outcomes(on(30))
  assert.equal(end.whole, true)
  const again = new Engine({ file, log: quiet })
  again.fromData(JSON.parse(JSON.stringify(e.toData())))
  assert.equal(again.outcomes(on(200))[0].change, end.change, 'kept, though those days are long past')
  e.tipUndone(key)
  assert.deepEqual(e.outcomes(on(30)), [])
})
