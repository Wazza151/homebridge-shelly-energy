// Money sums: the cost against the period before, another company's plan on this home's days, and the last full month.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { it } from 'vitest'

import { daysBack } from './engine-util.js'
import { Engine } from './engine.js'
import { importBackup } from './import.js'
import { costChange } from './money.js'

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
