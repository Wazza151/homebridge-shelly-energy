/* eslint-disable no-console */
// A home made of real recordings, one reading a second, for thirteen weeks: node test/real/home.js [--plugs] [--reactive] [--days 91]
// [--code <another copy of the plugin>]. The person sets it up in the first week, as in real life: switches the small things on and off
// to teach them, teaches the washing machine, dishwasher and dryer by one whole cycle, and names the fridge and freezer from their steps.
// With --plugs the four big ones are on plugs of their own instead. Readings stop for 10 minutes once a week, and it restarts once a week.
// The first week isn't counted. --reactive gives reactive power too, as a Shelly EM does, from made-up power factors (the recordings have none).
import process from 'node:process'

import { DAY, dice, engine, load, median, option, pretendClock, recordings, runsOf, T0, tempFile } from './shared.js'

const plugs = process.argv.includes('--plugs')
const DAYS = +option('days', 91)
const PF = {
  'Fridge': 0.85,
  'Freezer': 0.85,
  'Microwave': 0.9,
  'Vacuum cleaner': 0.9,
  'TV': 0.88,
  'Computer': 0.8,
  'Router': 0.6,
}
const MACHINES = ['Dishwasher', 'Washing machine', 'Tumble dryer'] // a motor, and a heater
function reactive(a) {
  if (MACHINES.includes(a.name)) {
    return a.w > 700
      ? 120
      : a.w
  }
  return a.w * Math.tan(Math.acos(PF[a.name] ?? 0.995))
}
const MIN = 60e3

// name, which recordings, on how many of the days, on above (W); how: 'switch', 'cycle' or 'steps' (how it's taught), or 'other' (never)
const list = recordings(0.01)
const home = [
  [
    'Fridge',
    'Refrigerator',
    '98C08A',
    1,
    60,
    'steps',
    true,
  ],
  [
    'Freezer',
    'Freezer',
    'D36601',
    1,
    60,
    'steps',
  ],
  [
    'Dishwasher',
    'Dishwasher',
    'B81D04',
    0.75,
    30,
    'cycle',
    true,
  ],
  [
    'Washing machine',
    'Washingmachine',
    'D338C9',
    0.45,
    30,
    'cycle',
    true,
  ],
  [
    'Tumble dryer',
    'LaundryDryer',
    'B7E43D',
    0.3,
    100,
    'cycle',
    true,
  ],
  [
    'Kettle',
    'WaterKettle',
    '599771',
    1,
    500,
    'switch',
  ],
  [
    'Microwave',
    'MicrowaveOven',
    'D32309',
    0.8,
    400,
    'switch',
  ],
  [
    'Toaster',
    'Toaster',
    '9966DE',
    0.6,
    300,
    'switch',
  ],
  [
    'Cooktop',
    'Cookingstove',
    'D33097',
    0.7,
    300,
    'switch',
  ],
  [
    'Coffee maker',
    'Coffeemaker',
    'D369E0',
    0.8,
    300,
    'switch',
  ],
  [
    'Iron',
    'Iron',
    'D337C2',
    0.15,
    300,
    'switch',
  ],
  [
    'Vacuum cleaner',
    'VacuumCleaner',
    'device_B7E2F8',
    0.15,
    300,
    'switch',
  ],
  [
    'TV',
    'TV-LCD',
    'D35F73',
    1,
    60,
    'switch',
  ],
  [
    'Computer',
    'PC-Desktop',
    'D337C9',
    0.9,
    50,
    'other',
  ],
  [
    'Router',
    'Router',
    'B7DF9D',
    1,
    5,
    'other',
  ],
].map(([name, kind, dev, use, on, how, big]) => ({
  name,
  use,
  on,
  how: big && plugs
    ? 'plug'
    : how,
  files: list.filter(r => r.kind === kind && r.dev === dev).map(r => r.file),
  id: null,
  w: 0,
  real: 0, // kWh
  said: 0,
  both: 0, // on, and said so; said only; on only
  only: 0,
  missed: 0,
  runs: 0,
  finished: 0,
  doing: {},
}))
const cache = new Map()
const day = f => cache.get(f) ?? cache.set(f, load(f)).get(f)
for (const a of home) {
  a.usual = median(a.files.flatMap(f => Array.from(day(f)).filter(w => w >= a.on))) // what it draws while on
  a.starts = median(a.files.flatMap(f => Array.from(day(f)).filter((_, i, all) => i > 9 && all[i - 8] >= a.on && all[i - 9] < a.on))) // and 8 s after it comes on
}

const clock = pretendClock()
const rnd = dice(20261230)
const file = tempFile()
const warnings = []
let e
function start() {
  e = engine(file, m => warnings.push(m))
  e.on('finished', (s) => {
    const a = home.find(x => x.id === s.id)
    if (a && clock.t > T0 + 7 * DAY * 1000) {
      a.finished++
    }
  })
}
// teach mode, from `from` to `to` (seconds of the day)
function lesson(a, mode, i, [from, to]) {
  if (i === from && !e.teach) {
    e.teachStart({ name: a.name, mode }, clock.t)
    a.taught = true
  } else if (i === to && a.taught) {
    a.taught = false
    try {
      a.id = e.teachFinish(clock.t).id
    } catch (x) {
      warnings.push(`${a.name}: ${x.message}`)
      e.teachCancel()
    }
  }
}
function devices() {
  return home.filter(a => a.how === 'plug').map((a, k) => ({
    id: `shrpc:p${k}:0`,
    name: a.name,
    type: 'Outlet',
    on: true,
    values: { Watts: a.w },
    protocol: 'shelly',
  }))
}

start()
const began = clock.real()
const switched = home.filter(a => a.how === 'switch')
let wh = 1e6
for (let d = 0; d < DAYS; d++) {
  const counted = d >= 7
  const today = home.map(a => a.use >= 1 || rnd() < a.use
    ? day(a.files[Math.floor(rnd() * a.files.length)])
    : null)
  const outage = d % 7 === 3
    ? 50000 + Math.floor(rnd() * 20000)
    : DAY
  const whole = home.map((a, k) => a.how === 'cycle' && !a.id && today[k]
    ? runsOf(today[k], 900).find(([x, y]) => y - x < 3 * 3600 && x > 60 && y < DAY - 200)
    : null)
  const known = home.map(a => !!a.id)
  for (let i = 0; i < DAY; i++, clock.t += 1000) {
    const t = clock.t
    let p = 3
    for (const [k, a] of home.entries()) {
      a.w = today[k]?.[i] ?? 0
      const x = i - 36000 - switched.indexOf(a) * 240 // day 1 from 10:00: on for 30 s and off for 30 s, three times each
      if (d === 0 && a.how === 'switch' && x >= 0 && x < 200) {
        a.w = x >= 20 && Math.floor((x - 20) / 30) % 2 === 0
          ? Math.round(a.usual * (1 + (rnd() - 0.5) * 0.02))
          : 0
      }
      p += a.w
    }
    wh += p / 3600
    if (i >= outage && i < outage + 600) {
      continue
    }
    if (d % 7 === 5 && i === 30000) {
      e.save()
      start()
    }
    if (plugs && i % 3 === 0) {
      e.setSource('shelly', devices(), t)
    }
    e.processSample(t, p + (rnd() - 0.5) * 4, process.argv.includes('--reactive')
      ? Math.round(20 + home.reduce((x, a) => x + reactive(a), 0))
      : null, Math.round(wh * 10) / 10)
    for (const [k, a] of home.entries()) {
      if (d === 0 && a.how === 'plug' && i === 100) {
        a.id = e.track(devices().find(x => x.name === a.name).id).id
      } else if (d === 0 && a.how === 'switch') {
        const at = 36000 + switched.indexOf(a) * 240
        lesson(a, 'switch', i, [at + 5, at + 225])
      } else if (whole[k]) {
        lesson(a, 'cycle', i, [whole[k][0] - 60, whole[k][1] + 120])
      } else if (a.how === 'steps' && !a.id && d < 6 && i === 80000) {
        const c = e.patterns().filter(x => x.on >= 4 && Math.abs(x.mean - a.starts) < a.starts * 0.2).sort((x, y) => y.n - x.n)[0]
        if (c) {
          e.nameCluster(c.key, a.name)
          a.id = e.sigs.find(x => x.name === a.name)?.id
        }
      }
      if (!counted || !a.id || i % 10) {
        continue
      }
      const says = !!e.running[a.id]
      if (a.w >= a.on) {
        a[says
          ? 'both'
          : 'missed']++
      } else if (says) {
        a.only++
      }
      const word = i % 60 === 0 && e.phaseNow?.(e.sigById(a.id))
      if (word) {
        a.doing[word] = (a.doing[word] || 0) + 1
      }
    }
  }
  if (counted) {
    const noon = new Date(clock.t - 12 * 60 * MIN)
    const key = `${noon.getFullYear()}-${String(noon.getMonth() + 1).padStart(2, '0')}-${String(noon.getDate()).padStart(2, '0')}`
    for (const [k, a] of home.entries()) {
      if (known[k]) {
        a.real += today[k]
          ? today[k].reduce((x, y) => x + y, 0) / 3.6e6
          : 0
        a.said += e.energy[key]?.apps?.[a.id] || 0
        a.runs += today[k]
          ? runsOf(today[k], 300).length
          : 0
      }
    }
  }
}
e.save()
const took = clock.real() - began
clock.back()

function pc(a, b) {
  return `${b
    ? Math.round((100 * a) / b)
    : 0}%`
}
console.log(`${DAYS} days in ${Math.round(took / 1000)} s (${((took * 1000) / (DAYS * DAY)).toFixed(1)} µs a reading), memory ${Math.round(process.memoryUsage().heapUsed / 1e6)} MB, ${warnings.length} warnings`)
for (const w of new Set(warnings)) {
  console.log(`  ${w}`)
}
for (const a of home) {
  if (!a.id) {
    console.log(`${a.name.padEnd(16)} ${a.how === 'other'
      ? '(left in Other)'
      : 'never learned'}`)
    continue
  }
  const words = Object.entries(a.doing).sort((x, y) => y[1] - x[1]).slice(0, 5).map(([k, n]) => `${k} ${n} min`).join(', ')
  console.log(`${a.name.padEnd(16)} ${a.how.padEnd(6)} ${a.said.toFixed(1)} kWh of ${a.real.toFixed(1)} (${pc(a.said, a.real)}) | on: caught ${pc(a.both, a.both + a.missed)} of the time, right ${pc(a.both, a.both + a.only)} |${['plug', 'cycle'].includes(a.how)
    ? ` ${a.runs} runs, ${a.finished} said to be finished |`
    : ''} ${words}`)
}
