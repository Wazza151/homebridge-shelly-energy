import assert from 'node:assert/strict'

import { it } from 'vitest'

import { liveFlow } from './live-flow.js'

it('no solar: the home and the power company, and no sky', () => {
  const f = liveFlow({ use: 1400, grid: 1400 })
  assert.deepEqual(f, {
    use: 1400,
    grid: 1400,
    sun: null,
    bat: null,
    solar: false,
    least: false,
    sky: null,
    say: ['', ''],
  })
  assert.equal(liveFlow({ use: 500, grid: 500, sun: 900 }).sun, null, 'a clamp left set with Solar off says nothing')
})

it('sunny: the panels run the home and the rest goes back', () => {
  const f = liveFlow({
    use: 1100,
    grid: -2100,
    sun: 3200,
    solar: true,
  })
  assert.equal(f.sky, 'sun')
  assert.deepEqual(f.say, ['The sun is running your home.', '2.1 kW is going back.'])
})

it('some sun: a share, and the rest bought; at night all of it is bought', () => {
  assert.deepEqual(liveFlow({
    use: 1900,
    grid: 1300,
    sun: 600,
    solar: true,
  }).say, ['The sun is covering about 32%.', 'The rest is bought.'])
  const night = liveFlow({
    use: 400,
    grid: 400,
    sun: 0,
    solar: true,
    hour: 22,
  })
  assert.deepEqual(night.say, ['All of your power is being bought.', ''])
  assert.equal(night.sky, 'moon')
  assert.equal(liveFlow({
    use: 400,
    grid: 400,
    sun: 4,
    solar: true,
    hour: 12,
  }).sky, 'cloud')
})

it('solar with no clamp: what the home uses isn\'t known while power goes back', () => {
  const out = liveFlow({ use: 0, grid: -900, solar: true })
  assert.equal(out.use, null)
  assert.deepEqual(out.say, ['Your panels are making more than you use.', '900 W is going back.'])
  const buying = liveFlow({ use: 700, grid: 700, solar: true })
  assert.equal(buying.use, 700)
  assert.equal(buying.least, true)
})

it('no battery is measured yet: left out, not shown as zero', () => {
  assert.equal(liveFlow({
    use: 400,
    grid: 400,
    sun: 0,
    solar: true,
  }).bat, null)
})

it('a battery, once one is measured: giving, and charging', () => {
  assert.deepEqual(liveFlow({
    use: 2100,
    grid: 600,
    sun: 0,
    bat: 1500,
    solar: true,
    hour: 20,
  }).say, ['The battery is covering about 71%.', 'The rest is bought.'])
  assert.deepEqual(liveFlow({
    use: 1000,
    grid: 0,
    sun: 400,
    bat: 600,
    solar: true,
  }).say, ['The sun and the battery are running your home.', ''])
  assert.deepEqual(liveFlow({
    use: 1000,
    grid: -500,
    sun: 3000,
    bat: -1500,
    solar: true,
  }).say, ['The sun is running your home.', '1.5 kW is charging the battery. 500 W is going back.'])
})

it('a clamp\'s noise isn\'t power moving, and a home using nothing divides by nothing', () => {
  const f = liveFlow({
    use: 0,
    grid: -6,
    sun: 8,
    solar: true,
  })
  assert.equal(f.grid, 0)
  assert.equal(f.sun, 0)
  assert.ok(!f.say.join('').includes('NaN'))
})
