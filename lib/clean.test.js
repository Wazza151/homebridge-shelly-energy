// Clean power: asking Electricity Maps (a pretend one), the cleaner hours worked out from what was seen, CO2, the tile, tips, and the
// key staying out of everything that leaves the engine.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { it } from 'vitest'

import { cleanClean } from './clean.js'
import { dayKey, Engine } from './engine.js'
import { GridCarbon } from './grid-carbon.js'
import { HapTiles } from './hap-tiles.js'
import { importBackup } from './import.js'
import { insights } from './insights.js'
import { Weather } from './weather.js'

const KEY = 'made-up-key-1234'
const DAY = 86400e3
const NOW = new Date(2026, 10, 18, 12, 30).getTime() // a Wednesday
// cleaner from 11:00 to 16:00
const SHAPE = Array.from({ length: 24 }, (_, h) => (h >= 11 && h < 16
  ? 80
  : h >= 17 && h < 21
    ? 260
    : 200))
function mk(on = true) {
  const e = new Engine({
    file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'he-cl-')), 'state.json'),
    log: {
      info() {},
      warn() {},
      error() {},
      debug() {},
    },
  })
  if (on) {
    e.setSettings({
      features: { clean: true },
      clean: {
        zone: 'NZ',
        name: 'New Zealand',
        key: KEY,
        tile: true,
      },
    })
  }
  return e
}
function past(e, days, shape = () => SHAPE) {
  for (let i = 1; i <= days; i++) {
    e.carbon[dayKey(NOW - i * DAY)] = [
      ...shape(i),
    ]
  }
}
function morning(e, k = 1) {
  for (let h = 0; h <= 12; h++) {
    e.noteCarbon({ g: SHAPE[h] * k, fossil: 12 }, new Date(2026, 10, 18, h, 10).getTime())
  }
}

it('off, nothing is asked; the key and region are checked, and the key never reaches the page or a backup', () => {
  assert.deepEqual(cleanClean({ zone: 'NZ' }), {
    zone: 'NZ',
    name: '',
    key: '',
    tile: false,
  })
  assert.equal(cleanClean({ zone: '../x', key: KEY }).zone, '')
  const e = mk(false)
  assert.equal(e.cleanOn(), null)
  assert.equal(e.view().clean, null)
  e.setSettings({
    features: { clean: true },
  })
  assert.equal(e.cleanOn(), null) // on, but it has no region or key yet
  assert.throws(() => e.setSettings({
    clean: { zone: 'NZ', key: 'has spaces in it' },
  }), /doesn't look like/)
  e.setSettings({
    clean: { zone: 'NZ', key: KEY },
  })
  assert.ok(!JSON.stringify(e.view()).includes(KEY))
  assert.equal(e.view().settings.clean.hasKey, true)
  // saving again with the box left empty keeps it; forgetting it turns clean power off
  e.setSettings({
    clean: { zone: 'NZ', key: '' },
  })
  assert.equal(e.settings.clean.key, KEY)
  e.setSettings({
    clean: { forgetKey: true },
  })
  assert.equal(e.settings.clean.key, '')
  assert.equal(e.cleanOn(), null)
})

it('asks with the region and key, about three times an hour, and says plainly what went wrong', async () => {
  const asked = []
  let answer = {
    status: 200,
    body: {
      status: 'ok',
      data: { carbonIntensity: 84.4, fossilFuelPercentage: 11.6 },
    },
  }
  const g = new GridCarbon({
    fetcher: async (url, o) => {
      asked.push([url, o.headers['auth-token']])
      if (answer.throws) {
        throw new Error(`failed for ${KEY}`)
      }
      return {
        ok: answer.status === 200,
        status: answer.status,
        text: async () => JSON.stringify(answer.body),
      }
    },
  })
  const c = { zone: 'NZ', key: KEY }
  let t = NOW
  assert.deepEqual(await g.read(c, t), { g: 84, fossil: 12 })
  assert.deepEqual(asked, [
    ['https://api.electricitymaps.com/v5/home-assistant?zone=NZ', KEY],
  ])
  assert.equal(await g.read(c, t + 19 * 60e3), null)
  assert.equal(asked.length, 1)
  for (const [status, code, says, wait] of [
    [
      401,
      'api_key_not_found',
      /accept the key/,
      6 * 3600e3,
    ],
    [
      403,
      'not_licensed',
      /isn't for that region/,
      6 * 3600e3,
    ],
    [
      404,
      'zone_not_found',
      /know that region/,
      6 * 3600e3,
    ],
    [429, '', /used up/, 3600e3],
    [
      503,
      'service_unavailable',
      /answered 503/,
      10 * 60e3,
    ],
  ]) {
    answer = {
      status,
      body: { status: 'error', code },
    }
    g.reset()
    assert.equal(await g.read(c, t), null)
    assert.match(g.error, says)
    assert.equal(g.next, t + wait)
    t += DAY
  }
  answer = { throws: true }
  g.reset()
  await g.read(c, t)
  assert.ok(!g.error.includes(KEY))
  answer = {
    status: 200,
    body: { status: 'no-data' },
  }
  g.reset()
  assert.equal(await g.read(c, t), null)
  assert.match(g.error, /no figure/)
})

it('finds a region by country, name or code', async () => {
  let n = 0
  const g = new GridCarbon({
    fetcher: async () => {
      n++
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          'NZ': { zoneName: 'New Zealand' },
          'AU-NSW': { zoneName: 'New South Wales', countryName: 'Australia' },
          'US-CAL-CISO': { zoneName: 'CAISO', countryName: 'USA' },
          '<b>': { zoneName: 'bad' },
        }),
      }
    },
  })
  assert.deepEqual(await g.find('new z'), [
    { zone: 'NZ', name: 'New Zealand' },
  ])
  assert.deepEqual((await g.find('australia')).map(z => z.zone), ['AU-NSW'])
  assert.deepEqual((await g.find('us-cal-ciso')).map(z => z.zone), ['US-CAL-CISO'])
  assert.equal(n, 1)
  await assert.rejects(() => g.find('n'), /two letters/)
})

it('without internet, looking for a region or a town says what to check, not "fetch failed"', async () => {
  const fetcher = async () => {
    throw new TypeError('fetch failed')
  }
  await assert.rejects(() => new GridCarbon({ fetcher }).find('new z'), /^Error: Electricity Maps couldn't be reached\. Check that/)
  await assert.rejects(() => new Weather({ fetcher }).find('Town'), /^Error: Open-Meteo couldn't be reached: is the Homebridge/)
})

it('the cleaner hours: none until three days are known, then the hours read and an estimate for the rest', () => {
  const e = mk()
  past(e, 2)
  morning(e)
  assert.equal(e.cleanDay(0, NOW), null)
  assert.equal(e.cleanNow(NOW), false)
  past(e, 10)
  const d = e.cleanDay(0, NOW)
  assert.deepEqual(d.best, { from: 11, to: 16 })
  assert.deepEqual(d.seen.indexOf(false), 13)
  assert.equal(d.g[18], 260)
  assert.equal(e.cleanNow(NOW), true)
  const s = e.cleanSummary(NOW)
  assert.equal(s.left, 210)
  assert.deepEqual(s.tomorrow.best, { from: 11, to: 16 })
  // no answer for two hours: it can't be said to be clean now
  assert.equal(e.cleanNow(NOW + 3 * 3600e3), false)
})

it('a day dirtier than usual moves the hours ahead up, less the further off they are', () => {
  const e = mk()
  past(e, 10)
  morning(e, 1.5)
  const d = e.cleanDay(0, NOW)
  assert.ok(d.g[13] > 110 && d.g[13] <= 120, `${d.g[13]}`)
  assert.ok(d.g[23] / 200 < d.g[13] / 80)
  assert.deepEqual(d.best, { from: 11, to: 16 })
})

it('a grid that hardly changes has no cleaner hours', () => {
  const e = mk()
  past(e, 10, () => Array.from({ length: 24 }).fill(100))
  e.noteCarbon({ g: 100 }, NOW)
  assert.equal(e.cleanDay(0, NOW).best, null)
  assert.equal(e.cleanNow(NOW), false)
})

it('weekends are compared with weekends once there are three of their days', () => {
  const e = mk()
  past(e, 14, i => SHAPE.map(g => ([0, 6].includes(new Date(NOW - i * DAY).getDay())
    ? g / 2
    : g)))
  assert.equal(e.usualCarbon('2026-11-21', NOW)[18], 130)
  assert.equal(e.usualCarbon('2026-11-20', NOW)[18], 260)
})

it('a new region starts its hours again', () => {
  const e = mk()
  past(e, 5)
  e.setSettings({
    clean: { zone: 'AU-NSW' },
  })
  assert.deepEqual(e.carbon, {})
})

it('cO2 by the hour it was used; with solar, only what came from the grid, and what the panels kept off', () => {
  const e = mk()
  past(e, 1)
  const k = dayKey(NOW - DAY)
  const h = Array.from({ length: 24 }).fill(0)
  h[12] = 2
  h[18] = 1
  const s = e.newSig('Dryer')
  e.energy[k] = {
    total: 3,
    h,
    apps: { [s.id]: 1 },
    ah: {
      [s.id]: h.map((_, i) => (i === 18
        ? 1
        : 0)),
    },
    other: 2,
  }
  const c = e.carbonTally([k])
  assert.equal(c.g, 2 * 80 + 260)
  assert.equal(c.apps[0].g, 260)
  // a day from before clean power was on isn't counted, and says so
  const before = dayKey(NOW - 2 * DAY)
  e.energy[before] = { total: 3, h, apps: {}, other: 3 }
  const both = e.carbonTally([k, before])
  assert.equal(both.g, c.g)
  assert.equal(both.kwh, 3)
  assert.equal(both.of, 6)
  // the panels made 1.5 of the 2 kWh at midday and sent 0.5 back
  e.settings.features.solar = true
  const at = (hour, v) => Array.from({ length: 24 }, (_, i) => (i === hour
    ? v
    : 0))
  Object.assign(e.energy[k], {
    imp: 2,
    impH: h.map((v, i) => (i === 12
      ? 1
      : v)),
    exp: 0.5,
    expH: at(12, 0.5),
    gen: 1.5,
    genH: at(12, 1.5),
  })
  const sun = e.carbonTally([k])
  assert.equal(sun.g, 80 + 260)
  assert.equal(sun.sun, 80)
  assert.equal(e.carbonTally([k]).of, 2)
  e.setSettings({
    features: { clean: false },
  })
  assert.equal(e.carbonTally([k]), null)
})

it('a tip to run a dryer in the cleaner hours, saying what that does to the cost', () => {
  const e = mk()
  past(e, 14)
  const s = e.newSig('Dryer', { icon: 'dry_cleaning' })
  for (let i = 1; i <= 20; i++) {
    const h = Array.from({ length: 24 }, (_, x) => (x === 18
      ? 2
      : 0.2))
    e.energy[dayKey(NOW - i * DAY)] = {
      total: 6.6,
      h,
      oh: h.map(() => 0.2),
      other: 4.6,
      apps: { [s.id]: 2 },
      ah: {
        [s.id]: h.map((_, x) => (x === 18
          ? 2
          : 0)),
      },
    }
  }
  const tip = () => insights(e, NOW).tips.find(t => t.key === `clean:${s.id}`)
  assert.equal(tip().co2Year, Math.round(2 * 0.18 * 365))
  assert.match(tip().text, /11:00 to 16:00/)
  assert.ok(!/cost/.test(tip().text))
  e.setSettings({
    tariff: {
      mode: 'tou',
      rate: 0.3,
      periods: [
        {
          name: 'Night',
          from: 17,
          to: 7,
          rate: 0.1,
          days: 'all',
        },
      ],
    },
  })
  assert.match(tip().text, /\$146 a year more/)
  e.setSettings({
    features: { clean: false },
  })
  assert.equal(tip(), undefined)
})

it('saved and read back; a backup brings the region and hours, never the key', () => {
  const e = mk()
  past(e, 5)
  e.noteCarbon({ g: 90, fossil: 10 }, NOW)
  e.save()
  const again = new Engine({ file: e.file, log: e.log })
  assert.deepEqual(again.carbon, e.carbon)
  assert.equal(again.settings.clean.key, KEY)
  const d = JSON.parse(JSON.stringify(e.toData()))
  d.settings.clean = { ...d.settings.clean, key: '' }
  const to = mk(false)
  importBackup(to, d)
  assert.equal(to.settings.clean.zone, 'NZ')
  assert.equal(to.cleanOn(), null)
  assert.equal(Object.keys(to.carbon).length, 6)
})

it('a tile of its own for Clean Power Now, only while it is ticked', () => {
  const e = mk()
  const h = new HapTiles({
    api: {},
    log: e.log,
    engine: e,
    pluginName: 'p',
    platformName: 'P',
  })
  assert.deepEqual(h.wanted().map(w => w.name), ['Clean Power Now'])
  for (let i = 1; i <= 10; i++) {
    e.carbon[dayKey(Date.now() - i * DAY)] = [...SHAPE]
  }
  e.noteCarbon({ g: 1 }, Date.now())
  assert.equal(h.alertOn({ flag: 'clean' }), 1)
  e.noteCarbon({ g: 900 }, Date.now())
  assert.equal(h.alertOn({ flag: 'clean' }), 0)
  e.setSettings({
    clean: { tile: false },
  })
  assert.deepEqual(h.wanted(), [])
})
