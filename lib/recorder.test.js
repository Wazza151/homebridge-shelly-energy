// Recording readings for tuning, and replaying a recording through the engine.
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import zlib from 'node:zlib'

import { it, vi } from 'vitest'

import { readRecording, replay } from '../test/replay.js'
import { Engine } from './engine.js'
import { privateDir } from './private-dir.js'
import { Recorder } from './recorder.js'
import { score } from './score.js'

const quiet = {
  info() {},
  warn() {},
  error() {},
  debug() {},
}
// stops a recording: its file is complete at once
function finished(r) {
  r.stop()
}

it('household folders are this account\'s only: new ones, one left open by an older version, and the engine\'s own', () => {
  if (process.platform === 'win32') {
    return
  }
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'he-perm-'))
  const mode = d => fs.statSync(d).mode & 0o777
  const fresh = privateDir(path.join(base, 'a', 'b'))
  assert.equal(mode(fresh), 0o700)
  const open = path.join(base, 'open')
  fs.mkdirSync(open, { mode: 0o755 })
  fs.chmodSync(open, 0o755)
  privateDir(open)
  assert.equal(mode(open), 0o700, 'an open folder from before is closed up')
  const e = new Engine({
    file: path.join(base, 'home-energy', 'state.json'),
    log: quiet,
  })
  e.save()
  assert.equal(mode(path.join(base, 'home-energy')), 0o700)
  assert.equal(fs.statSync(path.join(base, 'home-energy', 'state.json')).mode & 0o777, 0o600)
})

it('a recording: meter readings and device changes (only changes), compressed, private, listed; no addresses; downloaded anonymized', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'he-rec-'))
  const r = new Recorder({ dir, log: quiet, plugin: '1.4.0' })
  r.start(24, { threshold: 40 })
  assert.throws(() => r.start(), /Already recording/)
  let t = Date.now()
  const dev = (on, w) => [
    {
      id: 'shrpc:a:0',
      name: 'Kettle plug',
      type: 'Outlet',
      on,
      values: { Watts: w },
      host: '192.168.1.60',
    },
  ]
  for (let i = 0; i < 10; i++) {
    r.sample((t += 1000), 300, 120)
    r.devices(dev(false, 0), t)
  }
  r.devices(dev(true, 2000), (t += 1000))
  finished(r)
  const list = r.list()
  assert.equal(list.length, 1)
  assert.ok(list[0].size > 50)
  assert.equal((fs.statSync(path.join(dir, 'recordings', list[0].name)).mode & 0o777).toString(8), '600')
  const raw = readRecording(fs.readFileSync(path.join(dir, 'recordings', list[0].name))) // the copy kept on this computer
  assert.equal(raw.head.v, 1)
  assert.equal(raw.head.threshold, 40)
  assert.deepEqual(
    raw.lines.filter(x => x[0] === 'd').map(x => [x[3], x[4], x[5]]),
    [
      ['Kettle plug', false, 0],
      [null, true, 2000],
    ],
    'only changes; the name once',
  )
  assert.ok(!JSON.stringify(raw.lines).includes('192.168'), 'no addresses')
  // a download: anonymized
  const { head, lines } = readRecording(
    r.read(list[0].name, {
      kindOf: id => (id === 'shrpc:a:0'
        ? 'kettle'
        : null),
      tzOffsetMin: 780,
    }),
  )
  assert.equal(head.v, 2)
  assert.equal(head.anonymized, true)
  assert.equal(head.tzOffsetMin, 780)
  assert.equal(head.threshold, 40)
  assert.ok(head.format.m && head.format.d)
  assert.equal(head.plugin, undefined)
  assert.equal(lines.filter(x => x[0] === 'm').length, 10)
  assert.deepEqual(
    lines.filter(x => x[0] === 'd').map(x => x.slice(2)),
    [
      [
        'device 1',
        'kettle',
        false,
        0,
        'Outlet',
      ],
      ['device 1', null, true, 2000, null],
    ],
  )
  const text = JSON.stringify([head, lines])
  for (const bad of ['Kettle plug', 'shrpc', '192.168']) assert.ok(!text.includes(bad), `the download has no "${bad}"`)
  assert.throws(() => r.read('../state.json'), /isn't one of/)
  r.remove(list[0].name)
  assert.equal(r.list().length, 0)
})

it('a recording that failed to write doesn\'t cut the next one short', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'he-rec-'))
  const r = new Recorder({ dir, log: quiet })
  vi.useFakeTimers({
    toFake: [
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
    ],
  })
  try {
    r.start(1)
    r.cur.file = path.join(dir, 'gone', 'x') // the file can't be written
    r.sample(Date.now(), 300)
    r.flush()
    assert.equal(r.status().on, false, 'the failed one has stopped')
    r.start(2)
    vi.advanceTimersByTime(3600e3 + 1000) // the failed one's hour is up
    assert.equal(r.status().on, true, 'the new one is still recording')
    vi.advanceTimersByTime(3600e3)
    assert.equal(r.status().on, false, 'and stops after its own 2 h')
  } finally {
    r.stop()
    vi.useRealTimers()
  }
})

it('a week\'s recording goes on after two restarts and a power cut, and can still be checked', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'he-rec-'))
  const note = path.join(dir, 'recordings', 'current.json')
  let r = new Recorder({ dir, log: quiet })
  r.resume()
  assert.equal(r.status().on, false, 'nothing to carry on with')
  r.start(168, { threshold: 40 })
  const { name, until } = r.status()
  assert.ok(Math.abs(until - Date.now() - 168 * 3600e3) < 5000)
  let t = Date.now() - 12 * 3600e3
  const dev = (on, w) => [
    {
      id: 'shrpc:k:0',
      name: 'Kettle plug',
      type: 'Outlet',
      on,
      values: { Watts: w },
    },
  ]
  const boil = (n) => {
    for (let k = 0; k < n; k++) {
      for (let i = 0; i < 600; i++) {
        r.sample(t += 1000, 300 + (i % 5), 100)
        r.devices(dev(false, 0), t)
      }
      for (let i = 0; i < 180; i++) {
        r.sample(t += 1000, 2300 + (i % 5), 100)
        r.devices(dev(true, 2000), t)
      }
    }
  }
  boil(3)
  for (let restart = 0; restart < 2; restart++) {
    r.pause()
    t += 3600e3
    r = new Recorder({ dir, log: quiet })
    r.resume()
    assert.equal(r.status().name, name)
    assert.equal(r.status().until, until)
    boil(3)
  }
  // a power cut: what wasn't in the file yet is lost, and the last piece was only partly written
  r.flush()
  clearInterval(r.cur.pieces)
  clearTimeout(r.cur.timer)
  fs.appendFileSync(path.join(dir, 'recordings', name), Buffer.from([0x1F, 0x8B, 8, 0, 1, 2, 3]))
  r = new Recorder({ dir, log: quiet })
  r.resume()
  assert.equal(r.status().on, true)
  boil(3)
  assert.equal(r.list().length, 1)
  finished(r)
  assert.ok(!fs.existsSync(note))
  const raw = readRecording(fs.readFileSync(path.join(dir, 'recordings', name)))
  assert.equal(raw.lines.filter(x => x[0] === 'g').length, 3)
  assert.equal(raw.lines.filter(x => x[0] === 'm').length, 12 * 780)
  const res = score(fs.readFileSync(path.join(dir, 'recordings', name)))
  assert.ok(res.switches >= 8 && res.share >= 85, JSON.stringify(res))
  // the download: the gaps are marked, and it's the same either way it's made
  const opts = {
    kindOf: () => 'kettle',
    tzOffsetMin: 0,
  }
  const dl = readRecording(await r.readGently(name, opts))
  assert.deepEqual(dl, readRecording(r.read(name, opts)))
  assert.equal(dl.lines.filter(x => x[0] === 'g').length, 3)
  assert.ok(!JSON.stringify(dl).includes('Kettle plug'))
})

it('a recording whose time ran out, or whose file was changed, while the plugin was off isn\'t carried on', () => {
  for (const spoil of ['time', 'file', 'note']) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'he-rec-'))
    const note = path.join(dir, 'recordings', 'current.json')
    let r = new Recorder({ dir, log: quiet })
    r.start(24)
    r.sample(Date.now(), 300)
    r.pause()
    const c = JSON.parse(fs.readFileSync(note, 'utf8'))
    if (spoil === 'file') {
      fs.writeFileSync(path.join(dir, 'recordings', c.name), 'x')
    } else if (spoil === 'note') {
      fs.writeFileSync(note, JSON.stringify({ ...c, name: '../../state.json' }))
    }
    r = new Recorder({ dir, log: quiet })
    r.resume(spoil === 'time'
      ? Date.now() + 25 * 3600e3
      : undefined)
    assert.equal(r.status().on, false, spoil)
    assert.ok(!fs.existsSync(note), spoil)
    assert.equal(r.list().length, 1)
    r.start(1)
    assert.equal(r.status().on, true)
    r.stop()
  }
})

it('no recording when the disk is nearly full', () => {
  const r = new Recorder({
    dir: fs.mkdtempSync(path.join(os.tmpdir(), 'he-rec-')),
    log: quiet,
  })
  r.free = () => 210e6
  assert.throws(() => r.start(168), /enough free space/)
  r.start(1)
  assert.equal(r.status().on, true)
  r.stop()
})

it('replay: a recorded day goes through the engine; a measured kettle\'s switches are caught by the whole-house meter', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'he-rec-'))
  const r = new Recorder({ dir, log: quiet })
  r.start(24, { threshold: 40 })
  let t = Date.now() - 6 * 3600e3
  const dev = (on, w) => [
    {
      id: 'shrpc:k:0',
      name: 'Kettle plug',
      type: 'Outlet',
      on,
      values: { Watts: w },
    },
  ]
  for (let k = 0; k < 4; k++) {
    for (let i = 0; i < 600; i++) {
      t += 1000
      r.sample(t, 300 + (i % 5), 100)
      if (i % 3 === 0) {
        r.devices(dev(false, 0), t)
      }
    }
    for (let i = 0; i < 180; i++) {
      t += 1000
      r.sample(t, 2300 + (i % 5), 100)
      if (i % 3 === 0) {
        r.devices(dev(true, 2000), t)
      }
    }
  }
  finished(r)
  const out = replay(r.read(r.list()[0].name))
  assert.ok(out.steps >= 7, `${out.steps} steps`)
  assert.equal(out.caught.switches, 7)
  assert.ok(out.caught.share >= 85, JSON.stringify(out.caught))
  assert.ok(out.reactive === 100)
})

it('replay: a busy recording is counted from its start, past the steps the engine keeps', () => {
  const rows = [
    { v: 1, start: 0, threshold: 40 },
  ]
  let t = Date.now() - 48 * 3600e3
  const run = (secs, kettle, busy) => {
    rows.push([
      'd',
      t,
      'k',
      'Kettle plug',
      kettle > 0,
      kettle,
      'Outlet',
    ])
    for (let i = 0; i < secs; i++, t += 1000) {
      rows.push([
        'm',
        t,
        300 + kettle + (busy && i % 40 >= 20
          ? 450
          : 0),
        null,
      ])
    }
  }
  for (let k = 0; k < 5; k++) {
    run(60, 0)
    run(60, 2000)
  }
  run(45000, 0, true)
  const out = replay(zlib.gzipSync(rows.map(x => JSON.stringify(x)).join('\n')))
  assert.ok(out.steps > 2000, `${out.steps} steps`)
  assert.equal(out.engine.events.length, 2000)
  assert.equal(out.caught.switches, 10)
  assert.equal(out.caught.found, 10)
})

it('two started in the same minute, or the same second, are two files, and both can be read; one named without seconds still can', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'he-rec-'))
  const r = new Recorder({ dir, log: quiet })
  for (let i = 0; i < 3; i++) {
    r.start(24, { threshold: 40 })
    r.note?.({})
    r.stop()
  }
  const names = r.list().map(x => x.name)
  assert.equal(new Set(names).size, 3)
  assert.ok(names.every(n => /^rec-\d{4}-\d\d-\d\d-\d{6}\.jsonl\.gz$/.test(n)), String(names))
  for (const n of names) {
    assert.equal(readRecording(fs.readFileSync(path.join(dir, 'recordings', n))).head.v, 1)
  }
  // after a restart a new one doesn't touch them either
  const size = n => fs.statSync(path.join(dir, 'recordings', n)).size
  const was = names.map(size)
  const again = new Recorder({ dir, log: quiet })
  again.start(24, {})
  again.stop()
  assert.deepEqual(names.map(size), was)
  fs.copyFileSync(path.join(dir, 'recordings', names[0]), path.join(dir, 'recordings', 'rec-2026-12-01-0730.jsonl.gz'))
  assert.equal(again.list().at(-1).name, 'rec-2026-12-01-0730.jsonl.gz')
  assert.ok(await again.readGently('rec-2026-12-01-0730.jsonl.gz', {}))
})
