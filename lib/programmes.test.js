// Runs of appliances with their own plug: long pauses, when a run began and is over, the time left, and what it's doing.

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { it, vi } from 'vitest'

import { Engine } from './engine.js'
import { kindOf, noProgrammes, runningWord, tileFor, wholeHousePhase } from './phases.js'

const MIN = 60e3
const STEP = 5e3
const quiet = {
  info() {},
  warn() {},
  error() {},
  debug() {},
}

let seed = 5
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const jit = (v, f) => v * (1 + (rnd() * 2 - 1) * f)

// an appliance on its own plug; each day() is one run of [minutes, W] (or [minutes, W, seconds on, seconds off]) and a long rest
function appliance(name) {
  const e = new Engine({
    file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'he-pr-')), 'state.json'),
    log: quiet,
  })
  const s = e.newSig(name)
  s.metered = true
  let t = Date.parse('2026-03-02T08:00:00Z')
  let said = []
  e.on('finished', () => said.push(t))
  const feed = (w) => {
    e.meterReading(s, w, true, t)
    t += STEP
  }
  // at: { minute: (engine, appliance, now) => … }, run part-way through
  function day(P, { rest = 150, at = {} } = {}) {
    const t0 = t
    said = []
    for (const [m, w, on, off] of P) {
      const from = t
      const n = Math.round(jit(m, 0.05) * 12)
      for (let i = 0; i < n; i++) {
        at[(t - t0) / MIN]?.(e, s, t)
        feed(!on || ((t - from) / 1000) % (on + off) < on
          ? jit(w, 0.05)
          : 2)
      }
    }
    const end = t
    for (let i = 0; i < rest * 12; i++) feed(1.2)
    return {
      late: said.map(x => Math.round((x - end) / MIN)),
      start: t0,
      end,
    }
  }
  return { e, s, day }
}

const PAUSED = [
  [4, 60],
  [15, 2000],
  [14, 2],
  [40, 90],
  [10, 2000],
  [5, 40],
]
const QUICK = [
  [3, 60],
  [6, 2000],
  [30, 150],
  [6, 500],
]
const ECO = [
  [3, 60],
  [25, 2000],
  [110, 90],
  [20, 700],
]
const SOAK = [
  [4, 60],
  [15, 2000],
  [40, 90],
  [25, 2],
  [16, 600],
]
const NEW = [
  [12, 150, 30, 30],
  [30, 900],
  [50, 200],
  [8, 500],
]

it('a dishwasher with a 14-minute pause: each run is one run, and once known it finishes soon after its end', () => {
  const { s, day } = appliance('Dishwasher')
  const late = [1, 2, 3, 4].map(() => day(PAUSED).late)
  assert.ok(late.every(x => x.length === 1), `finished said once a run: ${JSON.stringify(late)}`)
  assert.equal(s.runs, 4)
  assert.equal(s.progs.length, 1)
  assert.ok(late[0][0] <= 31 && late[2][0] <= 4 && late[3][0] <= 4, JSON.stringify(late))
})

it('a long soak in one cycle only: its two parts are learned as one run, and the other cycle still finishes soon', () => {
  const { e, s, day } = appliance('Washing machine')
  const learned = []
  e.on('learned', (_, m) => learned.push(m))
  day(QUICK)
  day(QUICK)
  assert.equal(day(SOAK).late.length, 2, 'not known yet: split')
  day(SOAK)
  day(SOAK)
  assert.ok(learned.some(m => /are one run/.test(m)), learned.join())
  assert.equal(s.runs, 5, 'the split runs are counted once each')
  assert.equal(s.cycles.length, 5)
  assert.equal(s.progs.length, 2)
  const off = e.events.filter(x => x.sig === s.id && x.dir === 'off')[0]
  assert.ok(off.dur > 95 * 60, 'the last one is shown as one run')
  assert.ok(day(SOAK).late.every((x, i) => i === 0 && x <= 4))
  assert.ok(day(QUICK).late[0] <= 4, 'no long wait for a cycle without the soak')
  assert.equal(s.runs, 7)
})

it('two loads one after the other are two runs, however often', () => {
  const { s, day } = appliance('Washing machine')
  day(QUICK)
  day(QUICK)
  for (const gap of [14, 31, 22, 38, 18]) {
    day(QUICK, { rest: gap })
    day(PAUSED.filter(([, w]) => w > 2))
  }
  assert.equal(s.runs, 12)
  day(QUICK, { rest: 15 })
  day(QUICK, { rest: 15 })
  day(QUICK, { rest: 15 })
  day(QUICK, { rest: 15 })
  day(QUICK)
  assert.equal(s.runs, 17, 'the same cycle again and again')
})

it('a fridge resting 20 minutes between its runs isn\'t running all day', () => {
  const { s, day } = appliance('Fridge')
  for (let i = 0; i < 40; i++) {
    day([
      [
        jit(15, 0.2),
        90,
      ],
    ], { rest: 20 })
  }
  assert.equal(s.runs, 40)
})

it('a run counts from when the draw first rose: a drum turning 15 seconds in every minute', () => {
  const { e, s, day } = appliance('Washing machine')
  const { start, end } = day([
    [30, 180, 15, 45],
    [6, 500],
  ])
  const off = e.events.find(x => x.sig === s.id && x.dir === 'off')
  assert.ok(Math.abs(e.events.find(x => x.sig === s.id && x.dir === 'on').t - start) <= STEP)
  assert.ok(Math.abs(off.dur - (end - start) / 1000) <= 60)
  // a door lock some minutes before isn't the start
  const b = day([
    [0.4, 30],
    [4, 1],
    [10, 500],
  ])
  assert.ok(e.events.find(x => x.sig === s.id && x.dir === 'on').t - b.start > 4 * MIN)
})

it('time left: only for a cycle that has run twice and that this run follows', () => {
  const { s, day } = appliance('Dishwasher')
  const says = {}
  const ask = (...mins) => ({
    at: Object.fromEntries(mins.map(m => [
      m,
      (e, sig, t) => {
        says[m] = e.remainingSec(sig.id, t)
      },
    ])),
  })
  day(QUICK)
  day(ECO, ask(5, 15, 40))
  assert.deepEqual(says, { 5: null, 15: null, 40: null }, 'one Quick seen: nothing to go by')
  for (let i = 0; i < 3; i++) {
    day(QUICK)
    day(ECO)
  }
  day(ECO, ask(15, 40))
  assert.ok(Math.abs(says[15] / 60 - 143) < 8 && Math.abs(says[40] / 60 - 118) < 8, JSON.stringify(says))
  day(NEW, {
    at: Object.fromEntries([15, 40, 80].map(m => [
      m,
      (eng, sig, t) => {
        assert.equal(eng.remainingSec(sig.id, t), null, `a cycle never seen, ${m} min in`)
        assert.equal(eng.cycleNow(sig, t), null)
      },
    ])),
  })
  assert.equal(s.progs.length, 3)
})

it('running too long is still noticed for a run that follows no cycle it knows', () => {
  const { day } = appliance('Heater')
  for (let i = 0; i < 3; i++) {
    day([
      [20, 1000],
    ])
  }
  let long
  day([
    [120, 1000],
  ], {
    at: {
      30: (e, s, t) => assert.equal(e.longNow(s, t), null),
      110: (e, s, t) => {
        long = e.longNow(s, t)
      },
    },
  })
  assert.ok(long?.usual > 1000 && long.usual < 1400, JSON.stringify(long))
})

it('what it\'s doing now: found from its watts, without flickering', () => {
  const a = appliance('Washing machine')
  const WASH = [
    [4, 60],
    [18, 2000],
    [40, 100, 15, 15],
    [6, 2],
    [8, 450],
    [5, 100, 15, 15],
  ]
  assert.deepEqual(saying(a, [
    [WASH, 150],
  ]), [
    'Washing',
    'Heating',
    'Washing',
    'Pausing',
    'Washing',
  ], 'spinning isn\'t known from one run in progress')
  assert.equal(a.e.phaseNow(a.s), null, 'nothing once it has finished')
  assert.deepEqual(saying(a, [
    [WASH, 150],
  ]), [
    'Washing',
    'Heating',
    'Washing',
    'Pausing',
    'Spinning',
    'Washing',
  ])
  // a heater clicking on and off is heating all along
  assert.deepEqual(saying(appliance('Dishwasher'), [
    [
      [
        [3, 60],
        [20, 2000, 60, 40],
        [20, 80],
      ],
      150,
    ],
  ]), ['Washing', 'Heating', 'Washing'])
})

it('a fridge\'s or heater\'s cycles and time left aren\'t shown; an appliance it can\'t place keeps them', () => {
  const shown = (name) => {
    const { e, day } = appliance(name)
    for (let i = 0; i < 3; i++) {
      day([
        [20, 1000],
      ])
    }
    let v
    day([
      [20, 1000],
    ], {
      at: {
        10: (eng, s, t) => {
          vi.useFakeTimers({
            now: t,
            toFake: ['Date'],
          })
          v = e.view().sigs[0]
          vi.useRealTimers()
        },
      },
    })
    return v
  }
  for (const name of ['Fridge', 'Garage heater', 'Heat pump']) {
    const v = shown(name)
    assert.deepEqual([
      v.running,
      v.cycle,
      v.remaining,
      v.noCycles,
    ], [true, null, null, true], name)
  }
  const v = shown('Rice cooker')
  assert.ok(v.cycle && v.remaining > 0 && !v.noCycles && v.kind === null)
  assert.equal(noProgrammes({ name: 'Heat pump dryer' }), false)
  assert.equal(noProgrammes({ name: 'Bosch', icon: 'kitchen' }), true)
})

// everything an appliance said it was doing, in order, over the days it's given (the clock follows its readings)
function saying(a, days) {
  const seen = []
  const n = days.reduce((x, [P]) => x + P.reduce((y, [m]) => y + m, 0) + 60, 0)
  const watch = {
    at: Object.fromEntries(Array.from({ length: n * 12 }, (_, i) => [
      i / 12,
      (e, s, t) => {
        vi.setSystemTime(t)
        const p = e.phaseNow(s)
        if (p !== seen.at(-1)) {
          seen.push(p)
        }
      },
    ])),
  }
  vi.useFakeTimers({
    toFake: ['Date'],
  })
  try {
    for (const [P, rest] of days) a.day(P, { rest, ...watch })
  } finally {
    vi.useRealTimers()
  }
  return seen.filter(Boolean)
}

it('a fridge: cooling, defrosting and resting, and its motor\'s start is no defrosting', () => {
  const a = appliance('Fridge')
  for (let i = 0; i < 4; i++) {
    a.day([
      [18, 90],
    ], { rest: 25 })
  }
  const seen = saying(a, [
    [
      [
        [0.2, 700],
        [18, 90],
        [25, 1.2],
        [20, 210],
        [8, 1.2],
        [18, 90],
      ],
      20,
    ],
  ])
  assert.deepEqual(seen, [
    'Resting',
    'Cooling',
    'Resting',
    'Defrosting',
    'Resting',
    'Cooling',
  ])
})

it('a robot vacuum\'s dock: a short strong draw empties the bin, a long one heats water', () => {
  const a = appliance('Robot vacuum')
  a.day([
    [60, 30],
  ], { rest: 60 })
  const seen = saying(a, [
    [
      [
        [1, 2],
        [0.4, 900],
        [50, 30],
        [4, 900],
        [90, 60],
        [5, 2],
      ],
      20,
    ],
  ])
  assert.deepEqual(seen, [
    'Docked',
    'Emptying the bin',
    'Charging or drying',
    'Emptying the bin',
    'Heating water',
    'Charging or drying',
    'Docked',
  ])
})

it('a spa heats, filters and rests; a TV is on, on standby or off', () => {
  const spa = appliance('Spa pool')
  assert.deepEqual(saying(spa, [
    [
      [
        [2, 1],
        [40, 3000],
        [30, 250],
        [3, 1],
      ],
      20,
    ],
  ]), [
    'Resting',
    'Heating',
    'Filtering',
    'Resting',
  ])
  const tv = appliance('TV')
  assert.deepEqual(saying(tv, [
    [
      [
        [5, 0],
        [60, 110],
        [30, 2],
      ],
      1,
    ],
  ]), ['Off', 'On', 'Standby'])
})

it('an EV charger charges, then tops up as it slows down', () => {
  assert.deepEqual(saying(appliance('EV charger'), [
    [
      [
        [90, 7200],
        [8, 4200],
        [8, 2400],
        [8, 1500],
      ],
      20,
    ],
  ]), ['Charging', 'Topping up'])
  assert.deepEqual(saying(appliance('EV charger'), [
    [
      [
        [3, 7200],
        [4, 3000],
        [60, 7200],
      ],
      20,
    ],
  ]), ['Charging'], 'slower for a moment at the start')
})

it('a hot water cylinder is up to temperature once it stops by itself, not when it is switched off or for ever', () => {
  const a = appliance('Hot water cylinder')
  assert.deepEqual(saying(a, [
    [
      [
        [10, 0],
      ],
      5,
    ],
  ]), [], 'not seen heating yet: nothing is known')
  assert.deepEqual(saying(a, [
    [
      [
        [60, 3000],
        [90, 0],
      ],
      10,
    ],
  ]), ['Heating', 'Up to temperature'])
  const { e, s } = a
  vi.useFakeTimers({
    toFake: ['Date'],
  })
  try {
    let t = e.meter[s.id].t
    const feed = (w, on, mins) => {
      for (let i = 0; i < mins * 12; i++) {
        e.meterReading(s, w, on, t += STEP)
      }
      vi.setSystemTime(t)
      return e.phaseNow(s)
    }
    assert.equal(feed(0, true, 25 * 60), null, 'a day without heating: held off, most likely')
    assert.equal(feed(3000, true, 10), 'Heating')
    assert.equal(feed(0, false, 5), 'Switched off')
    assert.equal(feed(0, true, 5), null, 'switched on again, and not heating: not known to be hot')
  } finally {
    vi.useRealTimers()
  }
})

it('a heat pump works hard or ticks over, once its runs show what hard is', () => {
  const a = appliance('Heat pump')
  const RUN = [
    [25, 1600],
    [60, 700],
    [90, 350],
  ]
  assert.deepEqual(saying(a, [
    [RUN, 60],
  ]), ['Running'])
  for (let i = 0; i < 3; i++) a.day(RUN)
  assert.deepEqual(saying(a, [
    [RUN, 60],
  ]), ['Working hard', 'Running', 'Ticking over'])
})

it('a 3D printer warms up, then prints, its bed coming on now and then', () => {
  assert.deepEqual(saying(appliance('3D printer'), [
    [
      [
        [6, 320],
        [20, 95],
        [2, 320],
        [60, 90],
      ],
      30,
    ],
  ]), ['Warming up', 'Printing'])
})

it('a bread maker kneads, rises, bakes and keeps warm, all in one run', () => {
  const a = appliance('Bread maker')
  const LOAF = [
    [20, 70, 20, 10],
    [25, 0],
    [10, 80, 20, 10],
    [25, 450, 5, 115],
    [55, 520, 40, 20],
    [15, 40],
  ]
  const seen = saying(a, [
    [LOAF, 60],
  ])
  assert.deepEqual(seen, [
    'Kneading',
    'Rising',
    'Kneading',
    'Rising',
    'Baking',
    'Keeping warm',
  ])
  assert.equal(a.s.runs, 1)
})

it('an oven preheats, then holds its temperature', () => {
  assert.deepEqual(saying(appliance('Wall oven'), [
    [
      [
        [12, 2400],
        [40, 2400, 60, 150],
        [3, 60],
      ],
      30,
    ],
  ]), ['Preheating', 'At temperature'])
})

it('a cooktop cooks or simmers, its element clicking on and off', () => {
  assert.deepEqual(saying(appliance('Cooktop'), [
    [
      [
        [10, 1800],
        [25, 1800, 10, 50],
      ],
      30,
    ],
  ]), ['Cooking', 'Simmering'])
})

it('a microwave is cooking at once, long before a minute counts it as a run, and on low its bursts are one', () => {
  const a = appliance('Microwave')
  assert.deepEqual(saying(a, [
    [
      [
        [1, 2],
        [0.8, 1250],
        [3, 2],
      ],
      10,
    ],
  ]), ['Cooking'])
  assert.equal(a.e.phaseNow(a.s), null)
  assert.deepEqual(saying(a, [
    [
      [
        [1, 2],
        [6, 1250, 10, 20],
        [3, 2],
      ],
      10,
    ],
  ]), ['Cooking', 'Cooking on low'])
})

it('recognised from the whole house, an appliance says only what its steps can tell', () => {
  const said = (name, o) => wholeHousePhase({ name }, { running: true, offFor: 0, ...o })
  assert.equal(said('Washing machine', { watts: 2000 }), 'Heating')
  assert.equal(said('Washing machine', { watts: 150 }), 'Washing')
  assert.equal(said('Spa', { watts: 260 }), 'Filtering')
  assert.equal(said('Wall oven', { watts: 2400 }), 'Heating')
  assert.equal(said('Cooktop', { watts: 1800 }), 'Cooking')
  assert.equal(said('Heat pump', { watts: 900 }), 'Running')
  assert.equal(said('Hot water cylinder', { watts: 3000 }), 'Heating')
  assert.equal(said('Hot water cylinder', { running: false, offFor: 60 * MIN }), 'Up to temperature')
  assert.equal(said('Hot water cylinder', { running: false, offFor: 30 * 60 * MIN }), null)
  assert.equal(said('Kettle', { running: false }), null)
  // made for 120 V, its heater is smaller
  assert.equal(said('Dishwasher', { watts: 600 }), 'Washing')
  assert.equal(said('Dishwasher', { watts: 600, low: true }), 'Heating')
  assert.equal(said('Dishwasher', { watts: 200, low: true }), 'Washing')
})

it('any other appliance says one plain word while it\'s on, and nothing once it\'s off', () => {
  const word = name => runningWord({ name })
  assert.deepEqual(
    [
      'Garage heater',
      'EV charger',
      'TV',
      'Pool pump',
      'Air conditioner',
      'Microwave',
      'Drill press',
      'Freezer',
    ].map(word),
    [
      'Heating',
      'Charging',
      'On',
      'Pumping',
      'Running',
      'Cooking',
      'Running',
      'Cooling',
    ],
  )
  const { e } = appliance('Drill press')
  const s = e.newSig('Kettle') // recognised from the whole house: no plug
  assert.equal(e.phaseNow(s), null)
  e.running[s.id] = Date.now()
  assert.equal(e.phaseNow(s), 'Heating')
})

it('phases are only shown for appliances whose name or icon says what they are', () => {
  const kind = (name, icon) => kindOf({ name, icon })
  assert.equal(kind('Dishwasher'), 'dishwasher')
  assert.equal(kind('Washing machine'), 'washer')
  assert.equal(kind('Bosch', 'local_laundry_service'), 'washer')
  assert.equal(kind('Washer dryer'), 'washer')
  assert.equal(kind('Tumble dryer'), 'dryer')
  assert.equal(kind('Oven', 'oven_gen'), 'oven')
  assert.equal(kind('Coffee machine'), 'coffee')
  assert.equal(kind('Chest freezer'), 'fridge')
  assert.equal(kind('Robot vacuum'), 'robot')
  assert.equal(kind('Hot tub'), 'spa')
  assert.equal(kind('Microwave oven'), 'microwave')
  assert.equal(kind('Induction cook top'), 'cooktop')
  assert.equal(kind('Wall oven'), 'oven')
  assert.equal(kind('Hot water'), 'cylinder')
  assert.equal(kind('Heat pump dryer'), 'dryer')
  assert.equal(kind('Lounge', 'heat_pump'), 'heatpump')
  assert.equal(kind('Garage', 'ev_station'), 'ev')
  assert.equal(kind('3D printer', 'print'), 'printer')
  assert.equal(kind('Living room TV'), 'screen')
  for (const name of [
    'Hair dryer',
    'Robot mower',
    'Vacuum cleaner',
    'Phone charger',
    'Heater',
    'Printer',
    '',
  ]) assert.equal(kind(name), null, name)
})

// found by playing real recordings of household appliances (the tracebase data set) through the engine for 13 weeks

it('a fridge with short rests: the wait before "finished" doesn\'t grow until it never finishes', () => {
  const { e, s, day } = appliance('Fridge')
  for (let i = 0; i < 30; i++) {
    day([
      [12, 75],
    ], {
      rest: i % 5 === 0
        ? 8
        : 25,
    })
  }
  assert.equal(e.finishSecs(s), 300)
  assert.ok(s.runs >= 29, `${s.runs} runs`)
  s.learn.finishSec = 3600 // grown by an earlier version
  assert.equal(e.finishSecs(s), 300)
  // an appliance it can't place still learns its pauses, up to a quarter of an hour
  assert.equal(e.finishSecs({ ...s, name: 'Bosch' }), 900)
})

it('a fridge idling at 15 to 17 W, not steadily, is found to be resting', () => {
  const { e, s, day } = appliance('Fridge')
  for (let i = 0; i < 4; i++) {
    day([
      [10, 115],
      ...Array.from({ length: 10 }, (_, k) => [2, 15 + (k % 2) * 2]),
    ], { rest: 0 })
  }
  assert.ok(e.runLevel(s) > 25, `running above ${e.runLevel(s)} W`)
  assert.ok(s.runs >= 2)
})

it('a TV waking for a moment on standby isn\'t on; a small cooktop fully on isn\'t simmering; a hotplate clicking keeps warm', () => {
  const tv = appliance('TV')
  for (let i = 0; i < 2; i++) {
    tv.day([
      [90, 135],
    ])
  }
  assert.deepEqual(saying(tv, [
    [
      [
        [10, 3],
        [3, 9],
        [10, 3],
        [60, 135],
        [5, 3],
      ],
      5,
    ],
  ]), ['Standby', 'On', 'Standby'])
  assert.deepEqual(saying(appliance('Cooktop'), [
    [
      [
        [15, 900],
        [4, 0],
      ],
      20,
    ],
  ]), ['Cooking', 'Off'])
  assert.deepEqual(saying(appliance('Coffee maker'), [
    [
      [
        [8, 1100],
        [40, 600, 5, 40],
      ],
      20,
    ],
  ]), ['Heating', 'Keeping warm'])
})

// a dishwasher that dries without drawing anything and then pumps out for less than a minute
const DRIES = [
  [4, 60],
  [15, 2000],
  [40, 90],
  [12, 2000],
  [28, 1.2],
  [0.8, 180],
]

it('a dishwasher that dries silently and then pumps out: the time left and Finished go by its real end, and it says Drying', () => {
  const { e, s, day } = appliance('Dishwasher')
  day(QUICK)
  day(QUICK)
  for (let i = 0; i < 4; i++) day(DRIES)
  let left
  let doing
  const r = day(DRIES, {
    at: {
      30(x, a, t) {
        left = x.remainingSec(a.id, t) / 60
      },
      85(x, a, t) {
        vi.setSystemTime(t)
        doing = x.phaseNow(a)
        vi.useRealTimers()
      },
    },
  })
  assert.ok(Math.abs(left - 70) < 8, `at 30 of about 100 minutes it says ${left}`)
  assert.equal(doing, 'Drying')
  assert.equal(r.late.length, 1, 'finished once')
  assert.ok(r.late[0] >= 0 && r.late[0] <= 5, `finished ${r.late[0]} min after the pump-out`)
  const q = day(QUICK)
  assert.equal(q.late.length, 1)
  assert.ok(q.late[0] <= 10, 'its short programme still finishes promptly')
  const opened = day(DRIES.slice(0, 4))
  assert.equal(opened.late.length, 1)
  assert.ok(opened.late[0] <= 38, `no pump-out: said ${opened.late[0]} min after it went quiet, soon after it was due`)
  const ons = e.events.filter(x => x.sig === s.id && x.dir === 'on').length
  assert.equal(e.events.filter(x => x.sig === s.id && x.dir === 'off').length, ons, 'one switch-off for each start')
})

it('no time left for what runs no programmes, or when its runs are nothing alike', () => {
  const { e } = appliance('Kettle')
  const now = Date.now()
  const timed = (name, runs) => {
    const s = e.newSig(name, { recentRuns: runs })
    e.running[s.id] = now - 60e3
    return e.remainingSec(s.id, now)
  }
  assert.equal(timed('Panel heater', [3600, 3600, 3600]), null)
  assert.equal(timed('Washing machine', [3600, 3700, 3500]), 3540)
  assert.equal(timed('Washer dryer', [1800, 3600, 9000]), null, 'a quick wash one day, a long one the next')
})

it('a washing machine or dishwasher gets a tap by itself, once, and never over a choice of yours', () => {
  const { e } = appliance('Kettle')
  assert.deepEqual([
    'Washing machine',
    'Dishwasher',
    'Dryer',
    'Bread maker',
    'Panel heater',
    'Heat pump',
    'Air conditioner',
    'Dehumidifier',
    'Desk fan',
  ].map(name => tileFor({ name })), [
    { type: 'faucet', auto: true },
    { type: 'faucet', auto: true },
    { type: 'faucet', auto: false },
    { type: 'faucet', auto: false },
    { type: 'heater', auto: false },
    { type: 'heater', auto: false },
    { type: 'cooler', auto: false },
    { type: 'dehumidifier', auto: false },
    { type: 'fan', auto: false },
  ])
  assert.deepEqual([
    'Fridge',
    'Kettle',
    'TV',
    'Water heater',
    'Hair dryer',
    'Oven',
    'Fan oven',
  ].map(name => tileFor({ name })), Array.from({ length: 7 }).fill(null))
  const made = () => e.newSig('Shelly Plug')
  const a = made()
  e.editSig(a.id, { name: 'Dishwasher', statusType: 'none' })
  assert.equal(a.statusType, 'faucet', 'when it is given its name')
  e.editSig(a.id, { statusType: 'none' })
  e.editSig(a.id, { name: 'Dishwasher 2' })
  assert.equal(a.statusType, 'none', 'taken off: it stays off')
  const b = made()
  e.editSig(b.id, { name: 'Washing machine', statusType: 'none', tap: false })
  assert.equal(b.statusType, 'none', 'None chosen before saving')
  assert.equal(e.view().sigs.find(x => x.id === b.id).tileHint, null, 'and not suggested again')
  const c = made()
  e.editSig(c.id, { name: 'Dryer' })
  assert.equal(c.statusType, 'none', 'a dryer is only suggested one')
  assert.equal(e.view().sigs.find(x => x.id === c.id).tileHint.type, 'faucet')
  e.editSig(c.id, { tap: true })
  assert.equal(c.statusType, 'faucet')
  const old = made()
  delete old.tileAuto // set up before this version
  e.editSig(old.id, { name: 'Old washer' })
  assert.equal(old.statusType, 'none')
  assert.equal(e.view().sigs.find(x => x.id === old.id).tileHint.auto, true, 'one set up before is offered it')
  e.hapOn = false
  const d = made()
  e.editSig(d.id, { name: 'Laundry washer' })
  assert.equal(d.statusType, 'none', 'not while HomeKit is off for the bridge')
})

it('a thing named after an appliance, or the room it is in, is not that appliance', () => {
  for (const name of [
    'Laundry light',
    'Laundry heater',
    'Laundry fan',
    'Dishwasher light',
    'Fridge lamp',
    'Oven light',
    'Pressure washer',
    'Satellite dish',
    'Washing line',
  ]) {
    assert.equal(kindOf({ name }), null, name)
    assert.notEqual(tileFor({ name })?.type, 'faucet', name)
  }
  assert.equal(kindOf({ name: 'Laundry light', icon: 'local_laundry_service' }), null, 'its name says more than its icon')
  const kinds = {
    'Laundry': 'washer',
    'Garage washing machine': 'washer',
    'Washer 2': 'washer',
    'Dish washer': 'dishwasher',
    'Dishwasher under sink': 'dishwasher',
    'Dish drawer': 'dishwasher',
    'Laundry dryer': 'dryer',
    'LED TV': 'screen',
    'Fan oven': 'oven',
    'Water heater': 'cylinder',
    'Spa heater': 'spa',
  }
  for (const [name, kind] of Object.entries(kinds)) assert.equal(kindOf({ name }), kind, name)
  assert.equal(kindOf({ name: 'Waschmaschine', icon: 'local_laundry_service' }), 'washer', 'by its icon in any language')
})
