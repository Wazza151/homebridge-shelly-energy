import crypto from 'node:crypto'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'

import { checkBill, cleanBills } from './bill.js'
import { cleanCarbon, cleanClean, cleanMethods, cleanPublic } from './clean.js'
import { progStats } from './cycles.js'
import { deviceMethods } from './engine-devices.js'
import { learnMethods } from './engine-learn.js'
import { reportMethods } from './engine-reports.js'
import {
  clean,
  cleanCurrency,
  cleanDevEst,
  cleanProvider,
  cleanWeather,
  GAP,
  HOURLY_DAYS,
  MAX_DAYS,
  MAX_DEV_EVENTS,
  MAX_EVENTS,
  MAX_FILL,
  MAX_GAP_KW,
  MAX_MATTER,
  MINUTE_HISTORY,
  normBillDay,
  roundJson,
  sameName,
  SAMPLE_HISTORY,
  STALE_READING,
} from './engine-shared.js'
import { stepMethods } from './engine-steps.js'
import {
  cleanIcon,
  dayKey,
  EM_CHANNEL,
  isSensor,
  normIdleMin,
  normStatusCount,
  normStatusType,
  normSteady,
  uid,
} from './engine-util.js'
import { hostList, lanHost, notLanMessage, rejectedHosts } from './hosts.js'
import { cleanTrial } from './money.js'
// Energy engine: turns the whole-house reading (Shelly EM, every second) into recognised appliances, their runs and
// their energy.
//
// Sources of truth:
//  - whole-house power: processSample() every second
//  - devices this plugin reads itself (Shellys, Matter): setSource() whenever one of them changes
// Appliances ("sigs") are either learned from power steps, or measured ("metered") by a device's own watts, or
// estimated from a device's on/off state and the watts it was seen to switch.
//
// The class holds the state, saving and loading, settings and the view; its methods for steps, devices and reports are in
// lib/engine-steps.js, lib/engine-devices.js and lib/engine-reports.js, installed below. Shared constants: lib/engine-shared.js.
import { iconForName } from './name-icon.js'
import { cleanDone } from './outcome.js'
import { cleanOver, overNow, overStep } from './overload.js'
import { kindOf, noProgrammes, spinLevel } from './phases.js'
import { privateDir } from './private-dir.js'
import { cleanSolarPlan } from './solar-plan.js'
import { cleanSolar, solarMethods } from './solar.js'
import { cleanTariff, hasPlan } from './tariff.js'
import { cleanUsage, compareUsage } from './usage-file.js'
import { cleanLeft, watchMethods } from './watch.js'
import { cleanWeb, webPublic } from './web-auth.js'

export { dayKey }
export { billPeriod } from './engine-shared.js'

// the name Apple Home shows for the whole-home meter: plain text, no control characters, at most 32 characters
const meterName = v => clean(String(v ?? '').replace(/\p{Cc}/gu, ''), 32) || 'Home Meter'

export class Engine extends EventEmitter {
  constructor({ file, defaults = {}, log = console }) {
    super()
    this.file = file
    this.log = log
    this.samples = []
    this.curMin = null
    this.lowVolts = false // setVolts()
    this.minSum = 0
    this.batNow = null // W from a home battery, below zero charging: nothing measures one yet, so the picture leaves it out
    this.minSun = 0
    this.minSunN = 0
    this.minN = 0
    this.lastEventT = 0
    this.teach = null
    this.now = null
    this.version = 1
    this.dirty = false
    this.dataDirty = false
    this.savedAt = 0
    this.sources = {}
    this.devices = []
    this.devById = new Map()
    this.meter = {}
    this.meterRun = {}
    this.meterChanges = []
    this.devPending = []
    this.impossible = {}
    this.varBase = {}
    this.varLow = {}
    this.matterState = {}
    this.matterSystem = { ok: true, error: null }
    this.load(defaults)
  }

  // ---------- persistence ----------
  // Saved in two files: state.json (settings, appliances, today and yesterday) every few minutes, and state-history.json
  // (older days) only when they change. Each is written to a .tmp file, forced to disk, then put in place; once a day the
  // copy it replaces is kept as .prev. A file that can't be read is kept as .bad and its .prev used instead.
  get histFile() {
    return `${this.file.replace(/\.json$/, '')}-history.json`
  }

  readSaved(file, what) {
    try {
      return {
        d: JSON.parse(fs.readFileSync(file, 'utf8')),
      }
    } catch (e) {
      if (e.code === 'ENOENT') {
        return { d: null }
      }
      try {
        fs.copyFileSync(file, `${file}.bad`)
      } catch {}
      try {
        const d = JSON.parse(fs.readFileSync(`${file}.prev`, 'utf8'))
        this.log.warn(
          `Could not read the saved ${what} (${e.message}). Using the copy from up to a day earlier instead; the unreadable file was kept as ${path.basename(file)}.bad`,
        )
        this.recovered = {
          at: Date.now(),
          what,
        }
        ;(this.prevAt ??= {})[file] = Date.now() // keep this good copy for a day: the next saves mustn't put the damaged file there
        return { d, prev: true }
      } catch {}
      this.log.warn(
        `Could not read the saved ${what} (${e.message}), and there's no earlier copy. Starting fresh; the unreadable file was kept as ${path.basename(file)}.bad`,
      )
      this.recovered = {
        at: Date.now(),
        what,
        fresh: true,
      }
      return { d: null }
    }
  }

  load(defaults = {}) {
    const d = this.readSaved(this.file, 'data').d || {}
    const h = this.readSaved(this.histFile, 'history').d
    if (h?.energy && typeof h.energy === 'object') {
      d.energy = {
        ...h.energy,
        ...(d.energy && typeof d.energy === 'object'
          ? d.energy
          : {}),
      }
    }
    this.fromData(d, defaults)
  }

  writeSafe(file, text) {
    const tmp = `${file}.tmp`
    // written by its path, then forced to disk (a write through a bare file number looks like a write outside the
    // storage folder to the homebridge plugin checks)
    fs.writeFileSync(tmp, text, { mode: 0o600 })
    const fd = fs.openSync(tmp, 'r+')
    try {
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
    this.prevAt ??= {}
    if (this.prevAt[file] == null) {
      try {
        this.prevAt[file] = fs.statSync(`${file}.prev`).mtimeMs
      } catch {
        this.prevAt[file] = 0
      }
    }
    if (Date.now() - this.prevAt[file] > 86400e3) {
      try {
        fs.copyFileSync(file, `${file}.prev`)
        this.prevAt[file] = Date.now()
      } catch {}
    }
    fs.renameSync(tmp, file)
    try {
      const dfd = fs.openSync(path.dirname(file), 'r')
      try {
        fs.fsyncSync(dfd)
      } finally {
        fs.closeSync(dfd)
      }
    } catch {} // the rename itself, on disk
  }

  fromData(d, defaults = {}) {
    const S = d.settings || {}
    this.settings = {
      threshold: 40,
      standbyThreshold: 1,
      ...defaults,
      ...S,
      currency: cleanCurrency(S.currency ?? defaults.currency),
      em: {
        host: lanHost(S.em?.host ?? defaults.em?.host),
        channel: String(S.em?.channel ?? defaults.em?.channel ?? 'auto').slice(0, 20),
      },
      tariff: cleanTariff(S.tariff || defaults.tariff || {}),
      shellyHosts: hostList(S.shellyHosts),
      other: { on: S.other?.on !== false, name: clean(S.other?.name, 32) || 'Other appliances' },
      // the whole-home meter in Apple Home's Energy view (lib/home-meter.js); config.json's homeMeter / homeMeterName are only the first-run default
      homeMeter: {
        on: typeof S.homeMeter?.on === 'boolean'
          ? S.homeMeter.on
          : defaults.homeMeter?.on !== false,
        name: meterName(S.homeMeter?.name ?? defaults.homeMeter?.name),
      },
      provider: {
        name: cleanProvider(S.provider?.name),
        inMeter: S.provider?.inMeter === true,
      },
      // the weather for the week-ahead forecast (off unless chosen): a town and its position to about 10 km
      weather: cleanWeather(S.weather),
      // the power bills checked against the readings (lib/bill.js)
      bills: cleanBills(S.bills),
      // another company's plan being tried on the readings (lib/money.js); it's never used for anything else
      trial: cleanTrial(S.trial, cleanTariff),
      // "Would solar pay off?" (off unless chosen): the place, the roof and a quote
      solarPlan: cleanSolarPlan(S.solarPlan),
      solar: cleanSolar(S.solar),
      clean: cleanClean(S.clean), // clean power: the region and the user's own key (never sent to the page)
      cheapTile: S.cheapTile === true,
      budget: Number.isFinite(+S.budget) && +S.budget > 0
        ? Math.min(1e6, +S.budget)
        : 0, // a monthly electricity budget (0 = none)
      budgetTile: S.budgetTile === true,
      overKw: cleanOver(S.overKw), // "Too much on at once": the limit for the whole house; 0 = off
      billDay: normBillDay(S.billDay), // the day of the month each bill starts on (1 = calendar months)
      dismissed: Array.isArray(S.dismissed)
        ? S.dismissed.filter(x => x && x.name).slice(-200)
        : [],
      rooms: Array.isArray(S.rooms)
        ? [
            ...new Set(S.rooms.map(r => clean(r, 40)).filter(Boolean)),
          ].slice(0, 100)
        : [],
      roomsOrdered: S.roomsOrdered === true, // the rooms are in the order the user set (otherwise shown A–Z)
      // rooms chosen for devices not tracked yet: the appliance gets it when the device is tracked
      devRooms: Object.fromEntries(
        Object.entries(S.devRooms && typeof S.devRooms === 'object'
          ? S.devRooms
          : {})
          .filter(([k, v]) => k.length <= 200 && clean(v, 40))
          .slice(0, 500)
          .map(([k, v]) => [
            k,
            clean(v, 40),
          ]),
      ),
      devHidden: Array.isArray(S.devHidden)
        ? S.devHidden
            .map(String)
            .filter(x => x.length <= 200)
            .slice(0, 500)
        : [], // readings hidden from "Found"
      web: cleanWeb(S.web), // the web page: on/off, PIN hash, signed-in browsers (never sent out)
      tipsDone: cleanDone(S.tipsDone), // tips acted on, to see what changed (lib/outcome.js)
      tipsDismissed:
        S.tipsDismissed && typeof S.tipsDismissed === 'object'
          ? Object.fromEntries(
              Object.entries(S.tipsDismissed)
                .filter(([k, v]) => k.length <= 80 && Number.isFinite(+v))
                .slice(0, 300),
            )
          : {},
    }
    this.sigs = Array.isArray(d.sigs)
      ? d.sigs
      : []
    for (const s of this.sigs) {
      s.stages ??= []
      s.kwh ??= 0
      s.exposed ??= true
      s.statusType = normStatusType(s.statusType, 'none')
      delete s.faucet
      s.statusCount = normStatusCount(s.statusCount)
      s.steadyOutlet = normSteady(s.steadyOutlet)
      s.steadyIdleMin = normIdleMin(s.steadyIdleMin)
    }
    this.events = Array.isArray(d.events)
      ? d.events.slice(0, MAX_EVENTS)
      : []
    this.minutes = Array.isArray(d.minutes)
      ? d.minutes
      : []
    this.energy = d.energy && typeof d.energy === 'object'
      ? d.energy
      : {}
    this.running = d.running || {}
    this.activeStages = d.activeStages || {}
    this.lastOffAt = d.lastOffAt || {}
    this.otherKwh = +d.otherKwh || 0
    // readings older than the last one are ignored: a time saved while the clock was far ahead would block them all
    this.lastT = d.lastT && d.lastT < Date.now() + 5 * 60e3
      ? d.lastT
      : null
    this.lastWh = Number.isFinite(d.lastWh)
      ? d.lastWh
      : null // the meter's own energy count at the last reading (Wh)
    this.seenSinceWh = Number.isFinite(d.seenSinceWh)
      ? d.seenSinceWh
      : 0 // kWh the readings added since that count last moved
    this.devEst = cleanDevEst(d.devEst)
    this.devEvents = Array.isArray(d.devEvents)
      ? d.devEvents.filter(h => h && h.id && typeof h.on === 'boolean').slice(0, MAX_DEV_EVENTS)
      : []
    this.matterDevices = Array.isArray(d.matterDevices)
      ? d.matterDevices.filter(m => m && m.id).slice(0, MAX_MATTER)
      : []
    for (const m of this.matterDevices) {
      if (m.status === 'pairing') {
        m.status = 'failed'
        m.error = 'Pairing was interrupted by a restart. Get a new code from the Home app and try again.'
      }
    }
    this.matterIds = Array.isArray(d.matterIds)
      ? d.matterIds
      : [] // Matter outlets this plugin published (removed when no longer wanted)
    this.hapIds = Array.isArray(d.hapIds)
      ? d.hapIds
      : [] // HAP tiles this plugin published
    // "Refresh in Apple Home": how many times each Matter outlet was given a new identity (none = its original one)
    this.matterGen
      = d.matterGen && typeof d.matterGen === 'object'
        ? Object.fromEntries(Object.entries(d.matterGen).filter(([, n]) => Number.isInteger(n) && n > 0 && n < 1e6))
        : {}
    this.imported = d.imported || null // { at, from, counts } of the last import
    // what was forecast for each day, the first time it was: { 'YYYY-MM-DD': { forecast, forecastCost } }
    this.forecasts = Object.fromEntries(Object.entries(d.forecasts && typeof d.forecasts === 'object'
      ? d.forecasts
      : {})
      .filter(([k, v]) => /^\d{4}-\d\d-\d\d$/.test(k) && Number.isFinite(v?.kwh))
      .slice(-30))
    for (const s of this.sigs) this.noteRoom(s.room)
    this.history = d.history && typeof d.history === 'object'
      ? d.history
      : null
    this.solarLast = d.solarLast && Number.isFinite(d.solarLast.t)
      ? d.solarLast
      : null
    this.usage = cleanUsage(d.usage) // the power company's kWh for each day, from a file (lib/usage-file.js)
    // grams of CO2 per kWh from the grid, by day and hour (lib/clean.js)
    this.carbon = cleanCarbon(d.carbon)
    this.carbonLast = d.carbonLast && Number.isFinite(d.carbonLast.t) && Number.isFinite(d.carbonLast.g)
      ? d.carbonLast
      : null
    this.loadFeatures(d.settings?.features)
  }

  // Settings → Features: the optional groups. Saved by an earlier version, a group starts on if it was already being used;
  // a new install starts with all three off.
  loadFeatures(saved) {
    const S = this.settings
    delete S.voltage // removed in 1.2.0
    const used = {
      costs: S.weather.on || S.bills.length > 0 || (Object.keys(this.energy).length > 0 && hasPlan(S.tariff)),
      alerts: this.sigs.some(s => s.alertDone || s.alertLong || s.leftMin || s.alertQuiet),
      advanced: !!S.web?.pin,
      solar: false,
      clean: false,
    }
    this.featuresGuessed = !saved
    S.features = Object.fromEntries(Object.entries(used).map(([k, v]) => [
      k,
      typeof saved?.[k] === 'boolean'
        ? saved[k]
        : v,
    ]))
  }

  // the count of use means something else from now on: no gap is filled across the change
  restartCount() {
    this.lastWh = null
    this.solarLast = null
    const d = this.energy[dayKey(Date.now())]
    if (d) {
      d.whReset = true
    }
  }

  // using something from a group switches the group on
  useFeature(name) {
    if (!this.settings.features[name]) {
      this.settings.features[name] = true
      this.emit('features')
      this.emit('tiles')
    }
  }

  toData() {
    return {
      format: 'home-energy-1',
      settings: this.settings,
      sigs: this.sigs,
      events: this.events,
      minutes: this.minutes,
      energy: this.energy,
      running: this.running,
      activeStages: this.activeStages,
      lastOffAt: this.lastOffAt,
      ...(this.usage
        ? { usage: this.usage }
        : {}),
      otherKwh: this.otherKwh,
      lastT: this.lastT,
      solarLast: this.solarLast,
      history: this.history,
      lastWh: this.lastWh,
      seenSinceWh: this.seenSinceWh,
      devEst: this.devEst,
      devEvents: this.devEvents,
      matterIds: this.matterIds,
      hapIds: this.hapIds,
      matterGen: this.matterGen,
      imported: this.imported,
      forecasts: this.forecasts,
      carbon: this.carbon,
      carbonLast: this.carbonLast,
      matterDevices: this.matterDevices.map(({ id, name, nodeId, product, status, error }) => ({
        id,
        name,
        nodeId,
        product,
        status: status === 'pairing'
          ? 'failed'
          : status,
        error,
      })),
    }
  }

  save() {
    try {
      privateDir(path.dirname(this.file))
      const all = this.toData()
      const cut = dayKey(Date.now() - 86400e3)
      const recent = {}
      const old = {}
      for (const [k, v] of Object.entries(all.energy)) {
        ;(k >= cut
          ? recent
          : old)[k] = v
      }
      // older days first: the main file never points past them. Two years of them is a few MB, and a reading doesn't change them, so
      // they're only looked at after a change, on a new day, and once an hour
      if (this.dirty || this.histDue || this.histCut !== cut || Date.now() - this.histAt > 3600e3) {
        const hist = JSON.stringify({ format: 'home-energy-history-1', energy: old }, roundJson)
        const sum = crypto.createHash('sha256').update(hist).digest('hex')
        if (sum !== this.histSum) {
          this.writeSafe(this.histFile, hist)
          this.histSum = sum
        }
        this.histBytes = hist.length
        this.histCut = cut
        this.histAt = Date.now()
        this.histDue = false
      }
      const text = JSON.stringify({ ...all, energy: recent }, roundJson)
      this.writeSafe(this.file, text)
      this.savedBytes = text.length
      this.dirty = false
      this.dataDirty = false
      this.savedAt = Date.now()
      return true
    } catch (e) {
      this.log.error(`Could not save data: ${e.message}`)
      return false
    }
  }

  // changes to settings and appliances: saved within 30 s. Readings only set dataDirty (saved every 5 minutes).
  changed() {
    this.version++
    this.dirty = true
    this.emit('changed')
  }

  // a change that comes from the readings (a power step, a run starting or ending): shown at once, saved with the readings
  dataChanged() {
    this.version++
    this.dataDirty = true
    this.emit('changed')
  }

  // ---------- rooms ----------
  cleanRoom(r) {
    return clean(r, 40)
  }

  noteRoom(r) {
    if (r && !this.settings.rooms.includes(r)) {
      this.settings.rooms.push(r)
    }
  }

  // Edit rooms (Your appliances): the order rooms are listed in, renaming one (onto another: they become one), removing one
  setRoomOrder(list) {
    const want = [
      ...new Set((Array.isArray(list)
        ? list
        : []).map(r => this.cleanRoom(r)).filter(Boolean)),
    ]
    const known = this.settings.rooms
    this.settings.rooms = [
      ...want.filter(r => known.includes(r)),
      ...known.filter(r => !want.includes(r)),
    ]
    this.settings.roomsOrdered = true
    this.changed()
  }

  renameRoom(from, to) {
    from = this.cleanRoom(from)
    to = this.cleanRoom(to)
    if (!from || !this.settings.rooms.includes(from)) {
      throw new Error('Unknown room')
    }
    if (!to) {
      throw new Error('Type the room\'s new name')
    }
    if (from === to) {
      return
    }
    for (const s of this.sigs) {
      if ((s.room || '') === from) {
        if (
          this.sigs.some(
            x => x !== s && (x.room || '') === to && x.name.trim().toLowerCase() === s.name.trim().toLowerCase(),
          )
        ) {
          throw new Error(`"${to}" already has an appliance called "${s.name}". Rename one of them first.`)
        }
      }
    }
    for (const s of this.sigs) {
      if ((s.room || '') === from) {
        s.room = to
      }
    }
    for (const k of Object.keys(this.settings.devRooms)) {
      if (this.settings.devRooms[k] === from) {
        this.settings.devRooms[k] = to
      }
    }
    const R = this.settings.rooms
    const i = R.indexOf(from)
    if (R.includes(to)) {
      R.splice(i, 1)
    } else {
      R[i] = to
    }
    this.changed()
    this.emit('sigs')
  }

  removeRoom(name) {
    name = this.cleanRoom(name)
    const R = this.settings.rooms
    if (!R.includes(name)) {
      throw new Error('Unknown room')
    }
    for (const s of this.sigs) {
      if ((s.room || '') === name) {
        if (this.sigs.some(x => x !== s && !x.room && x.name.trim().toLowerCase() === s.name.trim().toLowerCase())) {
          throw new Error(`"${s.name}" would clash with another "${s.name}" with no room. Rename one of them first.`)
        }
      }
    }
    for (const s of this.sigs) {
      if ((s.room || '') === name) {
        s.room = ''
      }
    }
    for (const k of Object.keys(this.settings.devRooms)) {
      if (this.settings.devRooms[k] === name) {
        delete this.settings.devRooms[k]
      }
    }
    R.splice(R.indexOf(name), 1)
    this.changed()
    this.emit('sigs')
  }

  // ---------- whole-house samples ----------
  dayRec(t) {
    return (this.energy[dayKey(t)] ??= {
      total: 0,
      apps: {},
      other: 0,
      peak: 0,
      peakT: 0,
    })
  }

  meterNow(id) {
    const m = this.meter[id]
    if (!m || Date.now() - m.t > STALE_READING || m.on === false) {
      return 0
    }
    return Math.max(0, m.w)
  }

  sigById(id) {
    return this.sigs.find(x => x.id === id)
  }

  // its name, with its room when another appliance has the same name ("Downlights (Hall)"), for the log
  // the whole house is above its limit now (lib/overload.js)
  overNow(now = Date.now()) {
    return !!this.settings.overKw && overNow(this.over, now)
  }

  label(s) {
    return this.sigs.some(x => x !== s && sameName(x.name, s.name))
      ? `${s.name} (${s.room || 'no room'})`
      : s.name
  }

  // the mains the meter sees: 100-127 V in North America, Japan and Taiwan, where a plug gives less, or 220-240 V elsewhere
  setVolts(v) {
    if (v) {
      this.lowVolts = v < 160
    }
  }

  // wh: the meter's own count of energy drawn (Wh), when it gives one. A gap of more than 10 s between readings (a restart,
  // Wi-Fi dropping out) is filled from that count, spread evenly over the gap and put on "Other".
  processSample(t, p, q = null, wh = null, ch = null) {
    if (!Number.isFinite(p)) {
      return
    }
    if (this.lastT && t <= this.lastT) {
      // a reading a moment older than the last one is ignored, so nothing is counted twice; a clock put back right
      // after running ahead starts afresh, or every reading would be lost until real time caught up
      if (this.lastT - t < 5 * 60e3) {
        return
      }
      this.lastT = null
    }
    const d = this.dayRec(t)
    const alloc = this.allocate(p)
    if (this.settings.overKw) {
      const was = this.over?.on
      this.over = overStep(this.over, Math.max(p, 0) + alloc.offMains, this.settings.overKw, t)
      if (this.over.on !== (was ?? false)) {
        this.emit('over', this.over)
      }
    }
    wh = Number.isFinite(wh) && wh >= 0
      ? wh
      : null
    if (wh != null && d.wh0 == null) {
      d.wh0 = this.lastWh ?? wh
    } // the count when the day began (for the daily check)
    if (this.lastT) {
      const gap = t - this.lastT
      const k = Math.min(gap / 1000, 10) / 3.6e6
      const hr = new Date(t).getHours()
      const hz = () => Array.from({ length: 24 }).fill(0)
      const add = (Math.max(p, 0) + alloc.offMains) * k
      d.total += add
      ;(d.h ??= hz())[hr] += add
      const seen = Math.max(p, 0) * k
      if (wh != null && d.wh0 != null) {
        d.seen = (d.seen || 0) + seen
      } // what the readings added up to, over the same span as the count (daily check)
      if (gap > GAP && gap <= MAX_FILL) {
        // the count's rise since it last moved, less what the readings already added since then (some Shellys move it only
        // once a minute) and the 10 s this reading is credited with
        let fill = 0
        const used = wh != null && this.lastWh != null && wh >= this.lastWh
          ? (wh - this.lastWh) / 1000
          : null
        if (used != null && used <= (gap / 3.6e6) * MAX_GAP_KW) {
          fill = Math.max(0, used - this.seenSinceWh - seen)
        }
        this.fillGap(this.lastT + GAP, t, fill)
      }
      if (wh != null) {
        this.seenSinceWh = wh !== this.lastWh
          ? 0
          : this.seenSinceWh + seen
      }
      d.ah ??= {}
      for (const id in alloc.per) {
        d.apps[id] = (d.apps[id] || 0) + alloc.per[id] * k
        ;(d.ah[id] ??= hz())[hr] += alloc.per[id] * k
        const s = this.sigById(id)
        if (s) {
          s.kwh += alloc.per[id] * k
        }
      }
      d.other = (d.other || 0) + alloc.other * k
      ;(d.oh ??= hz())[hr] += alloc.other * k
      this.otherKwh += alloc.other * k
    }
    if (p > d.peak) {
      d.peak = p
      d.peakT = t
    }
    const prevDay = this.lastT
      ? dayKey(this.lastT)
      : null
    this.lastT = t
    if (wh != null) {
      if (this.lastWh != null && wh < this.lastWh) {
        d.whReset = true
      }
      this.lastWh = wh
      d.wh1 = wh
    } // whReset: the count started again (a new meter, a reset)
    this.samples.push({
      t,
      p: Math.round(p * 10) / 10,
      q: Number.isFinite(q)
        ? Math.round(q)
        : null,
      ...(ch
        ? { c: ch }
        : {}),
    }) // q: reactive power; c: each clamp or phase, when added up
    while (this.samples.length && this.samples[0].t < t - SAMPLE_HISTORY) this.samples.shift()
    const m = Math.floor(t / 60000)
    if (this.curMin !== null && m !== this.curMin && this.minN) {
      this.minutes.push([
        this.curMin * 60000,
        Math.round((this.minSum / this.minN) * 10) / 10,
        ...(this.minSunN
          ? [
              Math.round(this.minSun / this.minSunN),
            ]
          : []),
      ])
      this.minSun = 0
      this.minSunN = 0
      this.minSum = 0
      this.minN = 0
      while (this.minutes.length && this.minutes[0][0] < t - MINUTE_HISTORY) this.minutes.shift()
      if (m % 60 === 0) {
        d.base = this.baseLoad(t - 86400e3, t) ?? d.base
      } // always-on, kept with the day
    }
    if (prevDay && prevDay !== dayKey(t)) {
      this.pruneDays()
    }
    this.curMin = m
    this.minSum += p
    if (this.sunNow != null) {
      this.minSun += this.sunNow
      this.minSunN++
    }
    this.minN++
    this.checkImpossible(t, p)
    if (t - (this.lastRunTick || 0) >= 10000) {
      this.lastRunTick = t
      this.devTick(t)
      for (const s of this.sigs) {
        if (s.metered && this.meter[s.id]) {
          this.runCheck(s, t)
        }
      }
    }
    if (this.minN === 1) {
      this.checkCycles(t)
    } // once a minute
    if (this.devPending.length) {
      this.devEstimate(t)
    }
    this.now = { t, p, alloc }
    this.dataDirty = true
    this.detect(t)
  }

  // the time from t0 to t1 had no readings: kwh (from the meter's count, or 0 without one) spread evenly over it, hour by hour
  fillGap(t0, t1, kwh) {
    const hz = () => Array.from({ length: 24 }).fill(0)
    const sun = this.gapSolar
    this.gapSolar = null
    const gap = { from: t0, to: t1, parts: [] } // as spread, so the meter's own records can sharpen it (lib/gap.js)
    for (let a = t0; a < t1;) {
      const h = new Date(a)
      h.setMinutes(60, 0, 0)
      const b = Math.min(t1, h.getTime())
      const d = this.dayRec(a)
      const hr = new Date(a).getHours()
      const part = (kwh * (b - a)) / (t1 - t0)
      d.miss = (d.miss || 0) + (b - a) / 1000
      if (part > 0) {
        d.total += part
        ;(d.h ??= hz())[hr] += part
        d.other = (d.other || 0) + part
        ;(d.oh ??= hz())[hr] += part
        d.fill = (d.fill || 0) + part
        this.otherKwh += part
      }
      const share = {
        key: dayKey(a),
        hour: hr,
        total: part > 0
          ? part
          : 0,
      }
      for (const name of ['imp', 'exp', 'gen']) {
        share[name] = sun && d[`${name}H`]
          ? (sun[name] * (b - a)) / (t1 - t0)
          : 0
        if (share[name] > 0) {
          d[name] += share[name]
          d[`${name}H`][hr] += share[name]
        }
      }
      gap.parts.push(share)
      a = b
    }
    if (t1 - t0 >= 2 * 60e3) {
      this.emit('gap', gap)
    }
  }

  // keep 800 days of totals; drop the hour-by-hour split per appliance (and on-time) after 400 days
  pruneDays() {
    const keys = Object.keys(this.energy).sort()
    while (keys.length > MAX_DAYS) delete this.energy[keys.shift()]
    const cut = dayKey(Date.now() - HOURLY_DAYS * 86400e3)
    for (const k of keys) {
      if (k >= cut) {
        break
      }
      delete this.energy[k].ah
    }
    for (const id of Object.keys(this.impossible)) {
      if (!this.running[id]) {
        delete this.impossible[id]
      }
    }
  }

  newSig(name, extra = {}) {
    const s = {
      id: uid(),
      name: clean(name, 60),
      icon: null,
      room: '',
      watts: 0,
      count: 0,
      stages: [],
      runs: 0,
      totalSec: 0,
      kwh: 0,
      createdAt: Date.now(),
      exposed: true,
      statusType: 'none',
      tileAuto: true, // its tile may still be chosen for it (pairTile)
      statusCount: 1,
      steadyOutlet: false,
      steadyIdleMin: 10,
      ...extra,
    }
    this.sigs.push(s)
    this.noteRoom(s.room)
    return s
  }

  editSig(id, o = {}) {
    const s = this.sigById(id)
    if (!s) {
      throw new Error('Unknown appliance')
    }
    if (o.name != null && clean(o.name, 60)) {
      const n = clean(o.name, 60)
      const room = o.room != null
        ? this.cleanRoom(o.room)
        : s.room || ''
      if (this.sigs.some(x => x !== s && sameName(x.name, n) && (x.room || '') === room)) {
        throw new Error(`There's already an appliance called "${n}" in ${room || 'No room'}.`)
      }
      s.name = n
    } else if (
      o.room != null
      && this.sigs.some(x => x !== s && sameName(x.name, s.name) && (x.room || '') === this.cleanRoom(o.room))
    ) {
      throw new Error(`There's already an appliance called "${s.name}" in ${this.cleanRoom(o.room) || 'No room'}.`)
    }
    if (o.icon !== undefined) {
      s.icon = cleanIcon(o.icon)
    }
    if (o.room != null) {
      s.room = this.cleanRoom(o.room)
      this.noteRoom(s.room)
    }
    if (o.exposed != null) {
      s.exposed = o.exposed === true
    }
    if (o.statusType != null) {
      const type = normStatusType(o.statusType, s.statusType)
      if (type !== s.statusType) {
        delete s.tileAuto
      }
      s.statusType = type
    }
    if (o.statusCount != null) {
      s.statusCount = normStatusCount(o.statusCount)
    }
    if (o.alertLong != null) {
      if (o.alertLong === true) {
        if (!s.alertLong) {
          this.useFeature('alerts')
        }
        s.alertLong = true
      } else {
        delete s.alertLong
      }
    }
    if (o.leftMin != null) {
      const n = cleanLeft(o.leftMin)
      if (n) {
        if (!s.leftMin) {
          this.useFeature('alerts')
        }
        s.leftMin = n
      } else {
        delete s.leftMin
        delete s.use
      }
    }
    if (o.alertQuiet != null) {
      if (o.alertQuiet === true) {
        if (!this.canRest(s)) {
          throw new Error('This alert is only for a fridge or freezer measured by its own plug.')
        }
        if (!s.alertQuiet) {
          this.useFeature('alerts')
        }
        s.alertQuiet = true
      } else {
        delete s.alertQuiet
      }
    }
    if (o.alertDone != null) {
      if (o.alertDone === true) {
        if (!s.alertDone) {
          this.useFeature('alerts')
        }
        s.alertDone = true
      } else {
        delete s.alertDone
      }
    }
    if (o.variable != null && !s.metered) {
      if (o.variable === true) {
        s.variable = true
      } else {
        delete s.variable
        delete this.varBase[s.id]
      }
      delete s.oddEnds
    }
    if (o.steadyOutlet != null) {
      s.steadyOutlet = normSteady(o.steadyOutlet)
    }
    if (o.steadyIdleMin != null) {
      s.steadyIdleMin = normIdleMin(o.steadyIdleMin)
    }
    // running level and finish wait: a number is a figure typed on the settings page; '' or null goes back to learned (or the default)
    if (o.runW !== undefined && s.metered && !s.estimated) {
      if (o.runW === null || o.runW === '') {
        s.runWSet = false
        delete s.runW
      } else {
        s.runW = Math.min(5000, Math.max(0.5, +o.runW || 5))
        s.runWSet = true
      }
    }
    if (o.finishMin !== undefined && s.metered && !s.estimated) {
      if (o.finishMin === null || o.finishMin === '') {
        s.finishSet = false
        delete s.finishMin
      } else {
        s.finishMin = Math.min(240, Math.max(0, +o.finishMin || 0))
        s.finishSet = true
      }
    }
    if (o.offMains != null) {
      s.offMains = o.offMains === true
    }
    if (o.tap === false) { // no tile, said so: don't suggest one again
      s.noTile = true
      delete s.tileAuto
    } else if (o.tap === true && this.tileHint(s)) {
      s.statusType = this.tileHint(s).type
      delete s.tileAuto
      delete s.noTile
    }
    this.pairTile(s)
    this.changed()
    this.emit('sigs')
    return s
  }

  forgetSig(id) {
    const s = this.sigById(id)
    if (!s) {
      throw new Error('Unknown appliance')
    }
    this.sigs = this.sigs.filter(x => x !== s)
    for (const k of [
      this.meter,
      this.meterRun,
      this.running,
      this.activeStages,
      this.lastOffAt,
    ]) delete k[id]
    for (const e of this.events) {
      if (e.sig === id) {
        e.sig = null
        delete e.dur
        delete e.cycle
        if (e.metered) {
          e.gone = true
        }
      }
    }
    this.events = this.events.filter(e => !e.gone)
    this.changed()
    this.emit('sigs')
  }

  // ---------- settings ----------
  setSettings(o = {}) {
    const S = this.settings
    if (o.em != null) {
      const host = String(o.em.host ?? S.em.host).trim()
      if (host && !lanHost(host)) {
        throw new Error(notLanMessage([host]))
      }
      const em = {
        host: lanHost(host),
        channel: EM_CHANNEL.test(o.em.channel ?? S.em.channel)
          ? (o.em.channel ?? S.em.channel)
          : 'auto',
      }
      if (em.host !== S.em.host || em.channel !== S.em.channel) {
        // another meter: its count isn't comparable (today left out of the check)
        S.em = em
        this.lastWh = null
        // another meter or clamps: what was known about circuits no longer holds
        for (const e of this.events) delete e.ch
        for (const s of this.sigs) {
          if (s.signature) {
            delete s.signature.ch
          }
        }
        this.seenSinceWh = 0
        const d = this.energy[dayKey(Date.now())]
        if (d?.wh0 != null) {
          d.whReset = true
        }
        this.emit('em')
      }
    }
    if (o.shellyHosts != null) {
      const bad = rejectedHosts(o.shellyHosts)
      if (bad.length) {
        throw new Error(notLanMessage(bad))
      }
      S.shellyHosts = hostList(o.shellyHosts)
      this.emit('shellyHosts')
    }
    if (o.threshold != null) {
      S.threshold = Math.min(2000, Math.max(10, Math.round(+o.threshold) || 40))
    }
    if (o.standbyThreshold != null) {
      S.standbyThreshold = Math.min(50, Math.max(0, +o.standbyThreshold || 0))
    }
    if (o.currency != null) {
      S.currency = cleanCurrency(o.currency)
    }
    if (o.tariff != null) {
      S.tariff = cleanTariff(o.tariff)
      if (!S.tariff.periods.length || S.tariff.mode !== 'tou') {
        if (S.cheapTile && !S.features.solar) {
          S.cheapTile = false
          this.emit('tiles')
        }
      }
    }
    if (o.other != null) {
      S.other = { on: o.other.on !== false, name: clean(o.other.name ?? S.other.name, 32) || 'Other appliances' }
      this.emit('tiles')
    }
    if (o.homeMeter != null) {
      const h = o.homeMeter
      S.homeMeter = {
        on: typeof h.on === 'boolean'
          ? h.on
          : S.homeMeter.on,
        name: meterName(h.name ?? S.homeMeter.name),
      }
      this.emit('homeMeter')
    }
    if (o.provider != null) {
      S.provider = {
        name: cleanProvider(o.provider.name ?? S.provider.name),
        inMeter: typeof o.provider.inMeter === 'boolean'
          ? o.provider.inMeter
          : S.provider.inMeter,
      }
      this.emit('homeMeter') // the meter's name may include it
    }
    if (o.weather != null) {
      const w = cleanWeather({
        ...S.weather,
        ...o.weather,
      })
      if (o.weather.on === true && !w.on) {
        throw new Error('Find your town first, then turn the weather on.')
      }
      S.weather = w
      if (w.on && !this.solarOn()?.gen) {
        this.useFeature('costs')
      }
      this.emit('sky')
    }
    if (o.features != null) {
      for (const k of [
        'costs',
        'alerts',
        'advanced',
        'solar',
        'clean',
      ]) {
        if (typeof o.features[k] === 'boolean') {
          if (k === 'solar' && o.features[k] !== S.features[k]) {
            this.restartCount()
          }
          S.features[k] = o.features[k]
        }
      }
      if (S.cheapTile && !S.features.solar && !(S.tariff.mode === 'tou' && S.tariff.periods.length)) {
        S.cheapTile = false // it had only spare solar to follow
      }
      this.emit('features')
      this.emit('tiles')
      this.emit('sky')
      this.emit('clean')
    }
    if (o.solar != null) {
      const v = cleanSolar({
        ...S.solar,
        ...o.solar,
      })
      if (v.gen && v.gen === S.em.channel) {
        throw new Error('The solar clamp can\'t be the one on the main supply.')
      }
      if (v.gen !== S.solar.gen || v.flip !== S.solar.flip) {
        this.restartCount()
      }
      S.solar = v
      this.emit('em')
      this.emit('sky')
      this.emit('sky')
    }
    if (o.clean != null) {
      const was = S.clean
      const key = String(o.clean.key ?? '').trim()
      const c = cleanClean({
        ...was,
        ...o.clean,
        key: o.clean.forgetKey === true
          ? ''
          : key || was.key, // left empty: the one it has
      })
      if (key && c.key !== key) {
        throw new Error('That doesn\'t look like an Electricity Maps key. Copy it again from their site.')
      }
      if (c.zone !== was.zone && was.zone) {
        this.forgetCarbon() // another grid's hours say nothing about this one
      }
      S.clean = c
      this.emit('clean')
      this.emit('tiles')
    }
    if (o.cheapTile != null) {
      const want = o.cheapTile === true
      if (want && !S.features.solar && !(S.tariff.mode === 'tou' && S.tariff.periods.length)) {
        throw new Error('"Cheap power now" needs a time-of-use plan with at least one period.')
      }
      S.cheapTile = want
      this.emit('tiles')
    }
    if (o.budget != null) {
      const b = +o.budget
      if (!(b >= 0 && b <= 1e6)) {
        throw new Error('The budget must be a number from 0 (none) up.')
      }
      S.budget = Math.round(b * 100) / 100
      if (!S.budget && S.budgetTile) {
        S.budgetTile = false
      }
      this.emit('tiles')
    }
    if (o.billDay != null) {
      S.billDay = normBillDay(o.billDay)
    }
    if (o.overKw != null) {
      S.overKw = cleanOver(o.overKw)
      this.over = null
      if (S.overKw) {
        this.useFeature('alerts')
      }
      this.emit('tiles')
    }
    if (o.budgetTile != null) {
      S.budgetTile = o.budgetTile === true && S.budget > 0 && hasPlan(S.tariff)
      this.emit('tiles')
    }
    this.changed()
  }

  // the power bills typed in on the settings page, each compared with the readings for the same days
  addBill(bill) {
    const [b] = cleanBills([bill])
    if (!b) {
      throw new Error('Enter the first and last day on the bill, and the amount.')
    }
    if (b.to >= dayKey(Date.now())) {
      throw new Error('The bill\'s last day must be before today.')
    }
    this.settings.bills = cleanBills([
      ...this.settings.bills.filter(x => x.from !== b.from || x.to !== b.to),
      b,
    ].sort((a, c) => a.to.localeCompare(c.to)))
    this.useFeature('costs')
    this.changed()
  }

  removeBill(from, to) {
    this.settings.bills = this.settings.bills.filter(x => x.from !== from || x.to !== to)
    this.changed()
  }

  // another company's plan, to see what it would have cost (trialCosts() in lib/engine-reports.js)
  setTrial(t) {
    const v = cleanTrial(t, cleanTariff)
    if (!v) {
      throw new Error('Type the other plan\'s price per kWh.')
    }
    this.settings.trial = v
    this.useFeature('costs')
    this.changed()
  }

  // "Would solar pay off?" (lib/solar-plan.js)
  setSolarPlan(o) {
    const p = cleanSolarPlan({
      ...this.settings.solarPlan,
      ...o,
    })
    if (o?.on === true && !p.on) {
      throw new Error('Find your town first.')
    }
    this.settings.solarPlan = p
    if (p.on) {
      this.useFeature('costs')
    }
    this.changed()
  }

  // since when the sunshine hasn't come (ms); 0 when it's fine
  noteSun(since) {
    if (this.settings.solarPlan.since !== since) {
      this.settings.solarPlan.since = since
      this.changed()
    }
  }

  clearTrial() {
    this.settings.trial = null
    this.changed()
  }

  // the plan being tried becomes the home's own, and the one it had takes its place, so it can be put back
  useTrial() {
    const S = this.settings
    if (!S.trial) {
      throw new Error('There\'s no other plan to use.')
    }
    const was = {
      name: S.provider.name,
      tariff: S.tariff,
      sell: S.solar.rate,
    }
    const { name, tariff, sell } = S.trial
    this.setSettings({
      tariff,
      ...(name
        ? {
            provider: { ...S.provider, name },
          }
        : {}),
      ...(S.features.solar
        ? {
            solar: { rate: sell },
          }
        : {}),
    })
    S.trial = cleanTrial(was, cleanTariff)
    this.changed()
  }

  // the power company's figures: kept only for the days there are readings to set beside them
  saveUsage({ days } = {}) {
    const all = cleanUsage({
      days,
      at: Date.now(),
    })
    const kept = Object.entries(all?.days || {}).filter(([k]) => this.energy[k]?.total > 0)
    if (!kept.length) {
      throw new Error('There are no readings here for the days in that file, so there\'s nothing to compare.')
    }
    this.usage = {
      days: Object.fromEntries(kept),
      at: all.at,
    }
    this.useFeature('costs')
    this.changed()
    return { days: kept.length }
  }

  clearUsage() {
    this.usage = null
    this.changed()
  }

  usageCheck() {
    return compareUsage(this.usage, this.energy, !!this.solarOn())
  }

  billChecks() {
    return this.settings.bills.map(b => checkBill(b, this.energy, this.settings.tariff, this.solarOn())).reverse()
  }

  /** What the settings page needs, in one go. Never includes anything secret (the web page's PIN, the Electricity Maps key). */
  view() {
    const today = this.energy[dayKey(Date.now())] || {}
    const plugged = s => s.metered && !s.estimated
    const est = this.estSummary()
    const hid = new Set(this.settings.devHidden)
    const trackedBy = new Map(this.sigs.flatMap(s => this.devsOf(s).map(d => [d, s.id])))
    return {
      solar: this.solarSummary(),
      clean: this.cleanSummary(),
      settings: {
        ...this.settings,
        web: webPublic(this.settings.web),
        clean: cleanPublic(this.settings.clean),
      },
      now: this.now
        ? {
            t: this.now.t,
            p: Math.round(this.now.p),
            other: Math.round(this.now.alloc.other),
            over: this.overNow(),
          }
        : null,
      otherToday: today.other || 0,
      haveDays: Object.keys(this.energy).filter(k => k < dayKey(Date.now()) && this.energy[k].total > 0).length,
      sigs: this.sigs.map(s => ({
        id: s.id,
        name: s.name,
        icon: s.icon,
        pic: s.icon || iconForName(s.name), // what to draw: Automatic goes by the name
        room: s.room || '',
        watts: Math.round(s.watts || 0),
        runs: s.runs || 0,
        kwh: s.kwh || 0,
        today: today.apps?.[s.id] || 0,
        running: !!this.running[s.id],
        nowW: Math.round(this.now?.alloc.per[s.id] || 0),
        stages: (s.stages || []).length,
        metered: !!s.metered,
        estimated: !!s.estimated,
        estW: s.estW ?? null,
        estNow: s.estimated
          ? Math.round(this.estWatts(s) * 10) / 10
          : null,
        devId: s.devId || null,
        devName: s.devId
          ? this.devsOf(s)
              .map(id => this.device(id)?.name || 'a device not connected')
              .join(' + ')
          : null,
        devOk: s.devId
          ? this.devsOf(s).every(id => this.device(id) && this.device(id).reachable !== false)
          : null,
        devs: this.devsOf(s).map(id => ({
          id,
          name: this.device(id)?.name || id,
          ok: !!this.device(id) && this.device(id).reachable !== false,
        })),
        relink: s.relink || null,
        exposed: s.exposed !== false,
        statusType: s.statusType,
        tileAuto: !!s.tileAuto,
        tileHint: s.noTile
          ? null
          : this.tileHint(s),
        statusCount: s.statusCount,
        steadyOutlet: s.steadyOutlet,
        steadyIdleMin: s.steadyIdleMin,
        runW: s.metered && !s.estimated
          ? this.runLevel(s)
          : null,
        runSrc: this.runSet(s)
          ? 'set'
          : s.learn?.runW != null
            ? 'learned'
            : 'default',
        finishMin: s.metered && !s.estimated
          ? Math.round(this.finishSecs(s) / 6) / 10
          : null,
        finishSrc: this.finishSet(s)
          ? 'set'
          : s.learn?.finishSec != null
            ? 'learned'
            : 'default',
        learnCycles: s.learn?.cycles || 0,
        standbyLearned: s.learn?.standby ?? null,
        standbyW: s.standbyW != null
          ? Math.round(s.standbyW * 10) / 10
          : null,
        remaining: this.remainingSec(s.id),
        lastSeen: s.lastSeen || null,
        cycle: (c => (c
          ? { name: c.name, sure: c.sure }
          : null))(this.running[s.id] && !noProgrammes(s) && this.cycleNow(s)),
        phase: this.phaseNow(s),
        busy: /^(?:Cooking|Emptying|Heating|Cooling)/.test(this.phaseNow(s) || ''), // at work, though too short to count as a run yet
        kind: kindOf(s), // the appliances that show what they're doing
        spinKnown: plugged(s) && kindOf(s) === 'washer' && spinLevel(s, this.runLevel(s)) != null,
        noCycles: noProgrammes(s),
        alertLong: !!s.alertLong,
        alertDone: !!s.alertDone,
        leftMin: s.leftMin || 0,
        leftOn: this.leftOn(s),
        alertQuiet: !!s.alertQuiet,
        rest: this.restNow(s),
        wholeCycle: !!s.profile,
        longRun: this.longNow(s),
        variable: !!s.variable,
        sure: this.confidence(s),
        varHint: !s.variable && !s.metered && (s.oddEnds || 0) >= 3 && s.oddEnds >= (s.runs || 0) * 0.4,
        circuit: s.metered
          ? null
          : this.signatureOf(s).ch || null,
        cycles:
          s.metered && !s.estimated
            ? progStats(s).map(({ id, name, dur, kwh, n }) => ({ id, name, dur, kwh, n }))
            : [],
      })),
      devices: this.devices.map(a => ({
        id: a.id,
        name: a.name,
        type: a.type,
        on: a.on,
        watts: a.values?.Watts ?? null,
        protocol: a.protocol,
        host: a.host || null,
        reachable: a.reachable !== false,
        sensor: isSensor(a),
        model: a.model || '',
        source: a.source || null,
        est: est[a.id] || null,
        tracked: trackedBy.get(a.id) || null,
        hidden: hid.has(a.id),
        room: this.settings.devRooms[a.id] || '',
      })),
      matter: this.matterDevices,
      matterSystem: this.matterSystem,
      patterns: this.patterns(),
      recent: this.recentSwitches(),
      teach: this.teachStatus(),
      imported: this.imported,
      insights: this.insights(),
      live: this.liveNow(),
      peak: this.dayPeak(),
      month: this.monthStatus(),
      health: this.health(),
    }
  }
}
Object.assign(Engine.prototype, solarMethods, cleanMethods, stepMethods, learnMethods, deviceMethods, reportMethods, watchMethods)
