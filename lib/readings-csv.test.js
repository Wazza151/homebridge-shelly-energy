// The spreadsheet file: safe names, gaps left empty, and the same totals as the page.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { it } from 'vitest'

import { daysBack } from './engine-util.js'
import { Engine } from './engine.js'
import { cell, readingsCsv } from './readings-csv.js'

const quiet = {
  info() {},
  warn() {},
  error() {},
  debug() {},
}
const NOW = Date.now()
const split = text => text.replace(/^\uFEFF/, '').trimEnd().split('\r\n').map(r => r.split(','))
function mk(over = {}) {
  const e = new Engine({
    file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'csv-')), 's.json'),
    log: quiet,
  })
  const a = e.sigs.length
  assert.equal(a, 0)
  for (const [id, name] of [
    ['kettle00001', 'Kettle'],
    ['heater00001', '=Heater'],
  ]) {
    e.sigs.push({
      id,
      name,
      icon: 'bolt',
      watts: 1000,
      kwh: 0,
      runs: 0,
      stages: [],
    })
  }
  for (const n of [1, 2, 4]) { // three days ago wasn't read
    const h = Array.from({ length: 24 }, (_, i) => (n === 2 && i === 5
      ? 0
      : 0.5))
    const k = h.map((v, i) => (i === 7
      ? 0.2
      : 0))
    const g = h.map((v, i) => (i === 8
      ? 0.1
      : 0))
    const o = h.map((v, i) => v - k[i] - g[i])
    const sum = x => x.reduce((p, c) => p + c, 0)
    e.energy[daysBack(NOW, n)] = {
      total: sum(h),
      h,
      apps: {
        kettle00001: sum(k),
        gone0000001: sum(g),
      },
      ah: { kettle00001: k, gone0000001: g },
      other: sum(o),
      oh: o,
    }
  }
  Object.assign(e.settings, over)
  return e
}

it('cells: numbers, names with commas, and nothing a spreadsheet would run', () => {
  assert.deepEqual([
    null,
    Number.NaN,
    0,
    1.234567,
    'Kettle',
  ].map(cell), ['', '', '0', '1.2346', 'Kettle'])
  assert.equal(cell('Oven, left'), '"Oven, left"')
  assert.equal(cell('The "big" one'), '"The ""big"" one"')
  for (const bad of [
    '=1+1',
    '+1',
    '-1',
    '@SUM(A1)',
    '\t=1',
    ' =1',
  ]) {
    assert.equal(cell(bad).replace(/^"/, '')[0], '\'', bad)
  }
  assert.equal(cell(-1.5), '-1.5', 'a number is only a number')
})

it('by day: one row for every date, a missing day empty, and the totals of the page', () => {
  const e = mk({
    tariff: {
      mode: 'single',
      rate: 0.3,
      fixed: 1,
      tax: 0,
      taxIncl: true,
      periods: [],
    },
  })
  const f = readingsCsv(e, 'day', 'Other', NOW)
  const [head, ...rows] = split(f.text)
  assert.ok(f.text.startsWith('\uFEFF'), 'Excel reads the accents')
  assert.deepEqual(head.map(h => h.replace(/ \([A-Z$]+\)$/, '')), [
    'Date',
    'Whole house (kWh)',
    'Cost of energy',
    'Daily charge',
    'Kettle (kWh)',
    'Removed appliances (kWh)',
    'Other (kWh)',
  ])
  assert.deepEqual(rows.map(r => r[0]), [4, 3, 2, 1].map(n => daysBack(NOW, n)))
  assert.deepEqual(rows[1].slice(1), ['', '', '', '', '', ''], 'not read: empty, not nought')
  const keys = rows.map(r => r[0])
  const t = e.tally(keys)
  const col = i => rows.reduce((x, r) => x + +r[i], 0)
  assert.ok(Math.abs(col(1) - t.total) < 1e-3)
  assert.ok(Math.abs(col(2) - t.totalCost) < 1e-3)
  for (const r of rows.filter(x => x[1])) {
    assert.ok(Math.abs(+r[1] - (+r[4] + +r[5] + +r[6])) < 1e-3, 'the columns add up to the house')
  }
  assert.match(f.name, /^shelly-energy-by-day-\d{4}-\d\d-\d\d\.csv$/)
})

it('by hour: 24 rows a day, and an hour that wasn\'t read is empty', () => {
  const [head, ...rows] = split(readingsCsv(mk(), 'hour', 'Other', NOW).text)
  assert.deepEqual(head.slice(0, 3), ['Date', 'Hour', 'Whole house (kWh)'])
  assert.ok(!head.some(h => h.startsWith('Cost')), 'no plan, no cost')
  assert.equal(rows.length, 4 * 24)
  const at = (n, h) => rows.find(r => r[0] === daysBack(NOW, n) && r[1] === h)
  assert.equal(at(2, '05:00')[2], '')
  assert.equal(at(3, '12:00')[2], '')
  assert.deepEqual(at(1, '07:00').slice(2), ['0.5', '0.2', '0', '0.3'])
})

it('with Solar on, what was made and sent back; nothing yet is a file with only its heading', () => {
  const e = mk()
  e.setSettings({
    features: { solar: true },
  })
  Object.assign(e.energy[daysBack(NOW, 1)], { gen: 3, exp: 2 })
  const [head, ...rows] = split(readingsCsv(e, 'day', 'Other', NOW).text)
  assert.deepEqual([head[2], head[3]], ['Solar made (kWh)', 'Sent back (kWh)'])
  assert.deepEqual(rows.at(-1).slice(2, 4), ['3', '2'])
  e.energy = {}
  assert.equal(readingsCsv(e, 'day', 'Other', NOW).rows, 0)
})
