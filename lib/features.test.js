// Settings → Features: which groups start on, and what switching them does.
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'

import { it } from 'vitest'

import { Engine } from './engine.js'
import { HapTiles } from './hap-tiles.js'
import { hashPin } from './web-auth.js'

const quiet = {
  info() {},
  warn() {},
  error() {},
}
function engine(data = {}) {
  const e = new Engine({
    file: path.join(os.tmpdir(), 'he-none', 'state.json'),
    log: quiet,
  })
  e.fromData(data)
  return e
}
const washer = {
  id: 'a',
  name: 'Washer',
  watts: 500,
  alertDone: true,
}

it('a new install starts with every group off', () => {
  assert.deepEqual(engine().settings.features, {
    costs: false,
    alerts: false,
    advanced: false,
    solar: false,
    clean: false,
  })
})

it('after an update, a group already in use starts on; a choice made since is kept', () => {
  const data = {
    sigs: [washer],
    settings: {
      bills: [
        { from: '2026-05-01', to: '2026-05-31', cost: 5 },
      ],
      web: {
        pin: hashPin('482617'),
      },
      voltage: { tile: true },
    },
  }
  const e = engine(data)
  assert.deepEqual(e.settings.features, {
    costs: true,
    alerts: true,
    advanced: true,
    solar: false,
    clean: false,
  })
  assert.equal(e.settings.voltage, undefined, 'the removed voltage settings are dropped')
  assert.equal(engine({
    ...data,
    settings: {
      ...data.settings,
      features: { alerts: false },
    },
  }).settings.features.alerts, false)
})

it('alerts off takes the alert tiles away but keeps what was ticked; ticking one switches it back on', () => {
  const e = engine({
    sigs: [washer],
  })
  const tiles = new HapTiles({ api: {}, log: quiet, engine: e })
  assert.deepEqual(tiles.wanted().map(t => t.flag), ['done'])
  e.setSettings({
    features: { alerts: false },
  })
  assert.deepEqual(tiles.wanted(), [])
  assert.equal(e.sigs[0].alertDone, true)
  e.editSig('a', { alertDone: true })
  assert.equal(e.settings.features.alerts, false, 'saving an appliance with its tick unchanged leaves the switch alone')
  e.editSig('a', { alertLong: true })
  assert.equal(e.settings.features.alerts, true)
})
