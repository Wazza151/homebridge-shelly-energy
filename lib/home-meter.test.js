// Checks carried over from the original author's tests: the whole-home meter.

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { it } from 'vitest'

import { Engine } from './engine.js'
import { HomeMeter, MeterTotals } from './home-meter.js'

const METER = 'uuid:shelly-home-energy:home-meter'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'he-hm-'))

const log = {
  info() {},
  warn() {},
  error() {},
  debug() {},
}

function fakeApi({ meterType = true } = {}) {
  const calls = []
  const fake = { calls, delay: 0 }
  const matter = {
    deviceTypes: meterType
      ? { ElectricalMeter: 'meter' }
      : {},
    uuid: {
      generate: seed => `uuid:${seed}`,
    },
    registerPlatformAccessories: async (plugin, platform, list) => {
      await new Promise(r => setTimeout(r, fake.delay || 0))
      calls.push(['register', plugin, platform, list[0]])
    },
    unregisterPlatformAccessories: async (plugin, platform, list) => calls.push([
      'unregister',
      plugin,
      platform,
      list[0].UUID,
    ]),
    updatePlatformAccessories: async list => calls.push(['rename', list[0]]),
    updateAccessoryState: async (uuid, cluster, state) => calls.push(['update', uuid, cluster, state]),
  }
  fake.api = { matter }
  return fake
}

async function tick(m, { p, wh, source = 'host|auto' }) {
  m.reading(p, wh, source)
  m.lastPowerAt = m.lastEnergyAt = 0 // every flush sends, as if 5 s and 60 s had passed
  await m.flush()
}

async function meterFor(dir, fake) {
  const m = new HomeMeter({
    api: fake.api,
    log,
    dir,
    pluginName: 'P',
    platformName: 'PL',
    name: 'Home Meter',
  })
  m.start()
  clearInterval(m.timer)
  m.timer = setInterval(() => {}, 1 << 30) // flush() is called by hand here
  return m
}

const dir = tmp()
const fake = fakeApi()
const m = await meterFor(dir, fake)

fake.delay = 60

m.reading(900, 300, 's')

await Promise.all([
  m.flush(),
  m.flush(),
  m.flush(),
])

assert.equal(fake.calls.filter(c => c[0] === 'register').length, 1, 'registered once')

m.stop()

it('registration waits for the energy count, then publishes watts and energy in milli-units', async () => {
  const dir = tmp()
  const fake = fakeApi()
  const m = await meterFor(dir, fake)
  // the energy cluster waits for the Shelly's count: no registration until it's known (or 6 readings have gone by)
  await tick(m, { p: 1200, wh: null })
  await tick(m, { p: 1210, wh: null })
  assert.equal(fake.calls.length, 0, 'nothing published before the energy count is known')
  await tick(m, { p: 1220, wh: 5000 })
  const [reg] = fake.calls
  assert.equal(reg[0], 'register')
  assert.equal(reg[1], 'P')
  assert.equal(reg[2], 'PL')
  assert.equal(reg[3].UUID, 'uuid:shelly-home-energy:home-meter')
  assert.equal(reg[3].deviceType, 'meter')
  assert.equal(reg[3].displayName, 'Home Meter')
  assert.equal(reg[3].clusters.electricalPowerMeasurement.activePower, 1_220_000, 'watts become milliwatts')
  assert.equal(reg[3].clusters.electricalEnergyMeasurement.cumulativeEnergyImported.energy, 5_000_000, 'Wh become mWh')
  m.stop()
})

it('updates send negative watts while exporting, and the energy as it grows', async () => {
  const dir = tmp()
  const fake = fakeApi()
  const m = await meterFor(dir, fake)
  await tick(m, { p: 800, wh: 1000 })
  fake.calls.length = 0
  await tick(m, { p: -150, wh: 1040 }) // negative: exporting
  const power = fake.calls.find(c => c[2] === 'electricalPowerMeasurement')
  const energy = fake.calls.find(c => c[2] === 'electricalEnergyMeasurement')
  assert.equal(power[3].activePower, -150_000)
  assert.equal(energy[3].cumulativeEnergyImported.energy, 1_040_000)
  m.stop()
})

it('a counter reset on the Shelly carries on from the old total, once the new count has lasted a minute', async () => {
  const dir = tmp()
  const fake = fakeApi()
  const m = await meterFor(dir, fake)
  const sent = () => fake.calls.filter(c => c[2] === 'electricalEnergyMeasurement').at(-1)[3].cumulativeEnergyImported.energy
  await tick(m, { p: 500, wh: 5000 })
  await tick(m, { p: 500, wh: 5100 })
  for (let i = 0; i < 12; i++) {
    await tick(m, { p: 500, wh: 20 + i })
    assert.equal(sent(), 5100 * 1000, 'the total never goes back')
  }
  await tick(m, { p: 500, wh: 41 }) // 10 more than the last count of that minute
  assert.equal(sent(), 5110 * 1000, 'the new count is followed')
  m.stop()
})

it('a count that is too low for a moment doesn\'t add the whole count again', () => {
  for (const low of [0, 20, 8_999_999]) {
    const t = new MeterTotals(path.join(tmp(), 'home-meter-totals.json'))
    t.add('a', 9_000_000)
    assert.equal(t.add('a', low), 9_000_000)
    assert.equal(t.add('a', low), 9_000_000)
    assert.equal(t.add('a', 9_000_010), 9_000_010, `after a count of ${low}`)
  }
})

it('low counts now and then are never taken for a reset', () => {
  const t = new MeterTotals(path.join(tmp(), 'home-meter-totals.json'))
  for (let i = 0; i < 40; i++) {
    t.add('a', 9_000_000 + i)
    t.add('a', 0)
  }
  assert.equal(t.add('a', 9_000_040), 9_000_040)
})

it('totals survive a restart and a change of clamps does not jump', () => {
  const file = path.join(tmp(), 'home-meter-totals.json')
  let t = new MeterTotals(file)
  assert.equal(t.add('a', 1000), 1000)
  assert.equal(t.add('a', 1500), 1500)
  t.save()
  t = new MeterTotals(file)
  assert.equal(t.add('a', 1520), 1520, 'reloaded from disk, counts on from the saved count')
  assert.equal(t.add('b', 90000), 1520, 'a new clamp starts following it without a jump')
  assert.equal(t.add('b', 90010), 1530)
  t.save()
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).import.total, 1530)
})

it('blanks the live power when the Shelly can\'t be read', async () => {
  const dir = tmp()
  const fake = fakeApi()
  const m = await meterFor(dir, fake)
  await tick(m, { p: 900, wh: 300 })
  fake.calls.length = 0
  m.blank()
  await new Promise(r => setImmediate(r))
  const last = fake.calls.at(-1)
  assert.equal(last[2], 'electricalPowerMeasurement')
  assert.equal(last[3].activePower, null, 'no reading is better than a stale one')
  m.stop()
})

it('homebridge without the electrical meter type: starts nothing and publishes nothing', async () => {
  const fake = fakeApi({ meterType: false })
  const dir = tmp()
  const m = new HomeMeter({
    api: fake.api,
    log,
    dir,
    pluginName: 'P',
    platformName: 'PL',
  })
  assert.equal(m.start(), false, 'Homebridge 2.4: no meter type, nothing published')
  await tick(m, { p: 100, wh: 10 })
  assert.equal(fake.calls.length, 0)
})

it('turned off in config: never starts', () => {
  const fake = fakeApi()
  const m = new HomeMeter({
    api: fake.api,
    log,
    dir: tmp(),
    pluginName: 'P',
    platformName: 'PL',
    enabled: false,
  })
  assert.equal(m.start(), false)
  m.reading(100, 10, 's')
  assert.equal(m.latest, null)
})

it('a corrupt totals file starts the count again instead of stopping the meter', () => {
  const file = path.join(tmp(), 'home-meter-totals.json')
  fs.writeFileSync(file, '{not json')
  const t = new MeterTotals(file)
  assert.equal(t.broken, true)
  assert.equal(t.add('a', 700), 700)
  t.save()
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).import.total, 700)
})

it('turned off: the meter is removed from Apple Home', async () => {
  const fake = fakeApi()
  const m = new HomeMeter({
    api: fake.api,
    log,
    dir: tmp(),
    pluginName: 'P',
    platformName: 'PL',
    enabled: false,
  })
  assert.equal(m.start(), false)
  await new Promise(r => setImmediate(r))
  assert.deepEqual(fake.calls, [
    [
      'unregister',
      'P',
      'PL',
      'uuid:shelly-home-energy:home-meter',
    ],
  ], 'turned off: removed from Apple Home')
})

it('turning the meter off removes it at once, and on again starts it', async () => {
  // the settings page: turning it off removes it, on again republishes it, renaming republishes it under the new name
  const dir = tmp()
  const fake = fakeApi()
  const m = new HomeMeter({
    api: fake.api,
    log,
    dir,
    pluginName: 'P',
    platformName: 'PL',
    name: 'Home Meter',
  })
  m.start()
  clearInterval(m.timer)
  m.timer = setInterval(() => {}, 1 << 30)
  await tick(m, { p: 600, wh: 100 })
  assert.equal(m.status().published, true)
  m.configure({ on: false, name: 'Home Meter' })
  await new Promise(r => setImmediate(r))
  assert.equal(m.running, false, 'stopped at once')
  assert.equal(fake.calls.at(-1)[0], 'unregister', 'removed from Apple Home at once')
  m.configure({ on: true, name: 'Home Meter' })
  assert.equal(m.running, true, 'running again')
  m.stop()
})

it('renaming on the settings page renames the meter in place', async () => {
  const dir = tmp()
  const fake = fakeApi()
  const m = new HomeMeter({
    api: fake.api,
    log,
    dir,
    pluginName: 'P',
    platformName: 'PL',
    name: 'Home Meter',
  })
  m.start()
  clearInterval(m.timer)
  m.timer = setInterval(() => {}, 1 << 30)
  await tick(m, { p: 600, wh: 100 })
  fake.calls.length = 0
  m.configure({ on: true, name: 'Kitchen view' })
  await tick(m, { p: 610, wh: 101 })
  assert.deepEqual(fake.calls.find(c => c[0] === 'rename'), [
    'rename',
    { UUID: METER, displayName: 'Kitchen view' },
  ], 'renamed in place')
  assert.ok(!fake.calls.some(c => ['register', 'unregister'].includes(c[0])), 'it stays the same meter')
  m.stop()
})

it('before the plugin starts, a settings change is only remembered', () => {
  const fake = fakeApi()
  const m = new HomeMeter({
    api: fake.api,
    log,
    dir: tmp(),
    pluginName: 'P',
    platformName: 'PL',
  })
  m.configure({ on: false, name: 'Later' })
  assert.equal(m.enabled, false)
  assert.equal(m.name, 'Later')
  assert.equal(fake.calls.length, 0, 'nothing sent to Apple Home before the plugin starts')
})

it('the engine keeps the meter settings: first-run defaults from config, changed from the page', () => {
  const dir = tmp()
  const e = new Engine({
    file: path.join(dir, 'state.json'),
    log,
    defaults: {
      homeMeter: { on: false, name: 'From config' },
    },
  })
  assert.deepEqual(e.settings.homeMeter, { on: false, name: 'From config' })
  let fired = 0
  e.on('homeMeter', () => fired++)
  e.setSettings({
    homeMeter: { on: true, name: '  Garage  ' },
  })
  assert.deepEqual(e.settings.homeMeter, { on: true, name: 'Garage' })
  assert.equal(fired, 1, 'the meter is told about the change')
  const e2 = new Engine({
    file: path.join(tmp(), 'state.json'),
    log,
  })
  assert.deepEqual(e2.settings.homeMeter, { on: true, name: 'Home Meter' }, 'on and named by default')
})

it('turning off during a slow registration: the meter is still removed', async () => {
  // Matter is slow: the meter is turned off while its registration is still under way. The removal must come after it.
  const dir = tmp()
  const fake = fakeApi()
  const m = new HomeMeter({
    api: fake.api,
    log,
    dir,
    pluginName: 'P',
    platformName: 'PL',
    name: 'Home Meter',
  })
  m.start()
  clearInterval(m.timer)
  m.timer = setInterval(() => {}, 1 << 30)
  m.reading(600, 100, 's')
  fake.delay = 80
  const f = m.flush()
  m.configure({ on: false, name: 'Home Meter' })
  await f
  await new Promise(r => setTimeout(r, 20))
  assert.equal(m.registered, false)
  assert.equal(fake.calls.at(-1)[0], 'unregister', 'the removal came after the registration')
  assert.equal(fake.calls.filter(c => c[0] === 'register').length, 1)
})

it('renamed during a slow registration: the meter ends up under the new name', async () => {
  // renamed while the first registration is under way: it ends up under the new name
  const dir = tmp()
  const fake = fakeApi()
  const m = new HomeMeter({
    api: fake.api,
    log,
    dir,
    pluginName: 'P',
    platformName: 'PL',
    name: 'Home Meter',
  })
  m.start()
  clearInterval(m.timer)
  m.timer = setInterval(() => {}, 1 << 30)
  m.reading(600, 100, 's')
  fake.delay = 80
  const f = m.flush()
  m.configure({ on: true, name: 'Garage' })
  await f
  fake.delay = 0
  m.lastPowerAt = m.lastEnergyAt = 0
  await m.flush()
  m.stop()
  assert.equal(fake.calls.filter(c => c[0] === 'register').length, 1)
  assert.equal(fake.calls.find(c => c[0] === 'rename')[1].displayName, 'Garage')
})

it('the settings page values are checked: on/off must be a true or false, and the name has no control characters', () => {
  const e = new Engine({
    file: path.join(tmp(), 'state.json'),
    log,
  })
  e.setSettings({
    homeMeter: { on: false, name: 'Hall' },
  })
  e.setSettings({
    homeMeter: { on: 'false' },
  })
  assert.equal(e.settings.homeMeter.on, false, 'a string is not a switch: the setting is kept')
  e.setSettings({
    homeMeter: { name: 'Gar\u0007age\n room' },
  })
  assert.equal(e.settings.homeMeter.name, 'Garage room')
  e.setSettings({
    homeMeter: { name: '' },
  })
  assert.equal(e.settings.homeMeter.name, 'Home Meter')
})

it('with Solar on the meter also sends what went back, and is republished when that changes', async () => {
  const dir = tmp()
  const fake = fakeApi()
  const m = await meterFor(dir, fake)
  const send = async (wh, out) => {
    m.reading(100, wh, 's', out)
    m.lastPowerAt = m.lastEnergyAt = 0
    await m.flush()
  }
  const last = name => fake.calls.filter(c => c[0] === name).at(-1)
  await send(1000, undefined)
  assert.ok(!('cumulativeEnergyExported' in last('register')[3].clusters.electricalEnergyMeasurement))
  await send(1000, 50) // Solar switched on
  assert.equal(last('unregister')[3], 'uuid:shelly-home-energy:home-meter')
  assert.equal(last('register')[3].clusters.electricalEnergyMeasurement.cumulativeEnergyExported.energy, 50_000)
  await send(1000, 80)
  await send(1000, 80)
  assert.equal(last('update')[3].cumulativeEnergyExported.energy, 80_000)
  await send(1000, 10) // one bad reading: the total holds
  assert.equal(last('update')[3].cumulativeEnergyExported.energy, 80_000)
  m.stop()
  // after a restart it carries on, without being taken out of Apple Home again
  const before = fake.calls.filter(c => c[0] === 'unregister').length
  const again = await meterFor(dir, fake)
  again.reading(100, 1000, 's', 90)
  await again.flush()
  assert.equal(fake.calls.filter(c => c[0] === 'unregister').length, before)
  assert.equal(last('register')[3].clusters.electricalEnergyMeasurement.cumulativeEnergyExported.energy, 90_000)
  again.reading(100, 1000, 's') // Solar off
  await again.flush()
  assert.ok(!('cumulativeEnergyExported' in last('register')[3].clusters.electricalEnergyMeasurement))
  again.stop()
})

// the meter as Homebridge hands it back after a restart, with the readings it saved
function restoredMeter({ exported } = {}) {
  return {
    UUID: METER,
    displayName: 'Home Meter',
    clusters: {
      electricalPowerMeasurement: { activePower: 1_500_000 },
      electricalEnergyMeasurement: {
        cumulativeEnergyImported: { energy: 900_000 },
        ...(exported
          ? {
              cumulativeEnergyExported: { energy: 40_000 },
            }
          : {}),
      },
    },
  }
}

// a plugin that has just restarted; totals: what home-meter-totals.json holds
async function restart({ name = 'Home Meter', saved = restoredMeter(), totals = {}, enabled = true } = {}) {
  const dir = tmp()
  if (totals) {
    fs.writeFileSync(path.join(dir, 'home-meter-totals.json'), JSON.stringify({
      import: { source: 'host|auto', raw: 1000, total: 1000 },
      name: 'Home Meter',
      ...totals,
    }))
  }

  const fake = fakeApi()
  const m = new HomeMeter({
    api: fake.api,
    log,
    dir,
    pluginName: 'P',
    platformName: 'PL',
    name,
    enabled,
  })
  m.start(saved)
  clearInterval(m.timer)
  if (enabled) {
    m.timer = setInterval(() => {}, 1 << 30)
  }

  await m.inFlight
  await new Promise(r => setImmediate(r))
  return {
    m,
    fake,
    kinds: () => fake.calls.map(c => c[0]),
  }
}

it('restarted with the Shelly offline: the same meter is kept, with no old watts and its total', async () => {
  const { m, fake, kinds } = await restart()
  assert.ok(!kinds().includes('unregister'), 'never taken out of Apple Home')
  const reg = fake.calls.find(c => c[0] === 'register')[3]
  assert.equal(reg.UUID, METER)
  assert.equal(reg.clusters.electricalPowerMeasurement.activePower, null)
  const sent = cluster => fake.calls.filter(c => c[2] === cluster).at(-1)[3]
  assert.equal(sent('electricalPowerMeasurement').activePower, null, 'sent as well: Homebridge may keep the reading it saved')
  assert.equal(sent('electricalEnergyMeasurement').cumulativeEnergyImported.energy, 1_000_000, 'the plugin\'s own total')
  assert.equal(m.status().published, true)
  // the Shelly answers: the readings go to the same meter
  await tick(m, { p: 700, wh: 1010 })
  m.stop()
  assert.equal(sent('electricalPowerMeasurement').activePower, 700_000)
  assert.equal(sent('electricalEnergyMeasurement').cumulativeEnergyImported.energy, 1_010_000)
  assert.equal(kinds().filter(k => k === 'register').length, 1)
  assert.ok(!kinds().includes('unregister'))
})

it('shows No Response once the Shelly has been away a while, and comes back with the next reading', async () => {
  const { m, fake } = await restart()
  const said = () => fake.calls.filter(c => c[2] === 'bridgedDeviceBasicInformation').map(c => c[3].reachable)
  assert.deepEqual(said(), [true])
  m.heardAt -= 91_000
  await m.flush()
  await m.flush()
  assert.deepEqual(said(), [true, false])
  await tick(m, { p: 700, wh: 1010 })
  m.stop()
  assert.deepEqual(said(), [true, false, true])
})

it('restarted with the meter switched off: the restored one is removed and not taken back', async () => {
  const { m, kinds } = await restart({ enabled: false })
  assert.deepEqual(kinds(), ['unregister'])
  assert.equal(m.running, false)
})

it('renamed while Homebridge was stopped: the same meter, renamed at once with its total kept', async () => {
  const { m, fake, kinds } = await restart({ name: 'Garage' })
  assert.deepEqual(kinds().filter(k => k !== 'update'), ['register', 'rename'], 'also with the Shelly offline')
  assert.equal(fake.calls.find(c => c[0] === 'rename')[1].displayName, 'Garage')
  await tick(m, { p: 700, wh: 1010 })
  m.stop()
  assert.equal(kinds().filter(k => k === 'rename').length, 1)
  const saved = JSON.parse(fs.readFileSync(path.join(m.dir, 'home-meter-totals.json'), 'utf8'))
  assert.equal(saved.name, 'Garage')
  assert.equal(saved.import.total, 1010)
})

it('restarted with Solar on: what was sent back is kept too, and switching Solar off still works', async () => {
  const { m, fake, kinds } = await restart({
    saved: restoredMeter({ exported: true }),
    totals: {
      export: { source: 's', raw: 50, total: 50 },
      exports: true,
    },
  })
  assert.equal(fake.calls[0][3].clusters.electricalEnergyMeasurement.cumulativeEnergyExported.energy, 50_000)
  m.reading(-300, 1000, 's', 60)
  await m.flush()
  assert.ok(!kinds().includes('unregister'))
  m.reading(100, 1000, 's') // Solar off
  await m.flush()
  m.stop()
  assert.deepEqual(kinds().filter(k => k !== 'update'), ['register', 'unregister', 'register'])
  const { electricalEnergyMeasurement } = fake.calls.filter(c => c[0] === 'register').at(-1)[3].clusters
  assert.ok(!('cumulativeEnergyExported' in electricalEnergyMeasurement))
})

it('a restored meter with other parts than it should have is replaced by a new one', async () => {
  const saved = restoredMeter()
  delete saved.clusters.electricalEnergyMeasurement // published before the Shelly's count was known
  const { m, fake, kinds } = await restart({ saved })
  assert.deepEqual(kinds(), ['unregister'])
  await tick(m, { p: 700, wh: 1010 })
  m.stop()
  assert.deepEqual(kinds(), ['unregister', 'register'])
  assert.equal(fake.calls[1][3].clusters.electricalEnergyMeasurement.cumulativeEnergyImported.energy, 1_010_000)
})

it('a meter whose Shelly gives no energy count, or none for what is sent back, is kept over a restart too', async () => {
  const saved = restoredMeter()
  delete saved.clusters.electricalEnergyMeasurement
  const none = await restart({
    saved,
    totals: { import: null },
  })
  none.m.stop()
  assert.deepEqual(none.kinds(), ['register', 'update', 'update'])
  assert.ok(!('electricalEnergyMeasurement' in none.fake.calls[0][3].clusters))
  const solar = await restart({
    totals: { exports: true },
  })
  solar.m.stop()
  assert.ok(!solar.kinds().includes('unregister'))
})

it('with Solar on and no count of what is sent back, the same meter is kept restart after restart', async () => {
  let totals = { exports: undefined }
  let first = true
  for (let i = 0; i < 3; i++) {
    const { m, kinds } = await restart({ totals })
    m.reading(-300, 1000, 's', null)
    for (let n = 0; n < 8; n++) {
      await m.flush()
    }
    m.stop()
    assert.equal(kinds().includes('unregister'), first, first
      ? 'Solar was just switched on'
      : 'nothing changed')
    totals = JSON.parse(fs.readFileSync(path.join(m.dir, 'home-meter-totals.json'), 'utf8'))
    assert.equal(totals.exports, true)
    first = false
  }
})

it('restarted without its saved totals: the count starts again, so it is a new meter', async () => {
  const { m, kinds } = await restart({ totals: null })
  assert.deepEqual(kinds(), ['unregister'])
  await tick(m, { p: 700, wh: 5 })
  m.stop()
  assert.deepEqual(kinds(), ['unregister', 'register'])
})

it('switched off while the restored meter is being taken back: it is still removed', async () => {
  const dir = tmp()
  fs.writeFileSync(path.join(dir, 'home-meter-totals.json'), JSON.stringify({
    import: { source: 's', raw: 1000, total: 1000 },
    name: 'Home Meter',
  }))
  const fake = fakeApi()
  fake.delay = 60
  const m = new HomeMeter({
    api: fake.api,
    log,
    dir,
    pluginName: 'P',
    platformName: 'PL',
  })
  m.start(restoredMeter())
  m.configure({ on: false, name: 'Home Meter' })
  await m.inFlight
  await new Promise(r => setTimeout(r, 20))
  assert.equal(fake.calls.at(-1)[0], 'unregister', 'the removal came after it')
  assert.equal(m.registered, false)
})
