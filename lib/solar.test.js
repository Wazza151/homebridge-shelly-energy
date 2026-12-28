// Solar, gaps placed from the meter's records, and past days on a new install.
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'

import { it } from 'vitest'

import { checkBill } from './bill.js'
import { Engine } from './engine.js'
import { loadHistory, reshapeGap, wantsHistory } from './gap.js'
import { insights } from './insights.js'
import { parseRecords, readHistory } from './meter-history.js'
import { parseChannels } from './shelly-em.js'
import { Weather } from './weather.js'

const quiet = {
  info() {},
  warn() {},
  error() {},
}
const DAY = new Date(2026, 5, 1, 12).getTime()
const KEY = '2026-06-01'
function engine(settings = {}) {
  const e = new Engine({
    file: path.join(os.tmpdir(), 'he-none', 'state.json'),
    log: quiet,
  })
  e.fromData({
    settings: {
      tariff: { rate: 0.3 },
      ...settings,
    },
  })
  return e
}
function solarSettings(gen) {
  return {
    features: { solar: true },
    solar: { rate: 0.1, gen },
  }
}
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.02, `${msg}: ${a} not ${b}`)

// an hour of steady readings, one every 10 s
function hour(e, from, grid, sunW = null) {
  let wh = 0
  for (let i = 0; i <= 360; i++) {
    const house = e.solarSample(from + i * 10e3, {
      grid,
      whIn: Math.max(grid, 0) * i / 360,
      whOut: Math.max(-grid, 0) * i / 360,
      sun: sunW == null
        ? null
        : { p: sunW, wh: sunW * i / 360 },
    })
    e.processSample(from + i * 10e3, house.p, null, house.wh)
    wh = house.wh
  }
  return wh
}

it('with the switch off a reading passes through untouched', () => {
  const e = engine()
  assert.deepEqual(e.solarSample(DAY, { grid: -500, whIn: 7 }), { p: -500, wh: 7 })
  assert.equal(e.solarSummary(), null)
  assert.equal(e.energy[KEY], undefined)
})

it('main clamp only: power going back is credited and counts as no use', () => {
  const e = engine(solarSettings(''))
  hour(e, DAY, -1000)
  const d = e.energy[KEY]
  near(d.exp, 1, 'exported')
  near(d.total, 0, 'used')
  near(e.solarSummary(DAY + 3600e3).today.net, -0.1, 'net is the credit')
})

it('with a solar clamp: use is grid plus solar, and only the grid part is paid for', () => {
  const e = engine(solarSettings('em1:1'))
  hour(e, DAY, 500, 1500)
  const d = e.energy[KEY]
  near(d.total, 2, 'used')
  near(d.imp, 0.5, 'from the grid')
  near(d.gen, 1.5, 'made')
  near(e.solarSummary(DAY + 3600e3).today.self, 1.5, 'used from the panels')
  near(e.monthStatus(DAY + 3600e3).cost, 0.15, 'month cost')
  const bill = checkBill({
    from: KEY,
    to: KEY,
    cost: 0.15,
    kwh: 0.5,
  }, e.energy, e.settings.tariff, e.solarOn())
  near(bill.ours.kwh, 0.5, 'a bill shows the grid part')
})

it('the solar clamp can\'t be the main one, and returned energy is read', () => {
  const e = engine({
    em: { host: '192.168.1.50', channel: 'em1:0' },
  })
  assert.throws(() => e.setSettings({
    solar: { gen: 'em1:0' },
  }), /main supply/)
  assert.equal(parseChannels({
    'em1:0': { act_power: 1 },
    'em1data:0': { total_act_energy: 5, total_act_ret_energy: 3 },
  })[0].ret, 3)
})

it('a gap is placed by the meter\'s records without changing its total', () => {
  const e = engine()
  const from = new Date(2026, 5, 1, 15).getTime()
  const to = from + 4 * 3600e3
  let gap
  e.on('gap', g => (gap = g))
  e.fillGap(from, to, 6)
  const rows = Array.from({ length: 240 }, (_, i) => ({
    t: from + i * 60e3,
    use: i >= 120 && i < 180
      ? 40
      : 4,
    imp: 0,
    exp: 0,
    gen: 0,
  }))
  assert.ok(!reshapeGap(e, gap, rows.slice(0, 100)), 'too little of the gap: left as it was')
  assert.ok(reshapeGap(e, gap, rows))
  const d = e.energy[KEY]
  near(d.total, 6, 'total')
  near(d.other, 6, 'other')
  near(d.h.reduce((a, b) => a + b, 0), 6, 'hours add up')
  near(d.h[17], 4.62, 'the busy hour')
})

it('the meter\'s records are read, a page at a time, and Gen1 has none', async () => {
  assert.deepEqual(parseRecords({
    keys: ['a_total_act_energy', 'b_total_act_energy', 'c_total_act_energy'],
    data: [
      {
        ts: 100,
        period: 60,
        values: [
          [1, 2, 3],
          [4, 5, 6],
        ],
      },
    ],
  }, true).map(r => [r.t, r.inWh]), [
    [100e3, 6],
    [160e3, 15],
  ])
  const asked = []
  const fetcher = async (url) => {
    asked.push(String(url))
    const first = asked.length === 1
    return new Response(JSON.stringify({
      keys: ['total_act_energy'],
      data: [
        {
          ts: first ? 100 : 160,
          period: 60,
          values: [
            [2],
          ],
        },
      ],
      ...(first
        ? { next_record_ts: 160 }
        : {}),
    }))
  }
  assert.equal((await readHistory('192.168.1.50', 'em1:0', 100e3, 200e3, fetcher)).length, 2)
  assert.ok(asked[1].includes('EM1Data.GetData?id=0&ts=160'))
  assert.equal(await readHistory('192.168.1.50', 'emeter:0', 0, 1), null)
})

it('a new install gets past days from the meter, once, and never over its own', async () => {
  const e = engine()
  const now = DAY
  const read = async (from, to) => from < new Date(2026, 4, 30).getTime()
    ? []
    : Array.from({ length: (to - from) / 60e3 }, (_, i) => ({
        t: from + i * 60e3,
        use: 5,
        imp: 5,
        exp: 0,
        gen: 0,
      }))
  assert.ok(wantsHistory(e, 'a', now))
  assert.equal(await loadHistory(e, 'a', read, { now }), 2)
  near(e.energy['2026-05-31'].total, 7.2, 'a day')
  near(e.energy['2026-05-31'].other, 7.2, 'all Other')
  assert.equal(e.otherKwh, 0, 'Apple Home\'s running total does not jump')
  assert.ok(!wantsHistory(e, 'a', now))
  assert.ok(wantsHistory(e, 'b', now), 'another clamp: read again')
  delete e.energy['2026-05-31'].hist
  assert.ok(!wantsHistory(e, 'b', now), 'it has a day of its own')
})

it('tomorrow\'s solar comes from the sunshine forecast and what the panels made before', () => {
  const e = engine(solarSettings('em1:1'))
  const now = new Date(2026, 5, 20, 12).getTime()
  const day = {}
  for (let i = 1; i <= 10; i++) {
    const key = `2026-06-${String(20 - i).padStart(2, '0')}`
    day[key] = 20
    e.energy[key] = {
      total: 7.2,
      gen: i === 3
        ? 1
        : 10,
      h: Array.from({ length: 24 }).fill(0.3),
    }
  }
  assert.deepEqual(e.solarForecast(now), { weather: false })
  day['2026-06-21'] = 10
  const hour = Array.from({ length: 24 }, (_, h) => (h >= 10 && h < 15
    ? 600
    : 0))
  e.sky = {
    day,
    hour: { '2026-06-21': hour },
  }
  const F = e.solarForecast(now)
  near(F.kwh, 5, 'half the sun, half the power; the odd day ignored')
  const W = e.solarWeek(now)
  assert.equal(W.days.length, 0, 'no sunshine for today: nothing to show')
  e.sky.hour['2026-06-20'] = hour
  const [today] = e.solarWeek(now).days
  // 3 kWh of sunshine an hour x 0.5 = 1.08 kWh an hour: 0.3 used at 0.30, 0.78 sent back at 0.10
  near(today.kwh, 5.4, 'made')
  near(today.saved, 5 * (0.3 * 0.3 + 0.78 * 0.1), 'saved')
  assert.equal(F.sky, 'duller than usual')
  assert.deepEqual([F.best.from, F.best.to], [10, 15])
  delete e.energy['2026-06-19'].gen
  for (let i = 2; i <= 5; i++) delete e.energy[`2026-06-${20 - i}`]
  assert.equal(e.solarForecast(now).have, 5)
})

it('sunshine is asked for only for solar, and each hour is the one before its time', async () => {
  const asked = []
  const w = new Weather({
    fetcher: async (u) => {
      asked.push(String(u))
      return new Response(JSON.stringify({
        daily: {
          time: [KEY],
          temperature_2m_mean: [10],
          shortwave_radiation_sum: [12],
        },
        hourly: {
          time: [`${KEY}T00:00`, `${KEY}T12:00`],
          shortwave_radiation: [1, 500],
        },
      }))
    },
  })
  assert.equal((await w.temps(1, 2, 0)).sky, undefined)
  assert.ok(!asked[0].includes('shortwave'))
  const r = await w.temps(1, 2, 0, true)
  assert.ok(asked[1].includes('shortwave_radiation_sum') && asked[1].includes('hourly=shortwave_radiation'))
  assert.equal(r.sky.day[KEY], 12)
  assert.equal(r.sky.hour[KEY][11], 500)
  assert.equal(r.sky.hour['2026-05-31'][23], 1)
})

it('the week grid has what the panels made, only with a solar clamp', () => {
  const e = engine(solarSettings('em1:1'))
  hour(e, DAY, 500, 1500)
  near(e.weekHours(DAY + 3600e3).at(-1).g[12], 1.5, 'made at noon')
  assert.ok(!('g' in engine(solarSettings('')).weekHours(DAY).at(-1)))
})

it('spare solar turns on after a while, and an appliance using it doesn\'t turn it off', () => {
  const e = engine(solarSettings(''))
  const feed = (from, secs, grid) => {
    for (let t = from; t <= from + secs * 1000; t += 10e3) e.solarSample(t, { grid })
    return from + secs * 1000 + 10e3
  }
  let t = feed(DAY, 60, -1500)
  assert.ok(!e.spareNow(t))
  t = feed(t, 90, -1500)
  assert.ok(e.spareNow(t))
  t = feed(t, 600, -100) // the appliance takes most of it
  assert.ok(e.spareNow(t))
  t = feed(t, 120, 1500)
  assert.ok(e.spareNow(t), 'a short cloud')
  t = feed(t, 300, 1500)
  assert.ok(!e.spareNow(t))
  t = feed(t, 180, -1500)
  assert.ok(e.spareNow(t))
  assert.ok(!e.spareNow(t + 600e3), 'no readings: off')
})

it('the cheap tile can follow spare solar without a time-of-use plan', () => {
  const e = engine(solarSettings(''))
  e.setSettings({ cheapTile: true })
  assert.equal(e.settings.cheapTile, true)
  e.setSettings({
    features: { solar: false },
  })
  assert.equal(e.settings.cheapTile, false)
  assert.throws(() => e.setSettings({ cheapTile: true }), /time-of-use/)
})

it('ways to save points at the sunny hours, and the graph has a solar line', () => {
  const e = engine(solarSettings('em1:1'))
  const now = new Date(2026, 5, 20, 12).getTime()
  e.sigs.push({
    id: 'd',
    name: 'Dryer',
    watts: 2000,
    stages: [],
    runs: 9,
  })
  for (let i = 1; i <= 14; i++) {
    const hz = () => Array.from({ length: 24 }).fill(0)
    const ah = hz()
    const expH = hz()
    ah[19] = 2
    for (let h = 10; h < 15; h++) expH[h] = 1.5
    e.energy[`2026-06-${String(20 - i).padStart(2, '0')}`] = {
      total: 9,
      apps: { d: 2 },
      h: ah.map(v => v + 0.3),
      ah: { d: ah },
      imp: 9,
      exp: 7.5,
      gen: 10,
      expH,
    }
  }
  const tip = insights(e, now).tips.find(x => x.key === 'sun:d')
  assert.match(tip.text, /10:00 to 15:00/)
  near(tip.costYear, 2 * 0.2 * 365, 'a year of it')
  hour(e, new Date(2026, 5, 20, 11).getTime(), 500, 1500)
  assert.ok(e.curve(now).sun.some(w => Math.abs(w - 1500) < 20))
})
