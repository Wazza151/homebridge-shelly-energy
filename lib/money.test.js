// Money sums: the cost against the period before, another company's plan on this home's days, and the last full month.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { it } from 'vitest'

import { daysBack } from './engine-util.js'
import { Engine } from './engine.js'
import { importBackup } from './import.js'
import { biggestChanges, costChange } from './money.js'

const quiet = {
  info() {},
  warn() {},
  error() {},
  debug() {},
}
function mk() {
  return new Engine({
    file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'he-money-')), 'state.json'),
    log: quiet,
  })
}
function flat(rate, fixed = 0) {
  return {
    mode: 'single',
    rate,
    fixed,
    tax: 0,
    taxIncl: true,
    periods: [],
  }
}
const NOW = new Date(2026, 5, 20, 15, 30).getTime()
// n days before today, each with `kwh` spread evenly over the day, and its share for one appliance
function days(e, from, to, kwh, app = null, share = 0) {
  for (let i = from; i <= to; i++) {
    const h = Array.from({ length: 24 }).fill(kwh / 24)
    e.energy[daysBack(NOW, i)] = {
      total: kwh,
      other: kwh * (1 - share),
      h,
      oh: h.map(x => x * (1 - share)),
      apps: app
        ? { [app]: kwh * share }
        : {},
      ah: app
        ? {
            [app]: h.map(x => x * share),
          }
        : {},
    }
  }
}

it('cost against the period before: only the same number of days, daily charges on both sides', () => {
  const was = { cost: 50, fixed: 10, days: 7 }
  assert.deepEqual(costChange({ cost: 38, fixed: 10, days: 7 }, was), { cost: -12, pct: -20 })
  assert.equal(costChange({ cost: 38, fixed: 9, days: 6 }, was), null, 'a day short')
  assert.ok(costChange({ cost: 38, fixed: 10, days: 6 }, was, true), 'months differ in length')
  assert.equal(costChange({ cost: 38, fixed: 10, days: 2 }, was, true), null)
  assert.equal(costChange({ cost: 38, fixed: 10, days: 7 }, null), null)
  assert.equal(costChange({ cost: 1, fixed: 0, days: 1 }, { cost: 0, fixed: 0, days: 1 }), null, 'nothing before')
})

it('the Energy card\'s cost change is the difference between the two totals it shows; none without a plan', () => {
  const e = mk()
  days(e, 0, 6, 10)
  days(e, 7, 13, 14)
  assert.equal(e.report(7, NOW).change, null, 'no plan')
  e.setSettings({
    tariff: flat(0.3, 2),
  })
  for (const solar of [false, true]) {
    e.setSettings({
      features: { solar },
    })
    const r = e.report(7, NOW)
    const gap = r.total.cost + r.fixed - (r.prev.total.cost + r.prev.fixed)
    assert.ok(Math.abs(r.change.cost - gap) < 1e-9, `solar ${solar}`)
    assert.ok(gap < -5)
  }
})

it('another plan: your own plan gives no difference; days without readings are left out of both and counted', () => {
  const e = mk()
  days(e, 0, 20, 10)
  delete e.energy[daysBack(NOW, 5)]
  const mine = {
    mode: 'tou',
    rate: 0.32,
    fixed: 1.5,
    tax: 15,
    taxIncl: false,
    periods: [
      {
        name: 'Night',
        from: 21,
        to: 7,
        days: 'all',
        rate: 0.16,
      },
    ],
  }
  e.setSettings({ tariff: mine })
  assert.equal(e.trialCosts(NOW), null)
  e.setTrial({ name: ' Same  plan ', tariff: mine })
  assert.equal(e.settings.trial.name, 'Same plan')
  const same = e.trialCosts(NOW)
  assert.ok(Math.abs(same.month.mine - same.month.other) < 1e-9)
  assert.deepEqual([same.month.days, same.month.of], [19, 30])
  assert.equal(same.year, null, 'not a year yet')
  // 19 days of 10 kWh at 0.20, and 1.00 a day
  e.setTrial({
    tariff: flat(0.2, 1),
  })
  assert.ok(Math.abs(e.trialCosts(NOW).month.other - 19 * 3) < 1e-9)
  assert.deepEqual(e.settings.tariff.periods.length, 1, 'the home\'s own plan is untouched')
  assert.throws(() => e.setTrial({
    tariff: flat(0),
  }), /price per kWh/)
})

it('another plan with solar: each plan\'s own price for power sent back', () => {
  const e = mk()
  days(e, 1, 30, 10)
  for (const d of Object.values(e.energy)) {
    d.imp = 6
    d.impH = Array.from({ length: 24 }).fill(0.25)
    d.exp = 5
  }
  e.setSettings({
    tariff: flat(0.3),
    features: { solar: true },
    solar: { rate: 0.1 },
  })
  e.setTrial({
    tariff: flat(0.3),
    sell: 0.2,
  })
  const { month } = e.trialCosts(NOW)
  assert.ok(Math.abs(month.mine - 30 * (6 * 0.3 - 0.5)) < 1e-6)
  assert.ok(Math.abs(month.mine - month.other - 30 * 0.5) < 1e-6)
  assert.ok(Math.abs(month.kwh - 180) < 1e-9)
})

it('switching to the plan that was tried, and back; it survives a restart and a backup', () => {
  const e = mk()
  e.setSettings({
    tariff: flat(0.3, 2),
    provider: { name: 'Old Co' },
  })
  e.setTrial({
    name: 'New Co',
    tariff: flat(0.25, 1),
  })
  e.useTrial()
  assert.equal(e.settings.tariff.rate, 0.25)
  assert.equal(e.settings.provider.name, 'New Co')
  assert.equal(e.settings.trial.name, 'Old Co')
  const again = mk()
  again.fromData(JSON.parse(JSON.stringify(e.toData())))
  assert.deepEqual(again.settings.trial, e.settings.trial)
  const other = mk()
  importBackup(other, JSON.parse(JSON.stringify(e.toData())))
  assert.equal(other.settings.trial.name, 'Old Co')
  e.useTrial()
  assert.equal(e.settings.tariff.rate, 0.3)
  assert.equal(e.settings.provider.name, 'Old Co')
  e.clearTrial()
  assert.equal(e.settings.trial, null)
  assert.throws(() => e.useTrial(), /no other plan/)
})

it('data saved before this version, or damaged, has no plan being tried', () => {
  const e = mk()
  for (const trial of [
    undefined,
    'x',
    { tariff: null },
    {
      tariff: { rate: 0 },
    },
  ]) {
    e.fromData({
      settings: { trial },
    })
    assert.equal(e.settings.trial, null)
  }
})

it('the biggest changes: new and gone ones too, small ones left out', () => {
  const r = biggestChanges(
    [
      { id: 'a', name: 'A', kwh: 5, cost: 1 },
      { id: 'b', name: 'B', kwh: 2, cost: 1 },
    ],
    [
      {
        id: 'b',
        name: 'B',
        kwh: 2.3,
        cost: 1,
      },
      { id: 'c', name: 'C', kwh: 9, cost: 2 },
    ],
  )
  assert.deepEqual(r.map(x => [x.name, x.kwh]), [
    ['C', -9],
    ['A', 5],
  ])
})

it('last month: the same figures as the Energy card\'s sums, for the last whole month or bill', () => {
  const e = mk()
  assert.equal(e.lastMonth(NOW), null)
  e.setSettings({
    tariff: flat(0.3, 2),
  })
  const s = e.newSig('Heater', { watts: 2000 })
  days(e, 0, 50, 12, s.id, 0.5) // from 1 May
  days(e, 51, 80, 8, s.id, 0.25) // April
  const m = e.lastMonth(NOW)
  assert.deepEqual([m.from, m.to, m.days, m.of], ['2026-05-01', '2026-05-31', 31, 31])
  assert.ok(Math.abs(m.kwh - 31 * 12) < 1e-9)
  assert.ok(Math.abs(m.cost - 31 * (12 * 0.3 + 2)) < 1e-9)
  assert.equal(m.net, null)
  assert.equal(m.daily.length, 31)
  assert.ok(Math.abs(m.daily.reduce((a, b) => a + b, 0) - m.kwh) < 0.01, 'its days add up to it')
  assert.deepEqual([m.prev.from, m.prev.days], ['2026-04-01', 30])
  const keys = Array.from({ length: 31 }, (_, i) => `2026-05-${String(i + 1).padStart(2, '0')}`)
  const t = e.tally(keys)
  assert.ok(Math.abs(t.totalCost + 62 - m.cost) < 1e-9)
  assert.equal(m.changes[0].name, 'Heater')
  assert.ok(Math.abs(m.changes[0].kwh - (31 * 6 - 30 * 2)) < 1e-9)
  // a bill that starts on the 15th
  e.setSettings({ billDay: 15 })
  const b = e.lastMonth(NOW)
  assert.deepEqual([b.from, b.to], ['2026-05-15', '2026-06-14'])
  // most of it missing: no comparison
  for (let i = 20; i < 30; i++) delete e.energy[daysBack(NOW, i)]
  const part = e.lastMonth(NOW)
  assert.equal(part.prev, null)
  assert.ok(part.days < part.of)
  assert.ok(part.daily.includes(null), 'a day without readings isn\'t a day of nothing')
})
