// Checking recognition on a recording (Settings → Data → Record readings): used by the settings page and by test/replay.mjs.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import zlib from 'node:zlib'

import { Engine } from './engine.js'

/** Read a recording file into { head, lines }. */
export function readRecording(buf) {
  const rows = zlib
    .gunzipSync(buf)
    .toString('utf8')
    .split('\n')
    .filter(Boolean)
    .map(l => JSON.parse(l))
  return {
    head: rows[0],
    lines: rows.slice(1),
  }
}

// one line at a time: a week is half a million readings, too many to hold at once on a small computer
function* linesOf(text) {
  for (let a = text.indexOf('\n') + 1, b; a < text.length; a = b + 1) {
    b = text.indexOf('\n', a)
    if (b < 0) {
      b = text.length
    }
    if (b > a) {
      yield JSON.parse(text.slice(a, b))
    }
  }
}

/**
 * Was each step given to the right appliance? Measured devices are the answer key, and the engine never sees them as
 * appliances. The first `train` share of the recording is used to name the steps that match each device's switches, as a user
 * would; the rest is then scored: each of a device's switches is right (its appliance), wrong (another one), unclaimed (a step
 * nobody has) or missed (no step). extra: steps given to one of these appliances when its device didn't switch.
 * notLearned: devices that switched but couldn't be named from the first part, so aren't in the score, with how often each did.
 */
export function score(buf, { threshold, train = 0.5 } = {}) {
  const text = zlib.gunzipSync(buf).toString('utf8')
  const head = JSON.parse(text.slice(0, text.indexOf('\n')))
  // the engine never saves here: the path is only there because it needs one
  const e = new Engine({
    file: path.join(os.tmpdir(), 'he-score-unused', 'state.json'),
    log: {
      info() {},
      warn() {},
      error() {},
      debug() {},
    },
  })
  if (threshold ?? head.threshold) {
    e.setSettings({ threshold: threshold ?? head.threshold })
  }

  const devs = new Map()
  const switches = []
  let from = null
  let to = null
  for (const x of linesOf(text)) {
    if (x[0] === 'm') {
      from ??= x[1]
      to = x[1]
    }
    if (x[0] === 'g') {
      for (const d of devs.values()) d.w = null // what switched while nothing was recorded isn't a switch to look for
    }
    if (x[0] === 'd') {
      const [, t, id, name, , w] = x
      const d = devs.get(id) || { name: name || id, w: null }
      if (name) {
        d.name = name
      }

      if (w != null && d.w != null && Math.abs(w - d.w) >= e.settings.threshold * 1.5) {
        switches.push({ t, id, d: w - d.w })
      }

      d.w = w ?? d.w
      devs.set(id, d)
    }
  }
  const none = {
    devices: [],
    notLearned: [],
    right: 0,
    wrong: 0,
    unclaimed: 0,
    missed: 0,
    extra: 0,
    switches: 0,
    share: null,
  }
  if (from == null) {
    return none
  }

  const split = from + (to - from) * train
  // the step found for a switch: same direction, about the same size, within 10 s; each step used once
  const pair = (list) => {
    const used = new Set()
    return list.map((s) => {
      const ev = e.events.filter(v => !used.has(v.id) && Math.sign(v.d) === Math.sign(s.d) && Math.abs(v.t - s.t) <= 10e3 && Math.abs(Math.abs(v.d) - Math.abs(s.d)) <= Math.max(30, Math.abs(s.d) * 0.2)).sort((a, b) => Math.abs(a.t - s.t) - Math.abs(b.t - s.t))[0]
      if (ev) {
        used.add(ev.id)
      }

      return { s, ev }
    })
  }
  const meter = linesOf(text)
  let next = null
  const feed = (until) => {
    for (;;) {
      next ??= meter.next().value
      if (!next || (next[0] === 'm' && next[1] > until)) {
        return
      }
      if (next[0] === 'm') {
        const [, t, p, q, ch] = next
        e.processSample(t, p, q, null, ch || null)
      }
      next = null
    }
  }
  feed(split)
  const sigOf = new Map()
  const seen = pair(switches.filter(s => s.t <= split))
  for (const [id, d] of devs) {
    const ids = seen.filter(x => x.s.id === id && x.ev && !x.ev.sig).map(x => x.ev.id)
    if (ids.length >= 2) {
      sigOf.set(id, e.learn(ids, `${d.name} [${sigOf.size + 1}]`).id)
    }
  }
  const notLearned = [...devs].filter(([id]) => !sigOf.has(id)).map(([id, d]) => ({
    device: d.name,
    switches: switches.filter(s => s.id === id).length,
  })).filter(d => d.switches)
  // steps taken during the test are noted as they happen: the list itself only keeps the newest
  const test = []
  e.on('event', (ev) => {
    if (!ev.run) {
      test.push(ev)
    }
  })
  feed(Infinity)
  e.events = test
  const out = { ...none, devices: [], notLearned }
  const ours = new Set(sigOf.values())
  const claimed = new Set()
  const results = pair(switches.filter(s => s.t > split && sigOf.has(s.id)))
  for (const [id, sig] of sigOf) {
    const row = {
      device: devs.get(id).name,
      right: 0,
      wrong: 0,
      unclaimed: 0,
      missed: 0,
    }
    for (const { ev } of results.filter(x => x.s.id === id)) {
      const k = !ev
        ? 'missed'
        : ev.sig === sig || ev.also === sig
          ? 'right'
          : ev.sig || ev.also
            ? 'wrong'
            : 'unclaimed'
      if (k === 'right') {
        claimed.add(ev.id)
      }

      row[k]++
      out[k]++
      out.switches++
    }
    out.devices.push(row)
  }
  out.extra = test.filter(ev => (ours.has(ev.sig) || ours.has(ev.also)) && !claimed.has(ev.id)).length
  out.share = out.switches
    ? Math.round((out.right / out.switches) * 100)
    : null
  return out
}

// score a recording file in a thread of its own: a day of readings, or a week, takes a while, and the meter must keep being read
export function scoreInThread(file) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url), {
      workerData: { scoreFile: file },
    })
    w.once('message', resolve)
    w.once('error', reject)
    w.once('exit', code => reject(Object.assign(new Error(`The check stopped early (${code}).`), { user: true })))
  })
}
if (!isMainThread && workerData?.scoreFile) {
  parentPort.postMessage(score(fs.readFileSync(workerData.scoreFile)))
}
