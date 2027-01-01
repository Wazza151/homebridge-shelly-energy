// The settings page's server side, without the Homebridge UI library (so it can be tested on its own): passes each request
// from the page to the running plugin over its local link (lib/control.js), and splits large files into pieces, because the
// Homebridge UI's connection to the page is meant for small messages.
import crypto from 'node:crypto'
import path from 'node:path'

import { callPlugin } from '../control.js'
import { readUsage } from '../usage-file.js'

const SLOW = { shellyFind: 120000, recScore: 600000 } // actions that take longer than the usual 20 s
const PIECE = 256 * 1024
const MAX_FILE = 20 * 1024 * 1024 // a two-year backup is about 3 MB
const MAX_UPLOADS = 2 // uploads kept at once: a new one replaces the oldest
const KEEP = 10 * 60e3
const AT_ONCE = 2 // files in memory at once, each way
export const ACTIONS = new Set([
  'view',
  'summary',
  'report',
  'forecast',
  'weatherFind',
  'zoneFind',
  'bills',
  'lastMonth',
  'usage',
  'usageClear',
  'trial',
  'trialSet',
  'trialClear',
  'trialUse',
  'solarPlan',
  'solarPlanSet',
  'addBill',
  'removeBill',
  'setSettings',
  'editSig',
  'forgetSig',
  'nameCluster',
  'tileFor',
  'teachStart',
  'teachFinish',
  'teachCancel',
  'dismiss',
  'track',
  'untrack',
  'estWatts',
  'estReset',
  'keepSteps',
  'forgetLearned',
  'hideDevice',
  'roomOrder',
  'roomRename',
  'roomRemove',
  'roomAdd',
  'setDevRoom',
  'dismissTip',
  'tipDone',
  'tipUndone',
  'outcomes',
  'matterAdd',
  'matterRetry',
  'matterRemove',
  'importBackup',
  'shellyFind',
  'nameCycle',
  'forgetCycle',
  'matterRefresh',
  'combine',
  'separate',
  'mergeSig',
  'recStart',
  'recStop',
  'recRemove',
  'recScore',
  'answerStep',
  'forgetCircuit',
  'webSetPin',
  'webSet',
  'webSignOutAll',
]) // web*: only from the Homebridge UI, never from the web page itself (lib/web.js)

export function makeHandlers(storagePath, call = callPlugin, allowed = ACTIONS) {
  const dataDir = path.join(storagePath, 'home-energy')
  const uploads = new Map()
  const downloads = new Map()
  const tidy = () => {
    const t = Date.now() - KEEP
    for (const m of [uploads, downloads]) {
      for (const [k, v] of m) {
        if (v.at < t) {
          m.delete(k)
        }
      }
    }
  }
  const fail = (m) => {
    throw new Error(m)
  }
  const room = (m) => {
    while (m.size >= AT_ONCE) m.delete(m.keys().next().value)
  } // the oldest makes way
  return {
    '/call': async ({ action, args } = {}) => {
      if (!allowed.has(action)) {
        fail('Unknown action')
      }
      try {
        return { ok: true, result: await call(dataDir, action, args || {}, SLOW[action]) }
      } catch (e) {
        return { ok: false, error: e.message, notRunning: !!e.notRunning }
      }
    },
    // a file chosen on the page, sent in pieces: start -> piece × n -> finish (which imports it)
    '/upload/start': async ({ size, name } = {}) => {
      tidy()
      if (!(size > 0) || size > MAX_FILE) {
        fail('That file is too large to be an export.')
      }
      while (uploads.size >= MAX_UPLOADS) {
        uploads.delete(uploads.keys().next().value)
      }
      const id = crypto.randomBytes(8).toString('hex')
      room(uploads)
      uploads.set(id, {
        parts: [],
        size: +size,
        name: String(name || '').slice(0, 80),
        at: Date.now(),
      })
      return { id, piece: PIECE }
    },
    '/upload/piece': async ({ id, i, data } = {}) => {
      const u = uploads.get(id)
      if (!u) {
        fail('The upload expired; choose the file again.')
      }
      if (typeof data !== 'string' || data.length > PIECE || !Number.isInteger(i) || i < 0) {
        fail('Bad piece')
      }
      // never more in total than the size the page declared at the start
      const total = u.parts.reduce((n, p, k) => n + (k === i
        ? 0
        : p.length), 0) + data.length
      if (i * PIECE >= u.size || total > u.size) {
        fail('That file is larger than it said it was; choose it again.')
      }
      u.parts[i] = data
      u.at = Date.now()
      return true
    },
    '/upload/finish': async ({ id } = {}) => {
      const u = uploads.get(id)
      uploads.delete(id)
      if (!u) {
        fail('The upload expired; choose the file again.')
      }
      const text = u.parts.join('')
      let data
      try {
        data = JSON.parse(text)
      } catch {
        return { ok: false, error: 'That file isn\'t a backup (it isn\'t JSON).' }
      }
      try {
        return { ok: true, result: await call(dataDir, 'importFile', { data, name: u.name }, 120000) }
      } catch (e) {
        return { ok: false, error: e.message, notRunning: !!e.notRunning }
      }
    },
    // a usage file from the power company: read here, and looked at on the page first. Only its kWh for each day goes on to the
    // plugin, once it's accepted (save); the file itself is never kept
    '/upload/usage': async ({ id, columns, save } = {}) => {
      const u = uploads.get(id)
      if (!u) {
        fail('The upload expired; choose the file again.')
      }
      u.at = Date.now()
      try {
        const result = readUsage(u.parts.join(''), columns)
        if (save === true && !result.error) {
          uploads.delete(id)
          await call(dataDir, 'usageSave', { days: result.days })
        }
        return { ok: true, result }
      } catch (e) {
        return {
          ok: false,
          error: e.user || e.notRunning || save
            ? e.message
            : 'That file couldn\'t be read.',
          notRunning: !!e.notRunning,
        }
      }
    },
    // a recording (Settings → Data → Record readings), fetched in pieces like a backup
    '/rec/start': async ({ name } = {}) => {
      tidy()
      try {
        const { data } = await call(dataDir, 'recRead', { name }, 60000)
        const id = crypto.randomBytes(8).toString('hex')
        room(downloads)
        downloads.set(id, {
          text: data,
          at: Date.now(),
        })
        return {
          ok: true,
          id,
          n: Math.ceil(data.length / PIECE),
        }
      } catch (e) {
        return { ok: false, error: e.message }
      }
    },
    '/rec/piece': async ({ id, i } = {}) => {
      const d = downloads.get(id)
      if (!d) {
        fail('The download expired; try again.')
      }
      const part = d.text.slice(i * PIECE, (i + 1) * PIECE)
      if ((i + 1) * PIECE >= d.text.length) {
        downloads.delete(id)
      }
      return part
    },
    // this plugin's own data as a file, fetched in pieces
    '/export/start': async ({ csv } = {}) => {
      tidy()
      try {
        // csv: 'day' or 'hour' gives the readings as a spreadsheet file instead
        const file = csv
          ? await call(dataDir, 'readingsCsv', { by: csv }, 60000)
          : null
        const { savedAs, ...data } = file
          ? { savedAs: file.name }
          : await call(dataDir, 'exportData', {}, 60000)
        const text = file
          ? file.text
          : JSON.stringify(data)
        const id = crypto.randomBytes(8).toString('hex')
        room(downloads)
        downloads.set(id, {
          text,
          at: Date.now(),
        })
        return {
          ok: true,
          id,
          n: Math.ceil(text.length / PIECE),
          savedAs,
          folder: path.join(dataDir, 'backups'),
        }
      } catch (e) {
        return { ok: false, error: e.message, notRunning: !!e.notRunning }
      }
    },
    '/export/piece': async ({ id, i } = {}) => {
      const d = downloads.get(id)
      if (!d) {
        fail('The download expired; try again.')
      }
      const part = d.text.slice(i * PIECE, (i + 1) * PIECE)
      if ((i + 1) * PIECE >= d.text.length) {
        downloads.delete(id)
      }
      return part
    },
  }
}
