// teach mode, the second look when a run ends, whole cycles and days of the week, on made-up readings

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { it } from 'vitest'

import { Engine } from './engine.js'
import { importBackup } from './import.js'

const quiet = {
  info() {},
  warn() {},
  error() {},
  debug() {},
}
let rnd = 11
const noise = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647 - 0.5) * 6

function home(hoursAgo = 30) {
  const e = new Engine({
    file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'he-')), 'state.json'),
    log: quiet,
  })
  let t = Date.now() - hoursAgo * 3600e3
  const done = []
  e.on('finished', s => done.push(s.name))
  const run = (secs, w = 0) => {
    for (let i = 0; i < secs; i++, t += 1000) e.processSample(t, 300 + w + noise())
  }
  run(30)
  return {
    e,
    run,
    done,
    now: () => t,
  }
}
// switch something on and off n times
function cycleIt(h, watts, secs, n = 3) {
  for (let i = 0; i < n; i++) {
    h.run(30)
    h.run(secs, watts)
  }
  h.run(30)
}
function teach(h, name, watts, secs, n = 3) {
  h.e.teachStart({ name }, h.now())
  cycleIt(h, watts, secs, n)
  return h.e.teachFinish(h.now())
}
// a wash: two short motor bursts, a long heat, two more motor bursts
function wash(h) {
  for (const [w, secs] of [
    [350, 90],
    [350, 90],
    [2000, 720],
    [350, 90],
    [350, 90],
  ]) {
    h.run(120)
    h.run(secs, w)
  }
}

it('teach mode learns an appliance, without counting the teaching as its usual runs or saying it finished', () => {
  const h = home()
  const r = teach(h, 'Heater', 1500, 20)
  const s = h.e.sigById(r.id)
  assert.ok(Math.abs(s.watts - 1500) < 15)
  assert.equal(s.runs, 0)
  assert.deepEqual(s.recentRuns, [])
  assert.equal(s.hours, undefined)
  assert.deepEqual(h.done, [])
  assert.equal(h.e.teach, null)
  h.run(600, 1500)
  h.run(60)
  assert.deepEqual(h.done, ['Heater'])
  assert.equal(s.runs, 1)
})

it('teach mode leaves out something else that switched once, and takes steps back from the appliance that had them', () => {
  const h = home()
  const kettle = h.e.sigById(teach(h, 'Kettle', 2000, 60).id)
  h.e.teachStart({ name: 'Iron' }, h.now())
  h.run(40, 120) // a fridge coming on once
  h.run(30)
  cycleIt(h, 2020, 30, 3) // close to the kettle's size, so the engine first takes it for the kettle
  const r = h.e.teachFinish(h.now())
  assert.match(r.warning, /Kettle/)
  assert.equal(kettle.runs, 0)
  assert.ok(Math.abs(h.e.sigById(r.id).watts - 2020) < 15)
  assert.equal(h.e.running[kettle.id], undefined)
})

it('teach mode says what is wrong, and can be cancelled or time out', () => {
  const h = home()
  assert.throws(() => h.e.teachStart({ name: '' }, h.now()), /name/)
  h.e.teachStart({ name: 'Fan' }, h.now())
  h.run(30, 200)
  assert.throws(() => h.e.teachFinish(h.now()), /at least twice/)
  assert.equal(h.e.teachStatus(h.now()).active, true)
  h.e.teachCancel()
  assert.equal(h.e.teachStatus(h.now()).active, false)
  h.e.teachStart({ name: 'Fan' }, h.now())
  assert.equal(h.e.teachStatus(h.now() + 16 * 60e3).active, false)
  assert.equal(h.e.sigs.length, 0)
})

it('a run that lasted far too long for the first choice moves to the appliance it fits', () => {
  const h = home()
  const kettle = h.e.sigById(teach(h, 'Kettle', 2000, 30).id)
  const oven = h.e.sigById(teach(h, 'Oven', 2060, 30).id)
  kettle.recentRuns = [180, 185, 175]
  oven.recentRuns = [900, 920, 880]
  h.done.length = 0
  h.run(900, 2005) // the size says kettle, the length says oven
  h.run(60)
  assert.deepEqual(h.done, ['Oven'])
  assert.equal(oven.runs, 1)
  assert.equal(kettle.runs, 0)
  const day = Object.values(h.e.energy).reduce((a, d) => a + (d.apps[oven.id] || 0), 0)
  assert.ok(day > 0.4)
})

it('an odd run stays put when nothing else fits it', () => {
  const h = home()
  const kettle = h.e.sigById(teach(h, 'Kettle', 2000, 30).id)
  kettle.recentRuns = [180, 185, 175]
  h.done.length = 0
  h.run(900, 2000)
  h.run(60)
  assert.deepEqual(h.done, ['Kettle'])
})

it('a whole cycle is taught once and recognised the next time, but a lone burst is not a cycle', () => {
  const h = home()
  h.e.teachStart({ name: 'Washing machine', mode: 'cycle' }, h.now())
  wash(h)
  h.run(60)
  const r = h.e.teachFinish(h.now())
  assert.equal(r.bursts, 5)
  const s = h.e.sigById(r.id)
  assert.equal(s.exposed, false)
  assert.equal(s.runs, 1)
  h.run(3600)
  h.done.length = 0
  h.run(720, 2000) // the heat alone, like a long boil
  h.run(3600)
  assert.deepEqual(h.done, [])
  wash(h)
  h.run(1500)
  assert.deepEqual(h.done, ['Washing machine'])
  assert.equal(s.runs, 2)
  h.run(3600)
  assert.equal(s.runs, 2)
  assert.throws(() => h.e.learn([h.e.events[0].id], 'Washing machine'), /whole cycle/)
  assert.ok(!h.e.recentSwitches(50).some(x => x.sig === s.id))
})

it('too few bursts are not accepted as a cycle', () => {
  const h = home()
  h.e.teachStart({ name: 'Dryer', mode: 'cycle' }, h.now())
  cycleIt(h, 2000, 300, 1)
  assert.throws(() => h.e.teachFinish(h.now()), /distinctive/)
})

it('days of the week only count once there is enough to go on', () => {
  const h = home()
  const sat = new Date(2026, 0, 3, 10).getTime()
  const s = {}
  h.e.noteStart(s, sat)
  assert.equal(h.e.dayFactor(s, sat), 1)
  for (let i = 0; i < 20; i++) h.e.noteStart(s, sat)
  assert.ok(Math.abs(h.e.dayFactor(s, sat) - 0.85) < 1e-9)
  assert.equal(h.e.dayFactor(s, sat + 86400e3), 1)
})

it('what was learned survives an import', () => {
  const h = home()
  h.e.teachStart({ name: 'Washing machine', mode: 'cycle' }, h.now())
  wash(h)
  h.run(60)
  h.e.teachFinish(h.now())
  h.e.save()
  const data = JSON.parse(fs.readFileSync(h.e.file, 'utf8'))
  const other = home()
  importBackup(other.e, data)
  const s = other.e.sigs.find(x => x.name === 'Washing machine')
  assert.equal(s.profile.parts.length, 2)
  assert.ok(s.taught)
  assert.ok(s.days)
})

it('a real washing machine never repeats its drum: taught once, its next washes are still recognised, a cooler one too', () => {
  const h = home()
  let seed = 3
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const drum = (n) => {
    for (let i = 0; i < n; i++) {
      h.run(12 + Math.round(rnd() * 25), 90 + Math.round(rnd() * 160))
      h.run(14 + Math.round(rnd() * 25))
    }
  }
  const wash = (heats) => {
    drum(6)
    for (const secs of heats) {
      h.run(secs, 1900 + Math.round(rnd() * 80))
      h.run(40)
    }
    drum(60)
  }
  h.e.teachStart({ name: 'Washing machine', mode: 'cycle' }, h.now())
  wash([300, 200, 240])
  h.run(60)
  const s = h.e.sigById(h.e.teachFinish(h.now()).id)
  for (const heats of [
    [280, 260, 150, 90],
    [420, 300],
    [330],
  ]) {
    h.run(3 * 3600)
    wash(heats)
  }
  h.run(3 * 3600)
  assert.equal(s.runs, 4)
  // a profile kept by an earlier version works too
  delete s.profile.main
  wash([310, 230, 200])
  h.run(3 * 3600)
  assert.equal(s.runs, 5)
})
