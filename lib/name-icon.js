// The icon that goes with an appliance's name, in any language the plugin knows (lib/words.js), for one whose icon is Automatic. Only
// for the page: what an appliance is doing and its Apple Home tile go by the name and the icon somebody chose (lib/phases.js).
import { english } from './words.js'

// order matters: the more particular first ("dishwasher" before "washer", "heat pump" before "heater")
const ICONS = [
  ['dishwasher_gen', /\bdish ?washer/],
  ['dry_cleaning', /\b(?:tumble |clothes )?dryer\b(?<!hair ?dryer)|\bairing cupboard\b/],
  ['local_laundry_service', /\bwash(?:er|ing)\b|\blaundry\b/],
  ['kitchen', /\bfridge|\bfreezer|\brefrigerator|\b(?:wine|drinks?) (?:cooler|chiller)\b/],
  ['light', /\blights?\b|\blighting\b|\blamps?\b/],
  ['lightbulb', /\b(?:light)?bulbs?\b/],
  ['kettle', /\bkettle\b/],
  ['coffee_maker', /\bcoffee\b|\bespresso\b|\bnespresso\b/],
  ['microwave', /\bmicrowave\b/],
  ['countertops', /\btoaster\b|\btoastie\b|\bsandwich (?:press|maker)\b|\bbread ?maker\b/],
  ['cooking', /\bcook ?top\b|\bhob\b|\b(?:slow|rice|pressure) cooker\b|\bfrying pan\b|\bhot ?plate\b|\bcooking\b/],
  ['oven_gen', /\boven\b|\bcooker\b|\bstove\b|\bgrill\b|\bair ?fryer\b/],
  ['hot_tub', /\bspa\b|\bhot ?tub\b|\bjacuzzi\b|\bsauna\b/],
  ['water_pump', /\b(?:water|well|bore|sump|septic|pool) pump\b/],
  ['pool', /\bpool\b/],
  ['bed', /\bbed\b|\belectric blanket\b/],
  ['shower', /\bhot water\b|\bwater (?:heater|cylinder|tank)\b|\bcylinder\b|\bimmersion\b|\bshower\b|\bboiler\b/],
  ['heat_pump', /\bheat ?pump\b/],
  ['ac_unit', /\bair ?con|\bac\b|\bdehumidifier\b/],
  ['heat', /\bheater\b|\bheating\b|\bradiator\b|\bheated\b|\btowel rail\b|\bfireplace\b/],
  ['mode_fan', /\bfan\b|\bextractor\b|\bair purifier\b|\bventilation\b|\brange ?hood\b/],
  ['iron', /\biron\b/],
  ['vacuum', /\bvacuum|\bhoover\b|\brobot\b/],
  ['ev_station', /\bev ?charger\b|\bcar charger\b|\bwall ?box\b|\bcharge point\b/],
  ['electric_car', /\bev\b|\b(?:electric )?car\b/],
  ['tv', /\btv\b|\btelevision\b|\bprojector\b/],
  ['videogame_asset', /\bplay ?station\b|\bps[345]\b|\bxbox\b|\bnintendo\b|\bgames? console\b|\bconsole\b/],
  ['computer', /\bcomputer\b|\blaptop\b|\bpc\b|\bmonitor\b|\bdesktop\b|\bmac(?:book)?\b/],
  ['router', /\brouter\b|\bmodem\b|\bwi-?fi\b|\bbroadband\b|\bnas\b/],
  ['speaker', /\bspeakers?\b|\bsound ?bar\b|\bstereo\b|\bhi-?fi\b|\bamplifier\b/],
  ['print', /\bprinter\b/],
  ['fitness_center', /\btreadmill\b|\bgym\b|\bexercise bike\b/],
  ['garage', /\bgarage\b/],
  ['yard', /\bgarden\b|\bmower\b|\birrigation\b|\bgreenhouse\b/],
  ['devices', /\bdevices\b|\b(?:phone|tablet) charger\b/],
  ['power', /\bplug\b|\bsocket\b/],
]
// whole words to guess from while one is still being typed ("dishw")
const TYPING = [
  'dishwasher',
  'dryer',
  'washing',
  'fridge',
  'freezer',
  'light',
  'lamp',
  'kettle',
  'coffee',
  'microwave',
  'toaster',
  'cooktop',
  'oven',
  'shower',
  'heater',
  'vacuum',
  'television',
  'computer',
  'laptop',
  'router',
  'speaker',
  'printer',
  'treadmill',
  'garage',
  'garden',
  'dehumidifier',
]

/** The icon for a name, or null when none fits. typing: also from the first 3 letters of the last word. */
export function iconForName(name, typing = false) {
  const text = english(String(name || '').slice(0, 60))
  const hit = ICONS.find(([, re]) => re.test(text))
  if (hit || !typing) {
    return hit
      ? hit[0]
      : null
  }
  const last = text.match(/[a-z]{3,}$/)?.[0]
  const word = last && TYPING.find(w => w.startsWith(last))
  return word
    ? iconForName(word)
    : null
}
