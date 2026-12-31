// Appliance names in other languages: the same stages, time left and tile as in English.
import assert from 'node:assert/strict'

import { it } from 'vitest'

import { longestRun } from './engine-util.js'
import { kindOf, runningWord, tileFor } from './phases.js'
import { english } from './words.js'

const NAMES = {
  washer: [
    'Waschmaschine',
    'WASCHMASCHINE Keller',
    'Waschtrockner',
    'Lave-linge',
    'Lave linge',
    'Machine à laver',
    'Lavadora',
    'Lavatrice',
    'Wasmachine',
    'Máquina de lavar roupa',
    'Máquina de lavar',
    'Tvättmaskin',
    'Tvättmaskinen',
    'Vaskemaskin',
    'Vaskemaskine',
  ],
  dishwasher: [
    'Geschirrspüler',
    'Geschirrspueler',
    'Spülmaschine',
    'Lave-vaisselle',
    'Lavavajillas',
    'Lavastoviglie',
    'Vaatwasser',
    'Vaatwasmachine',
    'Afwasmachine',
    'Máquina de lavar louça',
    'Máquina de lavar loiça',
    'Diskmaskin',
    'Oppvaskmaskin',
    'Opvaskemaskine',
  ],
  dryer: [
    'Trockner',
    'Wäschetrockner',
    'Waeschetrockner',
    'Wärmepumpentrockner',
    'Sèche-linge',
    'Secadora',
    'Asciugatrice',
    'Wasdroger',
    'Droger',
    'Máquina de secar',
    'Torktumlare',
    'Tørketrommel',
    'Tørretumbler',
  ],
  fridge: [
    'Kühlschrank',
    'Kuehlschrank',
    'Gefriertruhe',
    'Réfrigérateur',
    'Frigo',
    'Congélateur',
    'Frigorífico',
    'Nevera',
    'Frigorifero',
    'Koelkast',
    'Vriezer',
    'Geladeira',
    'Kylskåp',
    'Frys',
    'Kjøleskap',
    'Køleskab',
    'Fryser',
  ],
  microwave: [
    'Mikrowelle',
    'Micro-ondes',
    'Microondas',
    'Horno microondas',
    'Forno a microonde',
    'Magnetron',
    'Mikrovågsugn',
    'Mikrobølgeovn',
  ],
  oven: [
    'Backofen',
    'Four',
    'Horno',
    'Forno',
    'Ugn',
    'Stekeovn',
  ],
  cooktop: [
    'Kochfeld',
    'Herd',
    'Plaque à induction',
    'Placa de inducción',
    'Piano cottura',
    'Kookplaat',
    'Placa de indução',
    'Spishäll',
    'Platetopp',
    'Kogeplade',
  ],
  coffee: [
    'Kaffeemaschine',
    'Cafetière',
    'Machine à café',
    'Cafetera',
    'Macchina del caffè',
    'Koffiezetapparaat',
    'Kaffebryggare',
    'Kaffetrakter',
    'Kaffemaskine',
  ],
  bread: [
    'Brotbackautomat',
    'Machine à pain',
    'Panificadora',
    'Broodbakmachine',
    'Bakmaskin',
  ],
  heatpump: [
    'Wärmepumpe',
    'Pompe à chaleur',
    'Bomba de calor',
    'Pompa di calore',
    'Warmtepomp',
    'Värmepump',
    'Varmepumpe',
    'Klimaanlage',
    'Climatiseur',
    'Aire acondicionado',
    'Airco',
  ],
  cylinder: [
    'Warmwasserspeicher',
    'Chauffe-eau',
    'Calentador de agua',
    'Scaldabagno',
    'Varmvattenberedare',
    'Varmtvannsbereder',
    'Vandvarmer',
  ],
  ev: [
    'Ladestation',
    'Borne de recharge',
    'Cargador de coche',
    'Laadpaal',
    'Elbilladdare',
    'Elbillader',
  ],
  screen: [
    'Fernseher',
    'Télévision',
    'Televisor',
    'Televisore',
    'Televisie',
    'Ordinateur',
    'Ordenador',
  ],
}

it('an appliance named in another language is known for what it is', () => {
  for (const [kind, names] of Object.entries(NAMES)) {
    for (const name of names) assert.equal(kindOf({ name }), kind, `${name} (${english(name)})`)
  }
})

it('its light, or something that only sounds like it, is not', () => {
  for (const name of [
    'Kühlschranklicht',
    'Gefrierschranklampe',
    'Lampe lave-linge',
    'Luz de la lavadora',
    'Luce forno',
    'Kylskåpslampa',
    'Haartrockner',
    'Sèche-cheveux',
    'Secador de pelo',
    'Asciugacapelli',
    'Robot de cocina',
    'Robot da cucina',
    'Heizung',
    'Ventilator',
    'Lampe',
    'Radiateur',
  ]) {
    assert.equal(kindOf({ name }), null, `${name} (${english(name)})`)
  }
})

it('the tile, the word and the longest run follow', () => {
  assert.deepEqual(tileFor({ name: 'Geschirrspüler' }), { type: 'faucet', auto: true })
  assert.deepEqual(tileFor({ name: 'Sèche-linge' }), { type: 'faucet', auto: false })
  const tiles = {
    Radiateur: 'heater',
    Ventilador: 'fan',
    Luftentfeuchter: 'dehumidifier',
    Déshumidificateur: 'dehumidifier',
    Luftbefeuchter: 'humidifier',
    Luftreiniger: 'purifier',
    Klimaanlage: 'cooler',
  }
  for (const [name, type] of Object.entries(tiles)) assert.equal(tileFor({ name })?.type, type, `${name} (${english(name)})`)
  assert.equal(runningWord({ name: 'Wasserkocher' }), 'Heating')
  assert.equal(runningWord({ name: 'Lampada salotto' }), 'On')
  assert.equal(longestRun({ name: 'Bouilloire' }), 20 * 60)
})

it('english names are left alone', () => {
  for (const name of [
    'Washing machine',
    'Dishwasher',
    'Dryer',
    'Fridge',
    'Freezer',
    'Oven',
    'Microwave',
    'Kettle',
    'Toaster',
    'Coffee machine',
    'Bread maker',
    'Cooktop',
    'Heat pump',
    'Hot water cylinder',
    'EV charger',
    'TV',
    'Computer',
    'Iron',
    'Panel heater',
    'Spa',
    'Pool pump',
    'Router',
    'Hair dryer',
    'Garage four lights',
    'Bedroom four',
    'Rice cooker',
    'Air fryer',
    'Slow cooker',
    'Dehumidifier',
    'Humidifier',
    'Air purifier',
    'Vacuum',
    'Robot vacuum',
    '3D printer',
    'Towel rail',
    'Desk fan',
    'Study lights',
    'Kitchen lamp',
    'Waste disposal',
    'Range hood',
    'Wine fridge',
    'Garage door',
    'Aquarium',
    'Projector',
    'Lucy\'s computer',
    'Heated blanket',
    'Electric blanket',
    'Water pump',
  ]) {
    assert.equal(english(name), name.toLowerCase())
  }
})
