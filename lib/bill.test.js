// The bill check and the "finished" tile.
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'

import { it } from 'vitest'

import { checkBill, cleanBills } from './bill.js'
import { Engine } from './engine.js'
import { HapTiles } from './hap-tiles.js'

it('a bill is compared only when every day of it has readings', () => {
  const tariff = { rate: 0.3, fixed: 1, periods: [] }
  const energy = {
    '2026-05-01': { total: 10 },
    '2026-05-02': { total: 10 },
  }
  const b = checkBill({
    from: '2026-05-01',
    to: '2026-05-02',
    cost: 8.8,
    kwh: 25,
  }, energy, tariff)
  assert.deepEqual([
    b.days,
    b.have,
    b.ours.kwh,
    b.ours.cost,
  ], [2, 2, 20, 8])
  assert.equal(Math.round(b.kwhPct), -20)
  assert.equal(Math.round(b.costPct), -9)
  const part = checkBill({
    from: '2026-05-01',
    to: '2026-05-03',
    cost: 12,
    kwh: 30,
  }, energy, tariff)
  assert.deepEqual([
    part.have,
    part.days,
    part.kwhPct,
    part.costPct,
  ], [2, 3, null, null])
  assert.equal(cleanBills([
    { from: '2026-05-02', to: '2026-05-01', cost: 1 },
    { from: 'x', to: 'y', cost: 1 },
  ]).length, 0)
  const e = new Engine({
    file: path.join(os.tmpdir(), 'he-none', 'state.json'),
    log: {
      info() {},
      warn() {},
      error() {},
    },
  })
  e.fromData({})
  assert.throws(() => e.addBill({ from: '2026-05-01', to: '2099-01-01', cost: 5 }), /before today/)
  e.addBill({ from: '2026-05-01', to: '2026-05-31', cost: 5 })
  e.addBill({ from: '2026-05-01', to: '2026-05-31', cost: 6 })
  assert.deepEqual(e.settings.bills.map(x => x.cost), [6], 'the same dates again replace it')
})

it('the finished tile is on for five minutes after a run, and off while running', () => {
  const engine = {
    running: {},
    sigs: [
      { id: 'a', alertDone: true },
    ],
    settings: {
      features: { alerts: true },
    },
    label: () => 'Washer',
  }
  const tiles = new HapTiles({ api: {}, log: {}, engine })
  assert.deepEqual(tiles.wanted().map(t => [t.id, t.name, t.flag]), [
    ['a:done', 'Washer finished', 'done'],
  ])
  const t = { flag: 'done', applianceId: 'a' }
  assert.equal(tiles.alertOn(t), 0)
  tiles.doneAt.set('a', Date.now())
  assert.equal(tiles.alertOn(t), 1)
  engine.running.a = 1
  assert.equal(tiles.alertOn(t), 0)
  engine.running = {}
  tiles.doneAt.set('a', Date.now() - 6 * 60e3)
  assert.equal(tiles.alertOn(t), 0)
})
