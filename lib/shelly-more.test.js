// Checks carried over from the original author's tests, for what was added after 1.7.6.

import assert from 'node:assert/strict'

import { it } from 'vitest'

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
