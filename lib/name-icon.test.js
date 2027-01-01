import { expect, it } from 'vitest'

import { ICON_PATHS, UI_ICONS } from './icons.js'
import { iconForName } from './name-icon.js'

it('the icon that goes with a name, in any case or language', () => {
  for (const [name, icon] of [
    ['kettle', 'kettle'],
    ['Kettle 2', 'kettle'],
    ['Dishwasher', 'dishwasher_gen'],
    ['Washing machine', 'local_laundry_service'],
    ['Tumble dryer', 'dry_cleaning'],
    ['Garage freezer', 'kitchen'],
    ['Heat pump', 'heat_pump'],
    ['Pool pump', 'water_pump'],
    ['Pool', 'pool'],
    ['Hot water', 'shower'],
    ['Bathroom heater', 'heat'],
    ['Kitchen lights', 'light'],
    ['EV charger', 'ev_station'],
    ['Car', 'electric_car'],
    ['TV', 'tv'],
    ['PS5', 'videogame_asset'],
    ['Spa', 'hot_tub'],
    ['Slow cooker', 'cooking'],
    ['Geschirrspüler', 'dishwasher_gen'],
    ['Lavadora', 'local_laundry_service'],
    ['Kühlschrank', 'kitchen'],
    ['Bouilloire', 'kettle'],
  ]) {
    expect([
      name,
      iconForName(name),
    ]).toEqual([name, icon])
  }
})

it('no icon when the name says nothing, or only sounds like one', () => {
  for (const name of [
    '',
    null,
    'Bosch',
    'Hair dryer',
    'Ironing board',
    'Carpet',
    'Space',
    'Fantasy',
  ]) {
    expect([
      name,
      iconForName(name),
    ]).toEqual([name, null])
  }
})

it('while typing: from the first 3 letters of a word, and never from fewer', () => {
  expect(iconForName('ke', true)).toBe(null)
  expect(iconForName('ket', true)).toBe('kettle')
  expect(iconForName('Upstairs dishw', true)).toBe('dishwasher_gen')
  expect(iconForName('ket')).toBe(null)
  expect(iconForName('Bosch', true)).toBe(null)
})

it('every icon it can choose is one the page has and offers', () => {
  for (const n of [
    'dishwasher',
    'dryer',
    'washer',
    'fridge',
    'light',
    'bulb',
    'kettle',
    'coffee',
    'microwave',
    'toaster',
    'hob',
    'oven',
    'spa',
    'pool pump',
    'pool',
    'bed',
    'shower',
    'heat pump',
    'aircon',
    'heater',
    'fan',
    'iron',
    'vacuum',
    'ev charger',
    'car',
    'tv',
    'xbox',
    'laptop',
    'router',
    'speaker',
    'printer',
    'gym',
    'garage',
    'garden',
    'phone charger',
    'plug',
  ]) {
    const k = iconForName(n)
    expect([n, !!ICON_PATHS[k] && !UI_ICONS.includes(k)]).toEqual([n, true])
  }
})
