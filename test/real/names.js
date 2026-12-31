/* eslint-disable no-console */
// What the plugin would guess each real appliance is, from the steps the whole-house meter sees in its first week:
// node test/real/names.js [--half 0|1]. Change the rules in lib/patterns.js looking at half 0 only, then check them on half 1.
import { appliances, DAY, engine, load, option, pretendClock, recordings } from './shared.js'

const RIGHT = {
  'Refrigerator': /Fridge/,
  'Freezer': /Fridge/,
  'Dishwasher': /Dishwasher/,
  'Washingmachine': /Washing/,
  'LaundryDryer': /dryer/,
  'Cookingstove': /Oven|heater/,
  'MicrowaveOven': /Microwave/,
  'Coffeemaker': /Coffee/,
  'BeanToCupCoffeemaker': /Coffee/,
  'WaterKettle': /Kettle/,
  'Toaster': /Toaster/,
  'Iron': /Iron/,
  'TV-LCD': /TV/,
  'TV-CRT': /TV/,
  'PC-Desktop': /Computer/,
  'Lamp': /Lamp/,
}
const MOTORS = [
  'Refrigerator',
  'Freezer',
  'MicrowaveOven',
  'TV-LCD',
  'TV-CRT',
  'PC-Desktop',
]
const half = key => [...key].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % 2
const only = option('half')
const all = appliances(recordings(0.01)).filter(a => RIGHT[a.kind] && a.days.length >= 2 && (only == null || half(a.key) === +only))

const clock = pretendClock()
for (const pf of [false, true]) {
  console.log(pf
    ? '\nWith reactive power, as a Shelly EM gives (made up: the recordings have none)'
    : 'Watts only')
  const score = {}
  for (const a of all) {
    const e = engine()
    for (const d of a.days.slice(0, 7)) {
      const w = load(d.file)
      for (let i = 0; i < DAY; i++, clock.t += 1000) {
        e.processSample(clock.t, 150 + w[i], pf
          ? Math.round(30 + w[i] * (MOTORS.includes(a.kind)
              ? 0.55
              : 0.05))
          : null)
      }
    }
    // the pattern that stands out most
    const top = e.patterns().filter(x => x.mean >= 40).sort((x, y) => y.n * y.mean - x.n * x.mean)[0]
    const name = top?.suggestion?.name
    const s = (score[a.kind] ??= {
      right: 0,
      wrong: 0,
      none: 0,
      said: [],
    })
    if (!name) {
      s.none++
    } else if (RIGHT[a.kind].test(name)) {
      s.right++
    } else {
      s.wrong++
      s.said.push(`${name} (${top.mean} W)`)
    }
  }
  const sum = k => Object.values(score).reduce((n, s) => n + s[k], 0)
  score.ALL = {
    right: sum('right'),
    wrong: sum('wrong'),
    none: sum('none'),
    said: [],
  }
  for (const [kind, s] of Object.entries(score)) {
    console.log(`${kind.padEnd(22)} right ${String(s.right).padStart(2)}  wrong ${String(s.wrong).padStart(2)}  no guess ${String(s.none).padStart(2)}  ${s.said.join(', ')}`)
  }
}
clock.back()
