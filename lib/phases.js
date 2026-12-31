// What an appliance is doing right now. One of a kind that shows it in its watts, on its own plug, says so as it goes: a washing
// machine, dishwasher, dryer, coffee machine or oven ("Heating", "Spinning"), a fridge ("Cooling", "Defrosting", "Resting") and a
// robot vacuum's dock ("Emptying the bin"), a spa ("Heating", "Filtering") and a TV or computer ("On",
// "Standby"). Nothing to set up: a strong draw is a heater, and the draws a washing machine spins at
// and a fridge cools at are found in the runs it has learned (the minute-by-minute patterns of lib/cycles.js). Any other
// appliance gets one plain word while it's on (runningWord). The idea of phases is from homebridge-appliance-monitor by Oliver
// Rummeyer (MIT).
import { median } from './engine-util.js'

const HEAT = 800 // W: above this, one of these appliances is heating
const HEAT_LOW = 450 // W: a dishwasher or coffee machine made for 100-127 V mains, whose heater is smaller
const HOLD = 45e3 // ms a new phase has to last before it's shown, so a thermostat clicking doesn't flicker
const HEAT_HOLD = 120e3 // and before heating counts as over: a heater goes on and off all through it
const RUNS = 10 // newest runs looked at
const EMPTYING = 500 // W: a robot vacuum's dock sucking its bin empty, or, for longer than EMPTY_MOST, heating water
const EMPTY_MOST = 60e3
const EMPTY_HOLD = 3e3 // it only takes some seconds
const DEFROST_LEAST = 120 // W: a defrost heater, and at least twice what the fridge cools at
const STAGED = [
  'ev',
  'printer',
  'bread',
  'cylinder',
  'oven',
  'microwave',
  'cooktop',
]
const SLOW = ['bread', 'cooktop'] // averaged over two minutes: their elements click on and off
const DROP = 0.7 // below this share of the most it has drawn in a run, a car is topping up and a 3D printer is hot
const EARLY = 10 * 60e3 // a car charges for at least this long first
const WARM_MOST = 20 * 60e3 // a 3D printer is hot by then
const BAKING = 180 // W: a bread maker's oven, averaged as it clicks on and off; its motor and the warmth it rises in average less
const ELEMENT = 250 // W: a bread maker's heating element, on for a moment to keep rising dough warm; its motor draws less
const COOKING = 1000 // W, averaged, or most of what its element draws: a cooktop turned down averages less
const OUT = 75e3 // ms without its element: a cooktop is off
const MICROWAVE = 500 // W: a microwave's oven, not its light and fan
const BURSTS = 90e3 // ms in which a microwave on low power comes on again
const PREHEAT_MOST = 30 * 60e3
const HOT_FOR = 24 * 3600e3
const END = 0.3 // the last share of a run, where the long spin is

// something else named after an appliance or the room it's in: a laundry light, a fridge lamp, a heater in the laundry, a pressure washer
const LIGHT = /\b(?:down|spot|strip|night)?lights?\b|\blighting\b|\blamps?\b|\bled strip\b/
const IN_ROOM = /\b(?:fan|heater|radiator|iron|speaker|camera|blinds?)\b/
const NOT_WASHER = /\b(?:pressure|power|window|car|parts|jet)[ -]?wash(?:er|ing)\b|\bwashing line\b/

/** The kind of appliance, from its name, else its icon (null: not one with phases). The name says more: "Laundry light" is a light. */
export function kindOf(s) {
  const name = String(s.name || '').toLowerCase()
  if (LIGHT.test(name) || NOT_WASHER.test(name)) {
    return null
  }
  const kind = kindIn(name)
  if ([
    'washer',
    'dishwasher',
    'dryer',
    'fridge',
    'oven',
    'cooktop',
    'microwave',
    'coffee',
    'bread',
  ].includes(kind)
  && IN_ROOM.test(name) && !/\bfan (?:forced )?oven\b/.test(name)) {
    return null
  }
  return kind ?? (IN_ROOM.test(name) || !s.icon
    ? null
    : kindIn(String(s.icon).toLowerCase()))
}
function kindIn(n) {
  if (/dish(?:es|_)?[ -]?(?:wash|drawer)|^dish(?:es)?$/.test(n)) {
    return 'dishwasher'
  }
  if (/fridge|freezer|refrigerat/.test(n) || n === 'kitchen') {
    return 'fridge'
  }
  if (/\bspa\b|hot ?tub|hot_tub|jacuzzi/.test(n)) {
    return 'spa'
  }
  if (/\btv\b|television|computer|\bpc\b|console|videogame|playstation|xbox/.test(n)) {
    return 'screen'
  }
  if (/robot|robo ?vac|roomba|roborock|deebot/.test(n) && !/mower|lawn/.test(n)) {
    return 'robot'
  }
  if (/dry(?:er|ing|_clean)|tumble/.test(n) && !/hair|wash(?:er|ing)/.test(n)) {
    return 'dryer'
  }
  if (/wash(?:er|ing)|^laundry(?: machine)?(?: \d+)?$|local_laundry/.test(n)) {
    return 'washer'
  }
  if (/cylinder|hot ?water|water heater|geyser|immersion/.test(n)) {
    return 'cylinder'
  }
  if (/heat ?pump|heat_pump|air ?con|ac_unit/.test(n)) {
    return 'heatpump'
  }
  if (/\bev\b|ev_station|electric_car|car charg|wall ?box/.test(n)) {
    return 'ev'
  }
  if (/3d ?print/.test(n)) {
    return 'printer'
  }
  if (/bread/.test(n)) {
    return 'bread'
  }
  if (/coffee|espresso/.test(n)) {
    return 'coffee'
  }
  if (/microwave/.test(n)) {
    return 'microwave'
  }
  if (/cook ?top|\bhob\b|\bstove|induction/.test(n)) {
    return 'cooktop'
  }
  return /oven/.test(n)
    ? 'oven'
    : null
}

/** Does it run programmes from start to end, with pauses in them? A fridge or a heater rests between its runs instead. */
export function hasProgrammes(s) {
  return [
    'washer',
    'dishwasher',
    'dryer',
    'bread',
  ].includes(kindOf(s))
}

// appliances that switch themselves on and off, or are simply on until switched off
const NO_RUNS = /heater|heating|heat ?pump|heat_pump|radiator|air ?con|ac_unit|dehumidif|\bpump\b|water_pump|cylinder|hot water|\bpool\b|\bfan\b|mode_fan|router|modem|speaker|\blamps?\b|\blights?\b|lightbulb/
// kinds that go from one state to another all day: they're followed between their runs too
export const ALL_DAY = [
  'fridge',
  'robot',
  'spa',
  'screen',
  'cylinder',
  'microwave',
]
const NO_CYCLES = [
  ...ALL_DAY,
  'heatpump',
  'ev',
  'printer',
  'oven',
  'cooktop',
] // no two runs need be alike

/** Would learned cycles and a time left mean nothing for it? (A fridge's "Cycle 1, 7 min left".) They're still learned, as its name may change. */
export function noProgrammes(s) {
  const kind = kindOf(s)
  return kind
    ? NO_CYCLES.includes(kind)
    : s.icon === 'heat' || NO_RUNS.test(`${s.name || ''} ${s.icon || ''}`.toLowerCase())
}

/**
 * What an appliance recognised from the whole house is doing. Only its own steps are known, not its draw from second to second, so
 * it's less: whether its heater is on (a washing machine, a spa…), and that a cylinder stopped a while ago. Otherwise one word.
 */
export function wholeHousePhase(s, { running, watts, offFor, low = false }) {
  const kind = kindOf(s)
  if (!running) {
    return kind === 'cylinder' && offFor < HOT_FOR
      ? 'Up to temperature'
      : null
  }
  return ([
    'washer',
    'dishwasher',
    'spa',
    'coffee',
  ].includes(kind) && !s.variable && phaseAt(kind, watts, 1, null, low)) || runningWord(s)
}

/**
 * The HomeKit tile that goes with an appliance, from its icon or name: { type, auto }, or null. auto: a tap that counts down the time
 * left, added by itself. Any other is only suggested.
 */
export function tileFor(s) {
  const kind = kindOf(s)
  if ([
    'washer',
    'dishwasher',
    'dryer',
    'bread',
  ].includes(kind)) {
    return {
      type: 'faucet',
      auto: ['washer', 'dishwasher'].includes(kind),
    }
  }
  const n = `${s.name || ''} ${s.icon || ''}`.toLowerCase()
  const type = /dehumidif/.test(n)
    ? 'dehumidifier'
    : /humidif/.test(n)
      ? 'humidifier'
      : /purifier/.test(n)
        ? 'purifier'
        : /air ?con|ac_unit/.test(n)
          ? 'cooler'
          : kind === 'heatpump' || (!kind && (s.icon === 'heat' || /\bheater\b|radiator/.test(n)))
            ? 'heater'
            : !kind && /\bfan\b|mode_fan/.test(n)
                ? 'fan'
                : null
  return type && { type, auto: false }
}

/** One plain word for an appliance that's on, when its watts say no more than that. */
export function runningWord(s) {
  const word = {
    washer: 'Washing',
    dishwasher: 'Washing',
    dryer: 'Drying',
    fridge: 'Cooling',
    oven: 'Heating',
    screen: 'On',
    cylinder: 'Heating',
    heatpump: 'Running',
    ev: 'Charging',
    printer: 'Printing',
    microwave: 'Cooking',
    cooktop: 'Cooking',
  }[kindOf(s)]
  if (word) {
    return word
  }
  const n = `${s.name || ''} ${s.icon || ''}`.toLowerCase()
  if (/\bev\b|ev_station|electric_car|charger/.test(n)) {
    return 'Charging'
  }
  if (/heat ?pump|heat_pump|air ?con|ac_unit/.test(n)) {
    return 'Running'
  }
  if (/heat|radiator|kettle|cylinder|hot water|towel/.test(n)) {
    return 'Heating'
  }
  if (/toaster|cooker|air ?fryer/.test(n)) {
    return 'Cooking'
  }
  if (/dehumidif/.test(n)) {
    return 'Drying the air'
  }
  if (/\bpump\b|water_pump/.test(n)) {
    return 'Pumping'
  }
  return /router|modem|speaker|\blamps?\b|\blights?\b|lightbulb/.test(n)
    ? 'On'
    : 'Running'
}

/** The watts above which a washing machine is spinning, from the ends of its learned runs; null until they show it. */
export function spinLevel(s, runW) {
  const found = []
  for (const { prof } of (s.cycles || []).slice(-RUNS)) {
    const from = Math.floor(prof.length * (1 - END))
    const wash = median(prof.slice(0, from).filter(w => w != null && w >= runW && w < HEAT))
    const spin = Math.max(0, ...prof.slice(from).filter(w => w != null && w < HEAT))
    if (wash > 0 && spin >= 150 && spin >= 2 * wash) {
      found.push(Math.sqrt(wash * spin)) // between the two
    }
  }
  return found.length
    ? median(found)
    : null
}

/** The watts above which a fridge is defrosting: well over what it cools at in its learned runs; null until they show that. */
export function defrostLevel(s, runW) {
  const runs = (s.cycles || []).slice(-RUNS)
  const cool = median(runs.flatMap(c => c.prof).filter(w => w != null && w >= runW))
  return runs.length >= 3 && cool > 0
    ? Math.max(DEFROST_LEAST, 2 * cool)
    : null
}

/** What a heat pump draws working hard, from its learned runs (nine tenths of their minutes are below it); null until known. */
export function hardLevel(s, runW) {
  const runs = (s.cycles || []).slice(-RUNS)
  const w = runs.flatMap(c => c.prof).filter(x => x != null && x >= runW).sort((a, b) => a - b)
  return runs.length >= 3 && w.length
    ? w[Math.floor(w.length * 0.9)]
    : null
}

/** The watts above which a TV or computer is really on, not waking for a moment on standby; null until its runs show them. */
export function onLevel(s, runW) {
  const w = (s.cycles || []).slice(-RUNS).flatMap(c => c.prof).filter(x => x != null && x >= runW)
  return w.length
    ? Math.max(runW, median(w) / 4)
    : null
}

/** What it's doing at this many watts. level: the watts its kind tells two states apart at (spinLevel, defrostLevel, hardLevel, onLevel), if known. */
export function phaseAt(kind, w, runW, level, low = false) {
  const heat = low && ['dishwasher', 'coffee'].includes(kind)
    ? HEAT_LOW
    : HEAT
  if (kind === 'heatpump') {
    return w < runW
      ? 'Pausing'
      : level && w >= level * 0.6
        ? 'Working hard'
        : level && w <= level * 0.35
          ? 'Ticking over'
          : 'Running'
  }
  if (kind === 'fridge') {
    return w < runW
      ? 'Resting'
      : level && w >= level
        ? 'Defrosting'
        : 'Cooling'
  }
  if (kind === 'spa') {
    return w < runW
      ? 'Resting'
      : w >= HEAT
        ? 'Heating'
        : 'Filtering'
  }
  if (kind === 'screen') {
    return w >= (level ?? runW)
      ? 'On'
      : w >= 0.5
        ? 'Standby'
        : 'Off'
  }
  if (kind === 'robot') {
    return w >= EMPTYING
      ? 'Emptying the bin'
      : w >= runW
        ? 'Charging or drying'
        : 'Docked'
  }
  if (kind === 'coffee') {
    return w >= heat
      ? 'Heating'
      : 'Keeping warm'
  } // its hotplate clicks on and off
  if (w < runW) {
    return 'Pausing'
  }
  if (kind === 'dryer') {
    return 'Drying'
  }
  if (w >= heat) {
    return 'Heating'
  }
  if (kind === 'washer') {
    return level && w >= level
      ? 'Spinning'
      : 'Washing'
  }
  return kind === 'dishwasher'
    ? 'Washing'
    : null
}

/** Follows one run, or an ALL_DAY kind for good (start null). now: what it is doing ({ name, since }) or null. */
export class PhaseTracker {
  constructor(start) {
    this.start = start
    this.now = null
    this.next = null
    this.recent = [] // [t, w] of the last half minute (two for the SLOW kinds): a drum turns in bursts
  }

  // the kinds whose watts mean one thing early in a run and another later
  staged(kind, t, w, runW, on) {
    this.from ??= t
    this.high = Math.max(this.high ?? 0, w) // the most it has drawn in this run
    const dropped = w < this.high * DROP
    if (kind === 'ev') {
      return w < runW
        ? 'Pausing'
        : dropped && t - this.from > EARLY
          ? 'Topping up'
          : 'Charging'
    }
    if (kind === 'printer') {
      // hot once its draw first falls back and stays there; its bed coming on again later is still printing
      this.cooler = dropped
        ? this.cooler ?? t
        : null
      this.warm ||= (this.cooler && t - this.cooler >= HOLD) || t - this.from > WARM_MOST
      return this.warm
        ? 'Printing'
        : 'Warming up'
    }
    if (kind === 'bread') {
      this.baked ||= this.now?.name === 'Baking'
      return w >= BAKING
        ? 'Baking'
        : this.baked
          ? 'Keeping warm'
          : w >= runW && !this.recent.some(([, x]) => x >= ELEMENT)
            ? 'Kneading'
            : 'Rising'
    }
    if (kind === 'oven') {
      // hot once its element first goes off for a while; from then on it only tops up the heat
      this.cooler = w < this.high / 2
        ? this.cooler ?? t
        : null
      this.warm ||= (this.cooler && t - this.cooler >= HOLD) || t - this.from > PREHEAT_MOST
      return this.warm
        ? 'At temperature'
        : 'Preheating'
    }
    if (kind === 'cooktop') {
      this.top = Math.max(this.top ?? 0, this.recent.at(-1)[1]) // its element, fully on
      if (this.recent.at(-1)[1] >= runW) {
        this.litAt = t
      } else if (t - (this.litAt ?? t) > OUT) {
        return 'Off'
      } // the average is still falling: that's no simmering
      return w >= Math.min(COOKING, this.top * 0.6)
        ? 'Cooking'
        : w >= runW
          ? 'Simmering'
          : 'Off'
    }
    if (kind === 'microwave') {
      const now = this.recent.at(-1)[1]
      if (now >= MICROWAVE) {
        if (!this.hot) {
          this.again = t - (this.hotAt ?? 0) < BURSTS // off for a moment, and on again
        }
        this.hotAt = t
      }
      this.hot = now >= MICROWAVE
      return this.hotAt && t - this.hotAt < (this.again
        ? BURSTS / 2
        : 5e3)
        ? this.again
          ? 'Cooking on low'
          : 'Cooking'
        : null
    }
    // a cylinder: hot once it has stopped by itself. Not when its relay is off, nor a day after it last heated (a timer, or the
    // power company, may be holding it off)
    if (on === false) {
      this.heated = null
      return 'Switched off'
    }
    if (w >= runW) {
      this.heated = t
      return 'Heating'
    }
    return this.heated && t - this.heated < HOT_FOR
      ? 'Up to temperature'
      : null
  }

  reading(t, w, kind, runW, level, on, low = false) {
    this.recent.push([t, w])
    while (this.recent[0][0] < t - (SLOW.includes(kind)
      ? 120e3
      : 30e3)) {
      this.recent.shift()
    }
    const mean = this.recent.reduce((a, [, x]) => a + x, 0) / this.recent.length
    let name = STAGED.includes(kind)
      ? this.staged(kind, t, mean, runW, on)
      : phaseAt(kind, kind === 'robot'
          ? w
          : mean, runW, level, low) // a dock's emptying is over before an average shows it
    if (name === 'Emptying the bin') {
      this.strong ??= t
      if (t - this.strong > EMPTY_MOST) {
        name = 'Heating water'
      }
    } else if (this.next?.name !== name) {
      this.strong = null
    }
    if (name === (this.now?.name ?? null)) {
      this.next = null
      return
    }
    if (this.next?.name !== name) {
      this.next = { name, since: t }
    }
    // a heater, or a charger, goes on and off all through its stage
    const hold = kind !== 'cylinder' && ['Heating', 'Baking', 'Charging'].includes(this.now?.name)
      ? HEAT_HOLD
      : !this.now || name === 'Heating water' || kind === 'microwave'
          ? 0
          : name === 'Emptying the bin'
            ? EMPTY_HOLD
            : HOLD
    if (t - this.next.since >= hold) {
      this.now = name
        ? this.next
        : null
      this.next = null
    }
  }
}
