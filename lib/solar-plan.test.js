// "Would solar pay off?": the year's sunshine, this home's hours beside it, and what it's worth.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { it } from 'vitest'

import { fakeMeteo, sunAt } from '../test/fake-sun.js'
import { daysBack } from './engine-util.js'
import { Engine } from './engine.js'
import { importBackup } from './import.js'
import { azimuthOf, bestFacing, cleanSolarPlan, solarWorth, sunByDay, sunTrouble } from './solar-plan.js'
import { Weather } from './weather.js'

const quiet = {
  info() {},
  warn() {},
  error() {},
  debug() {},
}
function mk() {
  return new Engine({
    file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sunplan-')), 's.json'),
    log: quiet,
  })
}
const NOW = Date.UTC(2026, 11, 20, 3)
const fetcher = async url => fakeMeteo(url)
function flat(rate, rest = {}) {
  return {
    mode: 'single',
    rate,
    fixed: 0,
    tax: 0,
    taxIncl: true,
    periods: [],
    ...rest,
  }
}
const all = a => Object.values(a).flat().reduce((x, v) => x + v, 0)
// the same hour-by-hour use on each of the days before NOW
function home(days, hour = () => 0.5) {
  return Object.fromEntries(Array.from({ length: days }, (_, i) => {
    const h = Array.from({ length: 24 }, (_x, n) => hour(n))
    return [
      daysBack(NOW, i + 1),
      {
        total: h.reduce((a, b) => a + b, 0),
        h,
      },
    ]
  }))
}
function plan(o) {
  return cleanSolarPlan({
    on: true,
    place: 'Auckland, New Zealand',
    lat: -36.8,
    lon: 174.8,
    ...o,
  })
}

it('the settings: off without a place, the place to about 10 km, and nothing odd kept', () => {
  assert.equal(cleanSolarPlan(null).on, false)
  assert.equal(cleanSolarPlan({ on: true, place: 'Town' }).on, false, 'no position, so not on')
  const p = cleanSolarPlan({
    on: true,
    place: '<b>Town</b>\n',
    lat: -36.8485,
    lon: '174.7633',
    tilt: 400,
    facing: 'constructor',
    sell: -1,
    size: 'x',
    price: 9000,
  })
  assert.deepEqual([p.on, p.place, p.lat, p.lon], [true, 'bTown/b', -36.8, 174.8])
  assert.deepEqual([
    p.tilt,
    p.facing,
    p.sell,
    p.size,
    p.price,
    p.net,
  ], [25, '', 0, 0, 9000, false])
  assert.deepEqual(cleanSolarPlan(p), p, 'the same when read back')
})

it('panels face the equator, in Open-Meteo\'s own way of counting', () => {
  assert.equal(bestFacing(-36.8), 'N')
  assert.equal(bestFacing(51.5), 'S')
  assert.deepEqual(['N', 'E', 'S', 'W'].map(azimuthOf), [180, -90, 0, 90])
})

it('each value is the hour before its time, and a day that isn\'t all there is left out', () => {
  const noon = new Date(2026, 5, 10, 12).getTime() / 1000
  const start = new Date(2026, 5, 10).getTime() / 1000
  const times = Array.from({ length: 24 }, (_, i) => start + (i + 1) * 3600)
  const sun = sunByDay([...times, times[23] + 3600], [
    ...times.map(t => (t === noon
      ? 800
      : 0)),
    500,
  ])
  assert.deepEqual(Object.keys(sun), ['2026-06-10'])
  assert.equal(sun['2026-06-10'][11], 0.8, 'what ends at 12 was from 11')
  assert.equal(all(sun), 0.8)
  assert.deepEqual(sunByDay(times, times.map((_, i) => (i === 5 || i === 6
    ? null
    : 1))), {}, 'two hours missing')
})

it('a year is asked for in four parts, only once, with no more than the rough place and the roof', async () => {
  const asked = []
  let fail = true
  const w = new Weather({
    fetcher: async (url) => {
      asked.push(new URL(url))
      if (fail) { // the first try of one part doesn't get through
        fail = false
        throw new Error('timeout')
      }
      return fakeMeteo(url)
    },
  })
  const [a, b] = await Promise.all([
    w.sunYear(-36.8, 174.8, 25, 180, NOW),
    w.sunYear(-36.8, 174.8, 25, 180, NOW),
  ])
  assert.equal(a, b)
  assert.equal(asked.length, 5, 'four parts and one tried again')
  for (const u of asked) {
    assert.equal(u.host, 'archive-api.open-meteo.com')
    assert.deepEqual([
      ...u.searchParams.keys(),
    ].sort(), [
      'azimuth',
      'end_date',
      'hourly',
      'latitude',
      'longitude',
      'start_date',
      'tilt',
      'timeformat',
      'timezone',
    ])
    assert.ok((await (fakeMeteo(u)).text()).length < 60_000)
  }
  const days = Object.keys(a).sort()
  assert.ok(days.length >= 365 && days.length <= 368, String(days.length))
  assert.ok(days.at(-1) < '2026-12-15', 'the newest days aren\'t asked for')
  await w.sunYear(-36.8, 174.8, 25, 180, NOW + 864e5)
  assert.equal(asked.length, 5, 'kept')
  await w.sunYear(-36.8, 174.8, 40, 180, NOW + 864e5)
  assert.equal(asked.length, 9, 'another roof is another question')
})

it('when the sunshine can\'t be had it says so, and doesn\'t keep asking', async () => {
  let n = 0
  const w = new Weather({
    fetcher: async () => {
      n++
      throw new Error('no')
    },
  })
  await assert.rejects(w.sunYear(1, 1, 25, 0, NOW), /couldn't be reached/)
  await assert.rejects(w.sunYear(1, 1, 25, 0, NOW + 1000), /couldn't be reached/)
  assert.equal(n, 8)
  const holes = new Weather({
    fetcher: async () => ({
      ok: true,
      text: async () => '{"hourly":{"time":[1],"global_tilted_irradiance":[null]}}',
    }),
  })
  await assert.rejects(holes.sunYear(1, 1, 25, 0, NOW), /whole year/)
})

it('north is best in the south of the world and south in the north', async () => {
  const w = new Weather({ fetcher })
  for (const [lat, lon] of [
    [-36.8, 174.8],
    [-33.9, 151.2],
    [51.5, -0.1],
    [34.1, -118.2],
  ]) {
    const best = all(await w.sunYear(lat, lon, 25, azimuthOf(bestFacing(lat)), NOW))
    const worst = all(await w.sunYear(lat, lon, 25, azimuthOf(bestFacing(-lat)), NOW))
    assert.ok(best > worst * 1.15, `${lat}: ${best} against ${worst}`)
  }
  // east makes more before the sun is at its highest
  const noon = Date.UTC(2026, 2, 21, 12)
  assert.ok(sunAt(noon - 3 * 36e5, 0, 0, 30, azimuthOf('E')) > sunAt(noon - 3 * 36e5, 0, 0, 30, azimuthOf('W')))
})

it('what\'s used at home saves the home\'s own price, and what goes back earns the buy-back rate', () => {
  const key = daysBack(NOW, 1)
  // 1 kWh/m² at noon only; 3 kW then make 2.16 kWh of which at most 1 is used, less what bursts miss
  const sun = {
    [key]: Array.from({ length: 24 }, (_, h) => (h === 12
      ? 1
      : 0)),
  }
  const energy = home(20, h => (h === 12
    ? 1
    : 0.1))
  const go = (o, tariff = flat(0.3)) => solarWorth({
    sun,
    energy,
    plan: plan(o),
    tariff,
  }).sizes[0]
  const a = go({ sell: 0.1 })
  assert.ok(Math.abs(a.made.mid / 365 - 2.16) < 1e-9)
  assert.ok(Math.abs(a.self.mid / 365 - 0.9) < 1e-9)
  assert.ok(Math.abs(a.saved.mid / 365 - (0.9 * 0.3 + 1.26 * 0.1)) < 1e-9)
  assert.ok(a.saved.lo < a.saved.mid && a.saved.mid < a.saved.hi)
  // a dearer hour counts at its own price, tax included
  const tou = {
    mode: 'tou',
    rate: 0.2,
    fixed: 0,
    tax: 10,
    taxIncl: false,
    periods: [
      {
        name: 'Noon',
        from: 12,
        to: 13,
        rate: 0.5,
        days: 'all',
      },
    ],
  }
  assert.ok(Math.abs(go({}, tou).saved.mid / 365 - 0.9 * 0.55) < 1e-9)
  // net metering: taken off what was bought (3.3 - 0.9 = 2.4 kWh a day here), and only what's over that is paid for
  assert.ok(Math.abs(go({ net: true, sell: 0.1 }).saved.mid / 365 - (0.9 + 1.26) * 0.3) < 1e-9)
  const eight = solarWorth({
    sun,
    energy,
    plan: plan({ net: true, sell: 0.1 }),
    tariff: flat(0.3),
  }).sizes[2]
  assert.ok(Math.abs(eight.saved.mid / 365 - (3.3 * 0.3 + (5.76 - 3.3) * 0.1)) < 1e-9)
  assert.equal(solarWorth({
    sun,
    energy,
    plan: plan(),
    tariff: flat(0),
  }).sizes[0].saved, null, 'no plan, no money')
})

it('a quote is paid back in a range of years, after the rebate', () => {
  const sun = {
    [daysBack(NOW, 1)]: Array.from({ length: 24 }, (_, h) => (h > 8 && h < 16
      ? 0.6
      : 0)),
  }
  const go = o => solarWorth({
    sun,
    energy: home(20),
    plan: plan({ sell: 0.1, ...o }),
    tariff: flat(0.3),
  })
  const R = go({ size: 6.6, price: 14000, rebate: 2000 })
  assert.deepEqual(R.sizes.map(x => x.kw), [3, 5, 6.6, 8])
  const q = R.sizes.find(x => x.quoted)
  assert.ok(Math.abs(q.years.lo - 12000 / q.saved.hi) < 1e-9)
  assert.ok(q.years.lo < q.years.hi)
  assert.equal(R.sizes.filter(x => x.years).length, 1, 'only the size it was for')
  assert.deepEqual(go({ size: 5 }).sizes.map(x => [x.kw, x.years]), [
    [3, null],
    [5, null],
    [8, null],
  ], 'no price')
})

it('with a short history it says rough, and fills the year from the average day', async () => {
  const sun = await new Weather({ fetcher }).sunYear(-36.8, 174.8, 25, 180, NOW)
  const go = energy => solarWorth({
    sun,
    energy,
    plan: plan(),
    tariff: flat(0.3),
  })
  assert.deepEqual(go(home(6)), { days: 6, need: 7 })
  const short = go(home(40))
  assert.equal(short.rough, true)
  assert.equal(short.days, 35, 'the newest five have no sunshine yet')
  assert.ok(Math.abs(short.use - 12 * 365) < 15)
  const long = go(home(400))
  assert.equal(long.rough, false)
  assert.ok(Math.abs(long.sizes[0].saved.mid - short.sizes[0].saved.mid) < 1, 'the same home either way')
  // only a day's total is known: shared out like an average day
  const energy = home(400)
  for (const k of Object.keys(energy).slice(50)) energy[k] = { total: 24 }
  assert.ok(go(energy).use > long.use * 1.7)
})

it('switching it on needs a place, turns Costs on, and is kept by a restart and a backup', () => {
  const e = mk()
  assert.equal(e.settings.solarPlan.on, false, 'off on a new install')
  assert.throws(() => e.setSolarPlan({ on: true }), /Find your town/)
  e.setSolarPlan({
    on: true,
    place: 'Town, Country',
    lat: -36.84,
    lon: 174.76,
    size: 5,
    price: 12000,
  })
  assert.equal(e.settings.features.costs, true)
  e.save()
  const f = JSON.parse(fs.readFileSync(e.file, 'utf8'))
  assert.equal(f.settings.solarPlan.lat, -36.8)
  const again = new Engine({ file: e.file, log: quiet })
  assert.deepEqual(again.settings.solarPlan, e.settings.solarPlan)
  const other = mk()
  importBackup(other, f)
  assert.deepEqual(other.settings.solarPlan, e.settings.solarPlan)
  e.setSolarPlan({ on: false })
  assert.deepEqual([e.settings.solarPlan.on, e.settings.solarPlan.size], [false, 5], 'off, with what was typed kept')
})

it('the pictures\' figures add up, for the size in the quote or else 5 kW', async () => {
  const sun = await new Weather({ fetcher }).sunYear(-36.8, 174.8, 25, 180, NOW)
  const go = o => solarWorth({
    sun,
    energy: home(400),
    plan: plan({ sell: 0.1, ...o }),
    tariff: flat(0.3),
  })
  const R = go()
  const S = R.show
  assert.equal(S.kw, 5)
  assert.equal(go({ size: 6.6 }).show.kw, 6.6)
  const five = R.sizes[1]
  const same = (a, b) => assert.ok(Math.abs(a - b) < 1e-6 * Math.max(1, b), `${a} ${b}`)
  same(S.made, five.made.mid)
  same(S.self + S.back, S.made)
  same(S.self + S.bought, R.use)
  same(S.saved + S.earned, five.saved.mid)
  const day = a => a.reduce((x, v) => x + v, 0)
  same(day(S.days.year.made) * 365, S.made)
  same(day(S.days.year.self) * 365, S.self)
  assert.ok([12, 1, 2].includes(S.days.high.month) && [5, 6, 7].includes(S.days.low.month), 'summer and winter of the south')
  assert.ok(day(S.days.high.made) > day(S.days.low.made))
})

it('a battery keeps spare sun for later, and is worth the price of power less what that sun would have been paid', () => {
  // 5 kW makes 7.2 kWh at noon; the home uses 1 kWh, at 20:00 only
  const keys = Array.from({ length: 10 }, (_, i) => daysBack(NOW, i + 1))
  const sun = Object.fromEntries(keys.map(k => [
    k,
    Array.from({ length: 24 }, (_, h) => (h === 12
      ? 2
      : 0)),
  ]))
  const energy = home(20, h => (h === 20
    ? 1
    : 0))
  const go = (o, tariff = flat(0.3)) => solarWorth({
    sun,
    energy,
    plan: plan({ sell: 0.1, ...o }),
    tariff,
  })
  const R = go({ battery: 10, batteryPrice: 1000 })
  const B = R.battery
  assert.ok(Math.abs(B.stored / 365 - 1) < 1e-9, 'all of the evening')
  assert.ok(B.extra.mid > 0 && B.extra.mid < 365 * (0.3 - 0.1 / 0.9) + 1, 'what it loses on the way is counted')
  assert.ok(B.years.lo <= B.years.hi)
  assert.deepEqual(R.sizes, go({}).sizes, 'the table stays as it is without one')
  assert.equal(go({}).battery, null)
  assert.ok(Math.abs(go({ battery: 1 }).battery.stored / 365 - 0.45) < 1e-9, 'no more than it can take in an hour, less what is lost')
  // nothing gained when what goes back is worth as much
  assert.ok(go({ battery: 10, net: true }).battery.extra.hi < 1)
  assert.equal(go({ battery: 10, batteryPrice: 1000, net: true }).battery.years, null)
  assert.equal(go({ battery: 10 }, flat(0)).battery.extra, null)
  // everything made is used, stored, sent back or lost in the battery
  const S = R.show
  assert.ok(S.made > S.self + S.stored + S.back)
  assert.ok(Math.abs(S.bought) < 1e-9)
  assert.ok(S.saved < 1e-9 && Math.abs(S.kept / 365 - 0.3) < 1e-9, 'what the battery saved is its own')
})

it('a computer set to another time zone than the town\'s is noticed', () => {
  const go = noon => solarWorth({
    sun: {
      [daysBack(NOW, 1)]: Array.from({ length: 24 }, (_, h) => (h === noon
        ? 1
        : 0)),
    },
    energy: home(20),
    plan: plan(),
    tariff: flat(0.3),
  }).clock
  assert.deepEqual([12, 15, 0, 21].map(go), [true, true, false, false])
})

it('it always asks for the last year, whenever that is', async () => {
  for (const [now, first, last] of [
    [
      Date.UTC(2027, 9, 28),
      '2026-10-',
      '2027-10-22',
    ],
    [
      Date.UTC(2029, 0, 1),
      '2027-12-',
      '2028-12-26',
    ], // after a leap year
  ]) {
    const asked = []
    const w = new Weather({
      fetcher: async (url) => {
        asked.push(new URL(url).searchParams)
        return fakeMeteo(url)
      },
    })
    const days = Object.keys(await w.sunYear(-36.8, 174.8, 25, 180, now)).sort()
    assert.ok(days.length >= 365, String(days.length))
    assert.ok(asked.map(q => q.get('start_date')).sort()[0].startsWith(first))
    assert.equal(asked.map(q => q.get('end_date')).sort().at(-1), last)
    await w.sunYear(-36.8, 174.8, 25, 180, now + 6 * 864e5)
    assert.equal(asked.length, 4, 'kept for a week')
    await w.sunYear(-36.8, 174.8, 25, 180, now + 8 * 864e5)
    assert.equal(asked.length, 8, 'then asked for again')
  }
})

it('says whether Open-Meteo is only having a bad moment, or has stopped supplying the sunshine', async () => {
  let answer = fakeMeteo
  const w = new Weather({
    fetcher: async url => answer(url),
  })
  const ask = at => w.sunYear(-36.8, 174.8, 25, 180, at).then(() => null, e => e)
  const sun = await w.sunYear(-36.8, 174.8, 25, 180, NOW)
  const later = NOW + 8 * 864e5
  answer = () => ({ ok: false, status: 503 })
  const busy = await ask(later)
  assert.equal(busy.sun, sun, 'the last good year is still there to show')
  assert.equal(sunTrouble(busy, later, later), 'short')
  assert.equal(sunTrouble(busy, later, later + 4 * 864e5), 'stopped')
  for (const [n, gone] of [
    () => ({ ok: false, status: 404 }),
    () => ({ ok: false, status: 410 }),
    () => ({
      ok: true,
      text: async () => '{"something":"else"}',
    }),
  ].entries()) {
    answer = gone
    assert.equal(sunTrouble(await ask(later + (n + 1) * 864e5), later, later), 'changed')
  }
  answer = () => ({ ok: false, status: 429 })
  assert.equal(sunTrouble(await ask(later + 5 * 864e5), later, later), 'short', 'asked too often is not stopped')
  answer = fakeMeteo
  assert.equal(await ask(later + 6 * 864e5), null, 'and it comes back by itself')
  assert.equal((await new Weather({
    fetcher: async () => ({ ok: false, status: 404 }),
  }).sunYear(1, 1, 25, 0, NOW).catch(e => e)).sun, null)
})

it('when it stopped is kept over a restart', () => {
  const e = mk()
  e.setSolarPlan({
    on: true,
    place: 'Town',
    lat: 1,
    lon: 1,
  })
  e.noteSun(NOW)
  e.save()
  assert.equal(new Engine({ file: e.file, log: quiet }).settings.solarPlan.since, NOW)
  e.noteSun(0)
  assert.equal(e.settings.solarPlan.since, 0)
})

it('it and the weather are switched on and off apart from each other', () => {
  const e = mk()
  e.setSolarPlan({
    on: true,
    place: 'Town',
    lat: 1,
    lon: 1,
  })
  assert.equal(e.settings.weather.on, false, 'the weather stays off')
  e.setSettings({
    weather: {
      on: true,
      place: 'Other',
      lat: 2,
      lon: 2,
    },
  })
  assert.equal(e.settings.solarPlan.place, 'Town', 'each has its own town')
  e.setSettings({
    weather: { on: false },
  })
  assert.equal(e.settings.solarPlan.on, true)
  e.setSettings({
    weather: { on: true },
  })
  e.setSolarPlan({ on: false })
  assert.equal(e.settings.weather.on, true)
})

it('after a 429 or another no, Open-Meteo isn\'t asked again at once, and is left longer after each try', async () => {
  for (const status of [429, 400]) {
    let asked = 0
    const w = new Weather({
      fetcher: async () => {
        asked++
        return { ok: false, status }
      },
    })
    const ask = at => w.sunYear(1, 1, 25, 0, NOW + at).catch(e => e)
    await ask(0)
    assert.equal(asked, 4, 'each part once, not twice')
    const tries = []
    for (let m = 1; m <= 24 * 60; m++) {
      const was = asked
      await ask(m * 60e3)
      if (asked > was) {
        tries.push(m)
      }
    }
    assert.deepEqual(tries, [10, 30, 70, 150, 310, 630, 1270])
  }
  // no answer at all: a second go at once, as it may only have been slow
  let asked = 0
  const w = new Weather({
    fetcher: async () => {
      asked++
      throw new Error('timeout')
    },
  })
  await w.sunYear(1, 1, 25, 0, NOW).catch(e => e)
  assert.equal(asked, 8)
  // the daily temperatures wait longer each time too, and a good answer starts it over
  let status = 429
  asked = 0
  const t = new Weather({
    fetcher: async (url) => {
      asked++
      return status
        ? { ok: false, status }
        : {
            ok: true,
            text: async () => JSON.stringify({
              daily: {
                time: ['2026-12-20'],
                temperature_2m_mean: [18],
              },
            }),
            url,
          }
    },
  })
  for (const m of [0, 9, 11, 29, 31]) await t.temps(1, 1, NOW + m * 60e3)
  assert.equal(asked, 3, 'at 0, 11 and 31 minutes')
  status = 0
  assert.equal((await t.temps(1, 1, NOW + 72 * 60e3)).error, null)
  assert.equal(t.failed, null)
})
