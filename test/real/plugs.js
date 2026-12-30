/* eslint-disable no-console */
// Each real appliance on its own plug: whether each run is counted once, how late it's called finished, and how far out the time left
// is: node test/real/plugs.js [--kind Dishwasher] [--code <another copy of the plugin>]
import { appliances, DAY, engine, load, median, option, pretendClock, recordings } from './shared.js'

const NAMES = {
  'Dishwasher': 'Dishwasher',
  'Washingmachine': 'Washing machine',
  'LaundryDryer': 'Tumble dryer',
  'Refrigerator': 'Fridge',
  'Freezer': 'Freezer',
  'MicrowaveOven': 'Microwave',
  'Cookingstove': 'Cooktop',
  'Coffeemaker': 'Coffee maker',
  'BeanToCupCoffeemaker': 'Coffee machine',
  'TV-LCD': 'TV',
  'TV-CRT': 'TV',
  'PC-Desktop': 'Computer',
}
const PROGRAMMES = ['Dishwasher', 'Washingmachine', 'LaundryDryer']
const MIN = 60e3
const kind = option('kind')
const clock = pretendClock()
for (const a of appliances(recordings())) {
  if (!NAMES[a.kind] || a.days.length < 3 || (kind && a.kind !== kind)) {
    continue
  }
  const e = engine()
  const s = e.newSig(NAMES[a.kind])
  s.metered = true
  const finished = []
  const said = [] // [when, the time left shown, s]
  const runs = []
  const doing = {}
  let from = null
  let last = null
  e.on('finished', () => finished.push(clock.t))
  for (const d of a.days) {
    const w = load(d.file)
    for (let i = 0; i < DAY; i += 3, clock.t += 3000) {
      const t = clock.t
      e.meterReading(s, w[i], true, t)
      if (w[i] >= 10) {
        if (from != null && t - last > 45 * MIN) {
          runs.push([from, last])
          from = t
        }
        from ??= t
        last = t
      }
      if (i % 60 === 0) {
        const p = e.phaseNow?.(s)
        if (p) {
          doing[p] = (doing[p] || 0) + 1
        }
      }
      if (i % 300 === 0 && e.running[s.id]) {
        said.push([
          t,
          e.remainingSec(s.id, t),
        ])
      }
    }
  }
  if (from != null) {
    runs.push([from, last])
  }
  const words = Object.entries(doing).sort((x, y) => y[1] - x[1]).slice(0, 5).map(([k, n]) => `${k} ${n} min`).join(', ')
  if (!PROGRAMMES.includes(a.kind)) {
    console.log(`${a.key.padEnd(30)} ${s.runs || 0} runs in ${a.days.length} days | ${words}`)
    continue
  }
  const real = runs.filter(([x, y]) => y - x > 5 * MIN)
  const once = real.filter(([x, y]) => finished.filter(t => t > x && t < y + 60 * MIN).length === 1).length
  const late = real.map(([, y]) => finished.find(t => t >= y - MIN && t < y + 60 * MIN) - y).filter(x => x > -Infinity).map(x => x / MIN)
  const off = said.flatMap(([t, left]) => {
    const run = left != null && real.find(([x, y]) => t >= x && t <= y)
    return run
      ? [Math.abs(left * 1000 - (run[1] - t)) / MIN]
      : []
  })
  console.log(`${a.key.padEnd(30)} ${once} of ${real.length} runs counted once, finished ${median(late)?.toFixed(0) ?? '-'} min after, time left ${median(off)?.toFixed(0) ?? '-'} min out (over 20 min: ${Math.round((100 * off.filter(x => x > 20).length) / (off.length || 1))}%) | ${words}`)
}
clock.back()
