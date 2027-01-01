// Record readings for tuning: the whole-house meter's every reading (watts, and reactive power where the meter gives it) and
// every change of the devices this plugin reads, for up to 7 days, to a compressed file in <data>/recordings. Replayed through
// the engine (test/replay.mjs), it shows how well appliances are found and named in a real home, so changes can be tuned on
// real readings. Only when asked; the newest 5 are kept. The file kept on the Homebridge computer has the devices' own ids and
// names; a download never does: anonymize() gives each device a number ("device 1") and, where an appliance tracks it, the
// kind of appliance from its icon ("kettle"), and drops everything else that could say whose home it is.
//
// A restart doesn't end a recording: what's being recorded is noted in current.json beside the files, and it carries on from there
// (resume()). The file grows by a whole piece every few minutes, each compressed on its own, so a power cut loses only the last
// few minutes and never the file: a piece cut short is taken off before the next one is added.
//
// The file: gzip of JSON lines. First { v: 1, start, plugin, threshold }, then
//   ["m", t, watts, reactive|null]                        a meter reading
//   ["g", t]                                              nothing was recorded between the line before and this one (a restart)
//   ["d", t, id, name|null, on|null, watts|null, type|null] a device that changed (name and type the first time it's seen)
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import zlib from 'node:zlib'

import { privateDir } from './private-dir.js'

const gunzip = promisify(zlib.gunzip)
const gzip = promisify(zlib.gzip)
const KEEP = 5
const MAX_HOURS = 168
const PIECE_MS = 5 * 60e3 // how often what's been recorded goes to the file
const PIECE_LINES = 5000 // or sooner, when there's a lot
const DAY_BYTES = 1.2e6 // about what a day takes, compressed
const SPARE = 200e6 // disk space that's left alone
const NOTE = 'current.json'
const NAME_RE = /^rec-\d{4}-\d\d-\d\d-\d{4}(?:\d\d)?\.jsonl\.gz$/ // without the seconds: from before 1.2.0
function r1(v) {
  return typeof v === 'number' && Number.isFinite(v)
    ? Math.round(v * 10) / 10
    : null
}

// each clamp's or phase's watts by its key ("em1:0"): nothing else is kept, so a download can't carry anything more
function channels(ch) {
  return Object.fromEntries(
    Object.entries(ch || {})
      .filter(([k]) => /^(?:em1?|pm1|switch|emeter|meter):\d$/.test(k))
      .map(([k, v]) => [
        k,
        r1(v),
      ]),
  )
}

export class Recorder {
  constructor({ dir, log, plugin = '' }) {
    this.dir = path.join(dir, 'recordings')
    this.log = log
    this.plugin = plugin
    this.cur = null
  }

  /** About how many bytes a recording of `hours` takes. */
  static size(hours) {
    return Math.round((hours / 24) * DAY_BYTES)
  }

  /** Bytes free where recordings go, or null when that can't be told. */
  free() {
    try {
      const f = fs.statfsSync(privateDir(this.dir))
      return f.bavail * f.bsize
    } catch {
      return null
    }
  }

  /** Start recording for `hours` (1-168). */
  start(hours = 24, settings = {}) {
    if (this.cur) {
      throw Object.assign(new Error('Already recording.'), { user: true })
    }
    hours = Math.min(MAX_HOURS, Math.max(1, Math.round(+hours) || 24))
    privateDir(this.dir)
    const free = this.free()
    if (free != null && free < 3 * Recorder.size(hours) + SPARE) {
      throw Object.assign(new Error(`There isn't enough free space on the Homebridge computer: ${Math.round(free / 1e6)} MB.`), { user: true })
    }
    const p2 = n => String(n).padStart(2, '0')
    const nameAt = d => `rec-${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}.jsonl.gz`
    // never the file of another one: two started in the same second, or a clock put back
    let at = Date.now()
    while (fs.existsSync(path.join(this.dir, nameAt(new Date(at))))) at += 1000
    const name = nameAt(new Date(at))
    const now = Date.now()
    this.open({
      name,
      start: now,
      until: now + hours * 3600e3,
      bytes: 0,
    })
    this.write({
      v: 1,
      start: now,
      plugin: this.plugin,
      threshold: settings.threshold ?? null,
    })
    this.flush()
    if (this.cur) {
      this.log.info(`Recording readings for ${hours >= 48
        ? `${Math.round(hours / 24)} days`
        : `${hours} h`} to ${this.cur.file}`)
      this.prune()
    }
    return this.status()
  }

  /** After a restart: carry on with the recording it interrupted, or finish it off when its time is up. */
  resume(now = Date.now()) {
    if (this.cur) {
      return
    }
    let c
    try {
      c = JSON.parse(fs.readFileSync(path.join(this.dir, NOTE), 'utf8'))
    } catch {
      return // nothing was being recorded
    }
    const file = NAME_RE.test(c?.name) && path.join(this.dir, c.name)
    try {
      const { size } = fs.statSync(file)
      if (!(c.bytes > 0) || size < c.bytes || !Number.isFinite(c.until) || !(c.start <= now)) {
        throw new Error('its file isn\'t as it was left')
      }
      if (size > c.bytes) {
        fs.truncateSync(file, c.bytes) // a piece cut short by a power cut
      }
    } catch (e) {
      this.forget()
      this.log.warn(`The recording that was running couldn't be carried on: ${e.message}`)
      return
    }
    if (now >= Math.min(c.until, c.start + MAX_HOURS * 3600e3)) {
      this.forget()
      this.log.info(`Recording finished while the plugin wasn't running: ${c.name}`)
      return
    }
    this.open(c)
    this.write(['g', now])
    this.flush()
    if (this.cur) {
      this.log.info(`Carrying on with the recording ${c.name}, until ${new Date(c.until).toLocaleString()}.`)
    }
  }

  open({ name, start, until, bytes }) {
    const c = {
      name,
      file: path.join(this.dir, name),
      start,
      until,
      bytes,
      lines: [],
      seen: new Map(),
    }
    this.cur = c
    c.timer = setTimeout(() => {
      if (this.cur === c) {
        this.stop()
      }
    }, Math.max(0, until - Date.now()))
    c.timer.unref?.()
    c.pieces = setInterval(() => this.cur === c && this.flush(), PIECE_MS)
    c.pieces.unref?.()
  }

  // what's been recorded since the last time goes to the file, and how long the file is now to the note
  flush() {
    const c = this.cur
    if (!c || !c.lines.length) {
      return
    }
    const piece = zlib.gzipSync(`${c.lines.join('\n')}\n`)
    c.lines = []
    try {
      fs.appendFileSync(c.file, piece, { mode: 0o600 })
      c.bytes += piece.length
      const note = path.join(this.dir, NOTE)
      fs.writeFileSync(`${note}.new`, JSON.stringify({
        name: c.name,
        start: c.start,
        until: c.until,
        bytes: c.bytes,
      }), { mode: 0o600 })
      fs.renameSync(`${note}.new`, note)
    } catch (e) {
      // a write that fails ends this recording only: its timers too, so they can't stop a later one
      this.log.warn(`Recording stopped: ${e.message}`)
      this.cur = null
      clearTimeout(c.timer)
      clearInterval(c.pieces)
      this.forget()
    }
  }

  forget() {
    try {
      fs.unlinkSync(path.join(this.dir, NOTE))
    } catch {}
  }

  write(x) {
    const c = this.cur
    if (!c) {
      return
    }
    c.lines.push(JSON.stringify(x))
    if (c.lines.length >= PIECE_LINES) {
      this.flush()
    }
  }

  sample(t, p, q = null, ch = null) {
    if (this.cur) {
      if (t >= this.cur.until) {
        return this.stop()
      }
      this.write([
        'm',
        t,
        r1(p),
        r1(q),
        ...(ch
          ? [
              channels(ch),
            ]
          : []),
      ])
    }
  }

  // a source's whole list: only the devices that changed since the last one are written
  devices(list, t = Date.now()) {
    const c = this.cur
    if (!c) {
      return
    }
    for (const a of list || []) {
      const w = r1(a.values?.Watts)
      const on = typeof a.on === 'boolean'
        ? a.on
        : null
      const prev = c.seen.get(a.id)
      if (prev && prev.on === on && prev.w === w) {
        continue
      }
      this.write([
        'd',
        t,
        String(a.id).slice(0, 200),
        prev
          ? null
          : String(a.name || '').slice(0, 80),
        on,
        w,
        prev
          ? null
          : String(a.type || '').slice(0, 30),
      ])
      c.seen.set(a.id, { on, w })
    }
  }

  stop() {
    if (!this.cur) {
      return this.status()
    }
    this.flush()
    const c = this.cur
    if (!c) {
      return this.status() // it couldn't be written
    }
    this.cur = null
    clearTimeout(c.timer)
    clearInterval(c.pieces)
    this.forget()
    this.log.info(`Recording finished: ${Math.round((Date.now() - c.start) / 360e3) / 10} h, ${c.name}`)
    return this.status()
  }

  /** The plugin is stopping: keep what there is, for resume() to carry on with. */
  pause() {
    this.flush()
    const c = this.cur
    if (c) {
      this.cur = null
      clearTimeout(c.timer)
      clearInterval(c.pieces)
    }
  }

  status() {
    const c = this.cur
    return {
      on: !!c,
      name: c?.name || null,
      start: c?.start || null,
      until: c?.until || null,
      folder: this.dir,
      weekBytes: Recorder.size(MAX_HOURS),
      list: this.list(),
    }
  }

  list() {
    try {
      return fs
        .readdirSync(this.dir)
        .filter(f => NAME_RE.test(f))
        .map(f => ({ name: f, size: fs.statSync(path.join(this.dir, f)).size, recording: f === this.cur?.name }))
        .sort((a, b) => b.name.localeCompare(a.name))
    } catch {
      return []
    }
  }

  prune() {
    for (const f of this.list()
      .filter(x => !x.recording)
      .slice(KEEP - 1)) {
      try {
        fs.unlinkSync(path.join(this.dir, f.name))
      } catch {}
    }
  }

  /** A finished recording's bytes (by listed name only), anonymized for download (see anonymize()). */
  read(name, opts = {}) {
    const f = this.list().find(x => x.name === name && !x.recording)
    if (!f) {
      throw new Error('That isn\'t one of the finished recordings.')
    }
    return anonymize(fs.readFileSync(path.join(this.dir, name)), opts)
  }

  /** The same, a little at a time: a week is half a million readings, and the meter must keep being read meanwhile. */
  async readGently(name, opts = {}) {
    const rows = (await gunzip(fs.readFileSync(this.path(name)))).toString('utf8').split('\n').filter(Boolean)
    const safe = anonymizer(rows[0], opts)
    const out = [safe.head]
    for (let i = 1; i < rows.length; i++) {
      const line = safe.line(rows[i])
      if (line) {
        out.push(line)
      }
      if (i % 20000 === 0) {
        await new Promise(resolve => setImmediate(resolve))
      }
    }
    return gzip(`${out.join('\n')}\n`)
  }

  // a finished recording's file (by listed name only)
  path(name) {
    const f = this.list().find(x => x.name === name && !x.recording)
    if (!f) {
      throw Object.assign(new Error('That isn\'t one of the finished recordings.'), { user: true })
    }

    return path.join(this.dir, f.name)
  }

  remove(name) {
    const f = this.list().find(x => x.name === name && !x.recording)
    if (!f) {
      throw new Error('That isn\'t one of the finished recordings.')
    }
    fs.unlinkSync(path.join(this.dir, name))
    return true
  }
}

// A recording made safe to share: devices become "device 1", "device 2"… (in the order they first appear), each with only
// the kind of appliance it powers where one tracks it (kindOf(id), e.g. "kettle") and its generic type (Switch, Outlet…);
// no ids, names, addresses or rooms. Times are kept (what an appliance does depends on the time of day), with the time
// zone's offset so they can be read as local times. Older recordings are made safe the same way.
function anonymize(buf, opts) {
  const rows = zlib.gunzipSync(buf).toString('utf8').split('\n').filter(Boolean)
  const safe = anonymizer(rows[0], opts)
  return zlib.gzipSync(`${[
    safe.head,
    ...rows.slice(1).map(safe.line).filter(Boolean),
  ].join('\n')}\n`)
}
function anonymizer(first, { kindOf = () => null, tzOffsetMin = -new Date().getTimezoneOffset() } = {}) {
  const ids = new Map()
  const head = (() => {
    try {
      return JSON.parse(first)
    } catch {
      return {}
    }
  })()
  return {
    head: JSON.stringify({
      v: 2,
      anonymized: true,
      start: head.start ?? null,
      tzOffsetMin,
      threshold: head.threshold ?? null,
      format: {
        m: '["m", time ms UTC, whole-house watts, reactive VAR or null, and when several clamps are added up: each one\'s watts]',
        d: '["d", time ms UTC, device, kind of appliance or null, on/off or null, watts or null, device type or null]',
        g: '["g", time ms UTC]: nothing was recorded between the line before and this one',
      },
    }),
    line(text) {
      let x
      try {
        x = JSON.parse(text)
      } catch {
        return null
      }
      if (x[0] === 'm') {
        return JSON.stringify([
          'm',
          x[1],
          x[2],
          x[3] ?? null,
          ...(x[4] && typeof x[4] === 'object'
            ? [
                channels(x[4]),
              ]
            : []),
        ])
      }
      if (x[0] === 'g') {
        return JSON.stringify(['g', x[1]])
      }
      if (x[0] !== 'd') {
        return null
      }
      const first = !ids.has(x[2])
      if (first) {
        ids.set(x[2], `device ${ids.size + 1}`)
      }

      let kind = null
      if (first) {
        try {
          kind = kindOf(x[2]) || null
        } catch {}
      }

      const type = first && /^[A-Z ]{1,30}$/i.test(x[6] || '')
        ? x[6]
        : null
      return JSON.stringify([
        'd',
        x[1],
        ids.get(x[2]),
        first ? kind : null,
        typeof x[4] === 'boolean'
          ? x[4]
          : null,
        r1(x[5]),
        type,
      ])
    },
  }
}
