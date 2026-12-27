// Checks carried over from the original author's tests, for what was added after 1.7.6.

import assert from 'node:assert/strict'

import { it } from 'vitest'

import { MeterTotals } from './home-meter.js'
import { EmPoller } from './shelly-em.js'

it('several clamps added up: each one\'s watts are passed on too; one clamp: none', async () => {
  const status = {
    'em1:0': { act_power: 100, aprt_power: 120 },
    'em1:1': { act_power: 250, aprt_power: 260 },
  }
  for (const [channel, want] of [
    [
      'sum',
      { 'em1:0': 100, 'em1:1': 250 },
    ],
    ['em1:1', null],
  ]) {
    let got
    const p = new EmPoller({
      log: {
        info() {},
        warn() {},
        debug() {},
      },
      live: false,
      fetchImpl: async () => new Response(JSON.stringify(status), {
        headers: { 'content-type': 'application/json' },
      }),
      onSample: (t, w, q, wh, ch) => { got = ch },
    })
    p.host = '192.168.1.50'
    p.channel = channel
    await p.poll()
    assert.deepEqual(got, want)
  }
})

it('a clamp that can\'t be read for a moment doesn\'t make the lifetime energy jump', async () => {
  for (const [count, channel, bad, want] of [
    [3, 'auto', 2, 9_000_000], // three phases added up, one of them unreadable
    [2, 'emeter:1', 1, 3_000_000], // the chosen clamp unreadable: the reader falls back to the other one
    [2, 'emeter:1', 0, 3_000_000], // the other clamp unreadable: nothing changes
  ]) {
    let unreadable = -1
    let total
    const totals = new MeterTotals('/nonexistent/totals.json') // never saved here
    const p = new EmPoller({
      log: {
        info() {},
        warn() {},
        debug() {},
      },
      live: false,
      fetchImpl: async url => (String(url).endsWith('/status')
        ? new Response(JSON.stringify({
            emeters: [4e6, 3e6, 2e6].slice(0, count).map((wh, i) => ({ power: 100, total: wh, is_valid: i !== unreadable })),
          }))
        : new Response('{}', { status: 404 })),
      onSample: (t, w, q, wh, ch, clamps) => { total = totals.add(clamps, wh) },
    })
    p.host = `192.168.1.${60 + count}`
    p.channel = channel
    for (unreadable of [-1, bad, bad, -1, -1]) await p.poll()
    assert.equal(total, want, `${count} clamps, ${channel}, number ${bad} unreadable`)
  }
})

it('the clamps a count came from: always in the same order, and on the live connection those of the full status', () => {
  const p = new EmPoller({
    log: {},
    onSample() {},
  })
  p.host = '192.168.1.70'
  p.channel = 'sum'
  const now = Date.now()
  const clamp = { act_power: 100 }
  const count = { total_act_energy: 5000 }
  // the pushed changes list the second clamp first; the last full status has only one of them
  const status = {
    'em1:1': clamp,
    'em1:0': clamp,
    'em1data:0': count,
    'em1data:1': count,
  }
  p.live = {
    up: true,
    host: p.host,
    heard: now,
    asked: now,
    status,
  }
  assert.equal(p.liveReading().wh, 10_000)
  assert.equal(p.liveReading().clamps, 'em1:0+em1:1')
  p.live.full = { 'em1:0': clamp, 'em1data:0': count }
  assert.equal(p.liveReading().wh, 5000)
  assert.equal(p.liveReading().clamps, 'em1:0')
})
