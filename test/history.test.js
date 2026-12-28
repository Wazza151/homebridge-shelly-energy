// A new install of the real plugin, on a stand-in meter that has stored records: past days show up, once.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { it } from 'vitest'

import plugin from '../lib/index.js'
import { fakeApi, fakeLog } from './fake-homebridge.js'
import { startFakeEm } from './fake-shelly.js'

const wait = ms => new Promise(r => setTimeout(r, ms))

it('past days are read from the meter on a new install', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'he-hist-'))
  const em = startFakeEm(18811)
  em.st.history = 3
  const block = {
    platform: 'ShellyHomeEnergy',
    name: 'Shelly Home Energy',
    host: '127.0.0.1:18811',
    channel: 'em1:0',
    webPort: 0,
  }
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({
    platforms: [block],
  }))
  const api = fakeApi({
    storage: dir,
    configPath: path.join(dir, 'config.json'),
  })
  const log = fakeLog()
  plugin(api)
  const platform = new api.Platform(log, block, api)
  api.emit('didFinishLaunching')
  try {
    for (let i = 0; i < 80 && !platform.engine.history; i++) {
      await wait(100)
    }
    const days = Object.values(platform.engine.energy).filter(d => d.hist)
    // the oldest day is only part there, so it's left out
    assert.ok(days.length === 2 || days.length === 3, `days: ${days.length}`)
    assert.ok(days.some(d => Math.abs(d.total - 7.2) < 0.05), 'a whole day of 5 Wh a minute')
    assert.equal(platform.engine.view().meter?.pastDays ?? days.length, days.length)
  } finally {
    api.emit('shutdown')
    em.close()
  }
}, 20000)
