// Shared by the tests on real recordings: finding the recordings, and an engine on a pretend clock.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const DATA = process.env.REAL_DATA || path.join(HERE, 'data')
export const DAY = 86400
export const T0 = new Date(2026, 1, 2).getTime() // a Monday

const args = process.argv.slice(2)
/** --name value from the command line. */
export function option(name, otherwise = null) {
  const i = args.indexOf(`--${name}`)
  return i < 0
    ? otherwise
    : args[i + 1]
}

// --code <folder>: another copy of the plugin, such as the last release, to compare with
const code = path.resolve(option('code', path.join(HERE, '../..')))
// eslint-disable-next-line antfu/no-top-level-await -- only known when it runs
const { Engine } = await import(pathToFileURL(path.join(code, 'lib/engine.js')).href)

/** The days recorded, those with no long hole in them. least: kWh used that day. */
export function recordings(least = 0.02) {
  const file = path.join(DATA, 'index.json')
  if (!fs.existsSync(file)) {
    console.error('No recordings yet. Get them first (a download of about 300 MB, 3 GB unpacked): node test/real/prepare.js')
    process.exit(1)
  }
  return JSON.parse(fs.readFileSync(file)).filter(r => r.gap < 2500 && r.kwh > least)
}

/** The recordings by appliance, each one's days in order: [{ key, kind, dev, days }]. */
export function appliances(list) {
  const by = new Map()
  for (const r of list) {
    const key = `${r.kind} ${r.dev}`
    if (!by.has(key)) {
      by.set(key, {
        key,
        kind: r.kind,
        dev: r.dev,
        days: [],
      })
    }
    by.get(key).days.push(r)
  }
  for (const a of by.values()) {
    a.days.sort((x, y) => x.day < y.day
      ? -1
      : 1)
  }
  return [
    ...by.values(),
  ]
}

/** One day's watts, a number for each second. */
export function load(file) {
  const b = fs.readFileSync(path.join(DATA, file))
  return new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + DAY * 2))
}

/** When it really ran that day, [from, to] in seconds: apart when it was quiet for 45 minutes. */
export function runsOf(w, least) {
  const out = []
  let from = null
  let last = null
  for (let i = 0; i < w.length; i++) {
    if (w[i] < 10) {
      continue
    }
    if (from == null) {
      from = i
    } else if (i - last > 2700) {
      out.push([from, last])
      from = i
    }
    last = i
  }
  if (from != null) {
    out.push([from, last])
  }
  return out.filter(([a, b]) => b - a > least)
}

/** The same "random" numbers each time. */
export function dice(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647
}

/** A clock the engine reads instead of the real one: set clock.t, and call back() when done. */
export function pretendClock() {
  const real = Date.now
  const clock = {
    t: T0,
    real,
    back() {
      Date.now = real
    },
  }
  Date.now = () => clock.t
  return clock
}

const dirs = []
export function tempFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'real-'))
  dirs.push(dir)
  return path.join(dir, 'state.json')
}
process.on('exit', () => dirs.forEach(d => fs.rmSync(d, { recursive: true, force: true })))

export function engine(file = tempFile(), warn = () => {}) {
  return new Engine({
    file,
    log: {
      info() {},
      debug() {},
      warn,
      error: m => warn(`ERROR ${m}`),
    },
  })
}

export function median(a) {
  return a.length
    ? [...a].sort((x, y) => x - y)[a.length >> 1]
    : null
}
