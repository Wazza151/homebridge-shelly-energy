// The week-ahead forecast and the weather it can allow for.
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'

import { it } from 'vitest'

import { cleanWeather } from './engine-shared.js'
import { Engine } from './engine.js'
import { forecastDay, median, shiftKey, weekAhead } from './forecast.js'
import { Weather } from './weather.js'

const TODAY = '2026-06-29' // a Monday
function past(days, kwh) {
  const energy = {}
  for (let i = 1; i <= days; i++) {
    const key = shiftKey(TODAY, -i)
    const total = kwh(i, key)
    energy[key] = {
      total,
      h: Array.from({ length: 24 }).fill(total / 24),
    }
  }
  return energy
}
const plan = { rate: 0.3, fixed: 1, periods: [] }

it('each day is the middle of its own weekday, so one big EV charge doesn\'t move it', () => {
  // Sundays use 20, other days 10; one Monday had a 60 kWh charge
  const energy = past(35, i => (i === 14
    ? 70
    : i % 7 === 1
      ? 20
      : 10))
  const f = weekAhead({ energy, tariff: plan, today: TODAY })
  assert.equal(f.days.length, 7)
  assert.equal(f.days[0].kwh, 10)
  assert.equal(f.days[6].kwh, 20)
  assert.ok(Math.abs(f.days[0].cost - (10 * 0.3 + 1)) < 1e-9, 'the plan\'s rate and daily charge')
  assert.equal(f.last.length, 7)
  assert.ok(f.last.every(d => d.after), 'nothing was kept yet, so it is worked out and says so')
  assert.equal(median([3, 1, 2, 10]), 2.5)
})

it('no forecast before two weeks of readings', () => {
  const f = weekAhead({
    energy: past(13, () => 10),
    tariff: plan,
    today: TODAY,
  })
  assert.deepEqual([f.days.length, f.have, f.need], [0, 13, 14])
})

it('colder days forecast more once the home has shown it does', () => {
  const temps = {}
  const energy = past(42, (i, key) => {
    temps[key] = 5 + (i % 5) * 3
    return 10 + Math.max(0, 15.5 - temps[key])
  })
  const mild = forecastDay(energy, plan, TODAY, TODAY, { ...temps, [TODAY]: 16 })
  const cold = forecastDay(energy, plan, TODAY, TODAY, { ...temps, [TODAY]: 2 })
  assert.ok(cold.kwh > mild.kwh + 5, `${cold.kwh} ${mild.kwh}`)
  assert.equal(forecastDay(energy, plan, TODAY, TODAY).adjust, 0, 'no weather, no change')
})

it('the first forecast for a day is the one kept and compared', () => {
  const e = new Engine({
    file: path.join(os.tmpdir(), 'he-none', 'state.json'),
    log: {
      info() {},
      warn() {},
      error() {},
    },
  })
  e.fromData({})
  const now = new Date(2026, 5, 29, 9).getTime()
  e.energy = past(35, () => 10)
  e.recordForecast(now)
  assert.equal(e.forecasts[TODAY].kwh, 10)
  e.energy = past(35, () => 30)
  e.recordForecast(now)
  assert.equal(e.forecasts[TODAY].kwh, 10)
  e.energy[TODAY] = { total: 12 }
  const said = e.weekAhead(new Date(2026, 6, 6, 9).getTime()).last.find(d => d.key === TODAY)
  assert.deepEqual([said.forecast, said.used, said.after], [10, 12, false])
  e.fromData(JSON.parse(JSON.stringify(e.toData())))
  assert.equal(e.forecasts[TODAY].kwh, 10, 'kept across a restart')
})

it('the weather is off without a town, and its position is rounded', () => {
  assert.deepEqual(cleanWeather({ on: true }), {
    on: false,
    place: '',
    lat: null,
    lon: null,
  })
  assert.deepEqual(cleanWeather({
    on: true,
    place: 'Town',
    lat: -36.9612,
    lon: 174.9123,
  }), {
    on: true,
    place: 'Town',
    lat: -37,
    lon: 174.9,
  })
})

it('a reply from Open-Meteo is reused, and a failure keeps the last one', async () => {
  const asked = []
  let ok = true
  const w = new Weather({
    fetcher: async (url) => {
      asked.push(url)
      const body = url.includes('geocoding')
        ? {
            results: [
              {
                name: 'Town',
                country: 'NZ',
                latitude: -36.96,
                longitude: 174.91,
              },
            ],
          }
        : {
            daily: {
              time: [TODAY],
              temperature_2m_mean: [11.5],
            },
          }
      return {
        ok,
        status: 500,
        text: async () => JSON.stringify(body),
      }
    },
  })
  assert.deepEqual(await w.find('Town'), [
    { place: 'Town, NZ', lat: -37, lon: 174.9 },
  ])
  await assert.rejects(() => w.find('a'), /two letters/)
  assert.equal((await w.temps(-37, 174.9, 0)).temps[TODAY], 11.5)
  await w.temps(-37, 174.9, 60e3)
  assert.equal(asked.length, 2)
  ok = false
  const b = await w.temps(-37, 174.9, 4 * 3600e3)
  assert.equal(b.temps[TODAY], 11.5)
  assert.match(b.error, /500/)
  assert.ok(asked.every(u => u.startsWith('https://') && u.includes('open-meteo.com')))
})
