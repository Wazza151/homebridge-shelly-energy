// The whole-house meter in Apple Home's Energy view (1.8.0): one Matter electrical meter, fed by the Shelly EM reading this plugin
// already takes every second. It shows live watts (ElectricalPowerMeasurement.activePower, mW) and the lifetime energy taken from
// the grid (ElectricalEnergyMeasurement.cumulativeEnergyImported, mWh). This is the only whole-home meter this plugin publishes. Needs Homebridge 2.5 or later (api.matter.deviceTypes.ElectricalMeter).
//
// Its UUID seed and serial are fixed: changing them would make a new meter in Apple Home and lose its history. Removing it, even for
// a moment, does the same (Homebridge gives it a new identity), so after a restart it's taken back as it was, and it's renamed in
// place. It's published as a new meter only when its parts change (Solar switched): Apple Home can break a known accessory that comes
// back with other parts.
import fs from 'node:fs'
import path from 'node:path'

import { AWAY_AFTER } from './constants.js'

const METER_SEED = 'shelly-home-energy:home-meter'
const METER_SERIAL = 'SHE-HOME-METER'
const POWER_EVERY = 5000 // ms between live readings sent to Apple Home
const ENERGY_EVERY = 60000 // ms between energy updates (and saves of the totals)
const RESET_AFTER = 12 // lower counts in a row (a minute of them) before the Shelly's counter is taken to have been reset

// is this accessory (from Homebridge's cache) the whole-home meter?
export function isHomeMeter(matter, acc) {
  return acc.UUID === matter.uuid.generate(METER_SEED)
}

// The lifetime import total, and the name the meter was last published under. The Shelly's own counter is only ever added to: a
// reset on the Shelly carries on from the old total, and a change of meter or clamps starts following the new one without a jump.
// A lower count may also be one bad reading, so it's followed only once it has lasted: taking it for a reset at once would add
// the whole lifetime count again when the right one comes back.
export class MeterTotals {
  constructor(file) {
    this.file = file
    this.dirty = false
    this.lower = 0 // lower counts in a row
    this.lowerOut = 0
    let saved = null
    try {
      saved = JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch (e) {
      if (e.code !== 'ENOENT') {
        this.broken = true
      }
    }
    this.s = saved?.import ?? null
    this.out = saved?.export ?? null // sent back to the grid (Solar on), counted the same way
    this.exports = saved?.exports === true // was the meter last published with it
    this.savedName = typeof saved?.name === 'string'
      ? saved.name
      : null
    this.since = Number.isFinite(saved?.since)
      ? saved.since
      : null
  }

  // source: which meter and clamps were read; raw: the Shelly's counter in Wh (null: no counter); returns the lifetime total in Wh, or null
  add(source, raw) {
    return this.count('s', 'lower', source, raw)
  }

  addExport(source, raw) {
    return this.count('out', 'lowerOut', source, raw)
  }

  count(key, lower, source, raw) {
    if (raw == null) {
      return this[key]?.total ?? null
    }

    if (!this[key]) {
      this[key] = { source, raw, total: raw }
    } else {
      const c = this[key]
      const same = c.source === source
      if (same && raw < c.raw && ++this[lower] < RESET_AFTER) {
        return c.total
      }

      if (same && raw > c.raw) {
        c.total += raw - c.raw
      }

      c.source = source
      c.raw = raw
    }
    this[lower] = 0
    this.dirty = true
    return this[key].total
  }

  setExports(on) {
    if (this.exports !== on) {
      this.exports = on
      this.dirty = true
    }
  }

  setName(name) {
    if (this.savedName !== name) {
      this.savedName = name
      this.dirty = true
    }
  }

  save() {
    if (!this.dirty) {
      return
    }

    fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 })
    const tmp = `${this.file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify({
      import: this.s,
      ...(this.out
        ? { export: this.out }
        : {}),
      exports: this.exports, // also without a count: some Shellys give none for what is sent back
      name: this.savedName,
      ...(this.since
        ? { since: this.since }
        : {}),
    }), { mode: 0o600 })
    fs.renameSync(tmp, this.file)
    this.dirty = false
  }
}

export class HomeMeter {
  constructor({ api, log, dir, pluginName, platformName, name = 'Home Meter', enabled = true }) {
    this.api = api
    this.log = log
    this.dir = dir
    this.pluginName = pluginName
    this.platformName = platformName
    this.name = String(name || 'Home Meter').slice(0, 32)
    this.enabled = enabled
    this.saved = null // the meter Homebridge restored from its cache, until it's taken back
    this.latest = null // { p, wh, source } from the newest reading
    this.heardAt = 0 // when the last reading came
    this.away = null // shown as No Response (null: not said yet)
    this.uuid = null
    this.registered = false
    this.publishedName = null
    this.hasEnergy = false
    this.publishedExport = false
    this.hasExport = false
    this.waited = 0
    this.busy = false
    this.inFlight = null
    this.lastPowerAt = 0
    this.lastEnergyAt = 0
    this.timer = null
    this.warned = false
    this.started = false
  }

  get matter() {
    return this.api.matter
  }

  get available() {
    return !!this.matter?.deviceTypes?.ElectricalMeter
  }

  // Starts when Matter is on for this bridge. Returns false when the meter isn't running (off, or Homebridge too old).
  // saved: the meter Homebridge restored from its cache, if any
  start(saved = null) {
    this.started = true
    this.saved = this.enabled
      ? saved
      : null
    if (!this.enabled) {
      this.removeFromHome()
      return false
    } // turned off since it was last published
    if (!this.available) {
      if (!this.warned) {
        this.log.warn('The whole-home meter needs Homebridge 2.5 or later with Matter on for this bridge, so it isn\'t shown in Apple Home\'s Energy view.')
        this.warned = true
      }
      return false
    }
    this.heardAt = Date.now()
    this.uuid = this.matter.uuid.generate(METER_SEED)
    this.totals = new MeterTotals(path.join(this.dir, 'home-meter-totals.json'))
    if (this.totals.broken) {
      this.log.warn('The whole-home meter\'s saved totals can\'t be read, so its lifetime energy starts again. Delete home-energy/home-meter-totals.json to stop this message.')
    }

    const flush = () => this.flush().catch(e => this.log.warn(`The whole-home meter couldn't update: ${e.message}`))
    this.timer = setInterval(flush, POWER_EVERY)
    if (this.saved) {
      flush() // at once: it mustn't show old watts while the Shelly can't be read
    }

    return true
  }

  // Takes back the meter Homebridge restored, with no live watts until the Shelly answers and its total kept. One without its saved
  // totals (they start again), or with other parts than it should have now, is removed: step() publishes a new one.
  async takeBack() {
    const acc = this.saved
    this.saved = null
    const had = acc.clusters?.electricalEnergyMeasurement
    const hasEnergy = !!had?.cumulativeEnergyImported
    const hasExport = !!had?.cumulativeEnergyExported
    const { s, out, exports, savedName } = this.totals
    if (!savedName || hasEnergy !== !!s || hasExport !== (exports && !!out)) {
      await this.matter.unregisterPlatformAccessories(this.pluginName, this.platformName, [
        { UUID: this.uuid },
      ])
      return
    }

    const energy = () => ({
      cumulativeEnergyImported: {
        energy: Math.round(s.total * 1000),
      },
      ...(hasExport
        ? {
            cumulativeEnergyExported: {
              energy: Math.round(out.total * 1000),
            },
          }
        : {}),
    })
    await this.matter.registerPlatformAccessories(this.pluginName, this.platformName, [
      this.accessory(savedName, {
        electricalPowerMeasurement: { activePower: null },
        ...(hasEnergy
          ? {
              electricalEnergyMeasurement: energy(),
            }
          : {}),
      }),
    ])
    this.registered = true
    this.publishedName = savedName
    this.hasEnergy = hasEnergy
    this.publishedExport = exports
    this.hasExport = hasExport
    // Homebridge may keep the readings it saved, so these are sent too
    await this.matter.updateAccessoryState(this.uuid, 'electricalPowerMeasurement', { activePower: null })
    if (hasEnergy) {
      await this.matter.updateAccessoryState(this.uuid, 'electricalEnergyMeasurement', energy())
    }
  }

  // Only the name is sent: older versions of Homebridge put whatever else is passed over what they hold.
  async rename(name) {
    await this.matter.updatePlatformAccessories([
      { UUID: this.uuid, displayName: name },
    ])
    this.publishedName = name
    this.totals.setName(name)
    this.totals.save()
  }

  accessory(name, clusters) {
    return {
      UUID: this.uuid,
      displayName: name,
      deviceType: this.matter.deviceTypes.ElectricalMeter,
      manufacturer: 'Shelly',
      model: 'Whole-home meter',
      serialNumber: METER_SERIAL,
      context: {},
      clusters,
    }
  }

  // takes the meter out of Apple Home (a meter that was never published is simply not there)
  // waits for a registration already under way, so it can't finish after the removal and bring the meter back
  removeFromHome() {
    this.registered = false
    this.waited = 0
    const idle = this.inFlight
      ? this.inFlight.catch(() => {})
      : Promise.resolve()
    return idle.then(() => {
      this.registered = false // the registration that just finished must not count as published
      if (!this.matter?.uuid || !this.matter.unregisterPlatformAccessories) {
        return
      }

      const uuid = this.matter.uuid.generate(METER_SEED)
      return this.matter.unregisterPlatformAccessories(this.pluginName, this.platformName, [
        { UUID: uuid },
      ]).catch(() => {})
    })
  }

  // settings changed on the plugin's page: applied at once. Before the plugin has started, start() picks them up instead.
  configure({ on, name }) {
    const want = String(name || 'Home Meter').slice(0, 32) || 'Home Meter'
    this.name = want // step() renames a meter that's published
    this.enabled = on !== false
    if (!this.started) {
      return
    }

    if (!this.enabled) {
      if (this.timer) {
        this.stop()
      }

      this.removeFromHome()
      return
    }
    if (!this.timer) {
      this.start()
    }
  }

  get running() {
    return !!this.timer
  }

  status() {
    return {
      on: this.enabled,
      name: this.name,
      available: this.available,
      running: this.running,
      published: this.registered,
      watts: this.latest?.p ?? null,
      total: this.enabled && this.totals?.s
        ? this.totals.s.total / 1000
        : null,
      since: this.totals?.since ?? null,
    }
  }

  stop() {
    clearInterval(this.timer)
    this.timer = null
    try {
      this.totals?.save()
    } catch (e) {
      this.log.warn(`Couldn't save the whole-home meter's totals: ${e.message}`)
    }
  }

  // from the Shelly EM reader, once a second: p in W (negative when exporting), wh the meter's import count in Wh, source a label.
  // whOut: the count of what was sent back (null: none), given only with Solar on
  reading(p, wh, source, whOut) {
    if (!this.enabled) {
      return
    }

    this.heardAt = Date.now()
    this.latest = {
      p,
      wh,
      whOut,
      source,
      at: Date.now(),
    }
  }

  // the Shelly EM can't be read: no reading is better than a stale one
  blank() {
    this.latest = null
    if (this.registered) {
      this.matter.updateAccessoryState(this.uuid, 'electricalPowerMeasurement', { activePower: null }).catch(() => {})
    }
  }

  // Every 5 s from the timer. One step at a time: a slow Matter call must never let a second step register the meter again.
  flush() {
    if (this.busy) {
      return this.inFlight
    }

    this.busy = true
    this.inFlight = this.step().finally(() => {
      this.busy = false
    })
    return this.inFlight
  }

  // No Response in Apple Home while the Shelly can't be read, so nothing old looks like it's live
  async showAway() {
    const away = Date.now() - this.heardAt > AWAY_AFTER
    if (away !== this.away) {
      this.away = away
      await this.matter.updateAccessoryState(this.uuid, 'bridgedDeviceBasicInformation', { reachable: !away }).catch(() => {})
    }
  }

  async step() {
    if (this.saved && this.totals) {
      await this.takeBack()
    }

    if (this.registered) {
      await this.showAway()
    }

    if (this.registered && this.publishedName !== this.name) {
      await this.rename(this.name)
    }

    if (this.registered && this.latest && this.publishedExport !== (this.latest.whOut !== undefined)) {
      this.registered = false
      this.waited = 0
    } // Solar switched on or off: the meter's parts are fixed when it is published
    if (!this.timer || !this.latest || !this.totals) {
      return
    }

    const { p, wh, source, whOut } = this.latest
    const solar = whOut !== undefined
    const name = this.name
    const now = Date.now()
    const energyTotal = this.totals.add(source, wh)
    const power = {
      activePower: p == null
        ? null
        : Math.round(p * 1000),
    }
    const outTotal = solar
      ? this.totals.addExport(source, whOut)
      : null
    const energy = energyTotal == null
      ? null
      : {
          cumulativeEnergyImported: {
            energy: Math.round(energyTotal * 1000),
          },
          ...(outTotal != null && (!this.registered || this.hasExport)
            ? {
                cumulativeEnergyExported: {
                  energy: Math.round(outTotal * 1000),
                },
              }
            : {}),
        }

    if (!this.registered) {
      // the energy cluster has to exist from the start (it can't be added later): wait a little for the meter's count
      if ((!energy || (solar && outTotal == null)) && this.waited++ < 6) {
        return
      }

      // Solar switched since it was last published: take the old one out first, so Apple Home reads it afresh
      if (this.totals.savedName && this.totals.exports !== solar) {
        await this.matter.unregisterPlatformAccessories(this.pluginName, this.platformName, [
          { UUID: this.uuid },
        ]).catch(() => {})
      }

      const clusters = {
        electricalPowerMeasurement: power,
        ...(energy
          ? { electricalEnergyMeasurement: energy }
          : {}),
      }
      await this.matter.registerPlatformAccessories(this.pluginName, this.platformName, [
        this.accessory(name, clusters),
      ])
      this.registered = true
      this.away = null
      this.publishedName = name
      this.hasEnergy = !!energy
      this.publishedExport = solar
      this.hasExport = !!energy?.cumulativeEnergyExported
      this.totals.setExports(solar)
      this.lastPowerAt = this.lastEnergyAt = now
      if (!this.totals.savedName) {
        this.totals.since ??= now
      }

      this.totals.setName(name)
      this.log.info(`Published "${name}" to Apple Home's Energy view.`)
      this.totals.save()
      return
    }
    if (now - this.lastPowerAt >= POWER_EVERY) {
      await this.matter.updateAccessoryState(this.uuid, 'electricalPowerMeasurement', power)
      this.lastPowerAt = now
    }
    if (energy && this.hasEnergy && now - this.lastEnergyAt >= ENERGY_EVERY) {
      await this.matter.updateAccessoryState(this.uuid, 'electricalEnergyMeasurement', energy)
      this.lastEnergyAt = now
      this.totals.save()
    }
  }
}
