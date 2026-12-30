/* eslint-disable no-console */
// Teaches each real washing machine, dishwasher and dryer by one whole cycle, with a fridge running beside it, then counts how many
// of its later runs are recognised from the whole-house meter: node test/real/cycles.js [--code <another copy of the plugin>]
import { appliances, DAY, dice, engine, load, pretendClock, recordings, runsOf } from './shared.js'

const list = recordings()
const fridge = list.filter(r => r.kind === 'Refrigerator' && r.dev === 'Refrigerator').map(r => load(r.file))
const rnd = dice(5)
const clock = pretendClock()
const all = { hit: 0, runs: 0, extra: 0 }
for (const a of appliances(list.filter(r => ['Dishwasher', 'Washingmachine', 'LaundryDryer'].includes(r.kind)))) {
  if (a.days.length < 3) {
    continue
  }
  const e = engine()
  const finished = []
  const runs = []
  let taught = null
  let why = 'no whole cycle to teach'
  e.on('finished', s => finished.push(s.lastSeen))
  for (const [n, d] of a.days.entries()) {
    const w = load(d.file)
    const f = fridge[n % fridge.length]
    const day = clock.t
    const today = runsOf(w, 900)
    if (taught) {
      runs.push(...today.map(r => r.map(s => day + s * 1000)))
    }
    const lesson = !taught && today.find(([from, to]) => to - from < 3 * 3600 && from > 200 && to < DAY - 400)
    for (let i = 0; i < DAY; i++, clock.t += 1000) {
      e.processSample(clock.t, 180 + w[i] + f[i] + (rnd() - 0.5) * 4)
      if (lesson && i === lesson[0] - 60) {
        e.teachStart({ name: 'It', mode: 'cycle' }, clock.t)
      }
      if (lesson && i === lesson[1] + 120) {
        try {
          taught = e.teachFinish(clock.t).id
        } catch (x) {
          why = x.message
          e.teachCancel()
        }
      }
    }
  }
  const inRun = (t, [from, to]) => t > from && t < to + 600e3
  const hit = runs.filter(r => finished.some(t => inRun(t, r))).length
  const extra = finished.length - hit
  all.hit += hit
  all.runs += runs.length
  all.extra += extra
  console.log(a.key.padEnd(30), taught
    ? `recognised ${hit} of ${runs.length}, ${extra} extra`
    : `not taught: ${why}`)
}
clock.back()
console.log(`ALL: recognised ${all.hit} of ${all.runs}, ${all.extra} extra`)
