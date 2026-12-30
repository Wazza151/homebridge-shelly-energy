/* eslint-disable no-console */
// Downloads the recordings and turns them into days of one reading a second: node test/real/prepare.js
// [--from <folder>]: a copy of the data set already on this computer.
// The recordings are the tracebase data set (Open Database License): see test/README.md before sharing anything made from them.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { DATA, DAY, option } from './shared.js'

const KINDS = [
  'Refrigerator',
  'Freezer',
  'Dishwasher',
  'Washingmachine',
  'LaundryDryer',
  'Cookingstove',
  'MicrowaveOven',
  'Coffeemaker',
  'BeanToCupCoffeemaker',
  'WaterKettle',
  'Toaster',
  'TV-LCD',
  'TV-CRT',
  'PC-Desktop',
  'Router',
  'Lamp',
  'Iron',
  'VacuumCleaner',
]

fs.mkdirSync(DATA, { recursive: true })
const from = path.resolve(option('from', path.join(DATA, 'tracebase')))
if (!fs.existsSync(path.join(from, 'complete'))) {
  console.log('Downloading the tracebase data set (about 300 MB, 3 GB unpacked)…')
  execFileSync('git', [
    'clone',
    '--depth',
    '1',
    'https://github.com/areinhardt/tracebase.git',
    from,
  ], { stdio: 'inherit' })
}

// a line: "30/10/2011 13:18:59;84;83": the time, then watts averaged over 1 and 8 seconds
function readDay(file) {
  const w = new Int16Array(DAY).fill(-1)
  let n = 0
  for (const line of fs.readFileSync(file, 'latin1').split('\n')) {
    const m = /^\S+ (\d\d):(\d\d):(\d\d);(\d+)/.exec(line)
    if (m) {
      w[+m[1] * 3600 + +m[2] * 60 + +m[3]] = Math.min(+m[4], 20000)
      n++
    }
  }
  if (n < 1000) {
    return null
  }
  let last = w.find(x => x >= 0)
  let quiet = 0
  let gap = 0 // the longest hole, s
  let sum = 0
  for (let i = 0; i < DAY; i++) {
    if (w[i] < 0) {
      w[i] = last
      gap = Math.max(gap, ++quiet)
    } else {
      last = w[i]
      quiet = 0
    }
    sum += w[i]
  }
  return { w, gap, kwh: Math.round(sum / 3600) / 1000 }
}

const index = []
for (const kind of KINDS) {
  const dir = path.join(from, 'complete', kind)
  for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.csv')).sort()) {
    const d = readDay(path.join(dir, f))
    const name = f.slice(0, -4)
    const m = /^(?:dev_)?(.+)_(\d{4}\.\d\d\.\d\d)/.exec(name)
    if (d && m) {
      const file = `${kind}__${name}.i16`
      fs.writeFileSync(path.join(DATA, file), new Uint8Array(d.w.buffer))
      index.push({
        kind,
        dev: m[1],
        day: m[2],
        file,
        gap: d.gap,
        kwh: d.kwh,
      })
    }
  }
  console.log(`${kind}: ${index.filter(r => r.kind === kind).length} days`)
}
fs.writeFileSync(path.join(DATA, 'index.json'), JSON.stringify(index))
