// The energy provider's name, typed on the settings page, and the measured flag the energy flow marks estimates with.
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'

import { it } from 'vitest'

import { cleanProvider, meterTitle } from './engine-shared.js'
import { Engine } from './engine.js'

function engine() {
  const e = new Engine({
    file: path.join(os.tmpdir(), 'he-none', 'state.json'),
    log: {
      info() {},
      warn() {},
      error() {},
    },
  })
  e.fromData({})
  return e
}

it('the provider is kept short and free of markup, and saving it tells the meter', () => {
  const e = engine()
  assert.deepEqual(e.settings.provider, { name: '', inMeter: false })
  let told = 0
  e.on('homeMeter', () => told++)
  e.setSettings({
    provider: { name: '  <b>Acme</b> Power & Gas\n', inMeter: true },
  })
  assert.equal(e.settings.provider.name, 'bAcme/b Power & Gas')
  assert.equal(e.settings.provider.inMeter, true)
  assert.equal(told, 1)
  e.setSettings({
    provider: {
      name: 'x'.repeat(80),
    },
  })
  assert.equal(e.settings.provider.name.length, 40)
  assert.equal(e.settings.provider.inMeter, true, 'left as it was')
  assert.equal(cleanProvider(undefined), '')
})

it('the meter\'s name carries the provider only when asked, within 32 characters', () => {
  const s = (name, inMeter) => ({
    homeMeter: { on: true, name: 'Home Meter' },
    provider: { name, inMeter },
  })
  assert.equal(meterTitle(s('Acme', false)), 'Home Meter')
  assert.equal(meterTitle(s('', true)), 'Home Meter')
  assert.equal(meterTitle(s('Acme', true)), 'Acme Home Meter')
  assert.equal(meterTitle(s('A&B (Power)', true)), 'A and B Power Home Meter')
  const long = meterTitle(s('The Very Long Electricity Company Limited', true))
  assert.ok(long.length <= 32 && long.endsWith(' Meter'), long)
})

it('the report says which appliances are read by a device', () => {
  const e = engine()
  const a = e.newSig('Plug', { metered: true })
  const b = e.newSig('Learned', {})
  const rows = e.rowsOf({
    [a.id]: { kwh: 1, cost: 0 },
    [b.id]: { kwh: 2, cost: 0 },
  })
  assert.deepEqual(rows.map(r => [r.name, r.measured]), [
    ['Learned', false],
    ['Plug', true],
  ])
})
