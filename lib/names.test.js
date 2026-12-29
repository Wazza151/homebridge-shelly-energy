// Names are looked up apart from the requests, so a missing or slow one can't stop the other devices being read.

import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { describe, expect, it, vi } from 'vitest'

import { fakeApi, fakeLog } from '../test/fake-homebridge.js'
import { Engine } from './engine.js'
import { KnownIds } from './known-ids.js'
import { Names } from './names.js'
import { ShellyHomeEnergyPlatform } from './platform.js'
import { ShellyDevices } from './shelly-devices.js'
import { EmPoller } from './shelly-em.js'

const tick = () => new Promise(ok => setTimeout(ok, 5))
function reply(body) {
  return {
    status: 200,
    text: async () => JSON.stringify(body),
  }
}
function v4(address) {
  return [
    { address, family: 4 },
  ]
}
function shelly(mac = 'AA') {
  return async url => reply(url.endsWith('/shelly') || url.includes('GetDeviceInfo')
    ? { id: 'plug', mac: 'AA', gen: 2 }
    : url.includes('GetConfig')
      ? {}
      : {
          'sys': { mac },
          'switch:0': { output: true, apower: 10 },
        })
}

describe('names', () => {
  it('looks up one name at a time and leaves addresses alone', async () => {
    let now = 0
    let most = 0
    const names = new Names({
      lookup: async () => {
        most = Math.max(most, ++now)
        await tick()
        now--
        return v4('192.168.1.50')
      },
    })
    expect(names.get('192.168.1.9:8080')).toEqual({ host: '192.168.1.9:8080' })
    expect(names.get('a.local')).toEqual({ pending: true })
    names.get('b.local:81')
    await names.queue
    expect(most).toBe(1)
    expect(names.get('b.local:81')).toEqual({ host: '192.168.1.50:81', stale: false })
  })

  it('keeps the last address while a name fails, and refuses one outside the home', async () => {
    let answer = v4('192.168.1.50')
    const names = new Names({
      lookup: async () => answer,
      again: 0,
      retry: 0,
    })
    names.get('a.local')
    await names.queue
    answer = v4('8.8.8.8')
    names.get('a.local')
    await names.queue
    expect(names.get('a.local')).toEqual({ host: '192.168.1.50', stale: true })
  })
})

describe('shelly devices listed by name', () => {
  it('are read by address, while a missing one is reported', async () => {
    const fetchImpl = vi.fn(shelly())
    const devices = new ShellyDevices({
      hosts: ['gone.local', 'plug.local'],
      fetchImpl,
      live: false,
      lookup: async (name) => {
        if (name === 'gone.local') {
          throw new Error('ENOTFOUND')
        }

        return v4('192.168.1.50')
      },
    })
    await devices.pollAll()
    await devices.names.queue
    await devices.pollAll()
    const [gone, plug] = devices.status()
    expect(plug.ok).toBe(true)
    expect(gone.msg).toContain('Use its IP address')
    expect(fetchImpl.mock.calls.every(([url]) => url.startsWith('http://192.168.1.50/'))).toBe(true)
  })

  it('are not read from an address that now belongs to another device', async () => {
    let mac = 'AA'
    const devices = new ShellyDevices({
      hosts: ['plug.local'],
      fetchImpl: url => shelly(mac)(url),
      live: false,
      lookup: async () => v4('192.168.1.50'),
    })
    await devices.pollAll()
    await devices.names.queue
    await devices.pollAll()
    mac = 'BB'
    await devices.pollAll()
    expect(devices.status()[0].msg).toContain('another device')
  })
})

describe('the whole-house meter set by name', () => {
  function meter({ lookup, mac = () => 'AA' }) {
    const got = []
    const urls = []
    const poller = new EmPoller({
      log: {
        info() {},
        warn() {},
        debug() {},
      },
      onSample: (t, w) => got.push(w),
      fetchImpl: async (url) => {
        urls.push(url)
        return reply({
          'mac': mac(),
          'sys': {
            mac: mac(),
          },
          'em1:0': { act_power: 300 },
        })
      },
      live: false,
      lookup,
    })
    poller.set('meter.local', 'auto')
    return { poller, got, urls }
  }

  it('waits for a slow name without failing, then is read by address', async () => {
    let found
    const { poller, got, urls } = meter({
      lookup: () => new Promise((ok) => {
        found = ok
      }),
    })
    await poller.poll()
    expect(poller.status.msg).toContain('Looking up')
    expect(poller.downFails).toBe(0)
    await tick()
    found(v4('192.168.1.50'))
    await poller.names.queue
    await poller.poll()
    expect(got).toEqual([300])
    expect(poller.address()).toBe('192.168.1.50')
    expect(urls.every(u => u.startsWith('http://192.168.1.50/'))).toBe(true)
  })

  it('says to use the IP address when its name is never found', async () => {
    const { poller, got, urls } = meter({
      lookup: async () => {
        throw new Error('ENOTFOUND')
      },
    })
    await poller.poll()
    await poller.names.queue
    await poller.poll()
    expect(poller.status.msg).toContain('Use its IP address')
    expect(got).toEqual([])
    expect(urls).toEqual([])
  })

  it('takes no reading from another device at its old address, and reads a replacement once the name is found again', async () => {
    let mac = 'AA'
    const { poller, got } = meter({
      lookup: async () => v4('192.168.1.50'),
      mac: () => mac,
    })
    await poller.poll()
    await poller.names.queue
    await poller.poll()
    mac = 'BB'
    await poller.poll()
    expect(poller.status.msg).toContain('another device')
    expect(got).toEqual([300])
    await poller.poll()
    await poller.names.queue
    await poller.poll()
    expect(got).toEqual([300, 300])
  })
})

describe('a name with several addresses', () => {
  const two = async () => [
    { address: '127.0.0.2', family: 4 },
    { address: '127.0.0.1', family: 4 },
  ]

  it('is read at the next address when nothing answers at the first, and stays there', async () => {
    const seen = []
    const server = http.createServer((req, res) => {
      seen.push(req.url)
      res.end(JSON.stringify(req.url.includes('GetDeviceInfo') || req.url === '/shelly'
        ? { id: 'plug', mac: 'AA', gen: 2 }
        : req.url.includes('GetInfoExt')
          ? { code: 404, message: 'No handler' }
          : {
              'sys': { mac: 'AA' },
              'switch:0': { output: true, apower: 10 },
              'em1:0': { act_power: 300 },
            }))
    })
    await new Promise(ok => server.listen(0, '127.0.0.1', ok)) // nothing listens on 127.0.0.2
    const host = `plug.local:${server.address().port}`
    try {
      const devices = new ShellyDevices({
        hosts: [host],
        live: false,
        lookup: two,
      })
      await devices.pollAll()
      await devices.names.queue
      await devices.pollAll()
      expect(devices.status()[0].ok).toBe(true)
      expect(devices.names.get(host).host).toBe(host.replace('plug.local', '127.0.0.1'))
      expect(devices.addressOf(host)).toBe(host.replace('plug.local', '127.0.0.1'))

      const got = []
      const poller = new EmPoller({
        log: {
          info() {},
          warn() {},
          debug() {},
        },
        onSample: (t, w) => got.push(w),
        live: false,
        lookup: two,
      })
      poller.set(host, 'em1:0')
      await poller.poll()
      await poller.names.queue
      await poller.poll()
      expect(got).toEqual([300])
      expect(poller.address()).toBe(host.replace('plug.local', '127.0.0.1'))
    } finally {
      server.close()
    }
  }, 15000) // a computer without 127.0.0.2 waits for it to time out

  it('stays on the address that works when the name is looked up again', async () => {
    const names = new Names({ lookup: two, again: 0 })
    names.get('a.local')
    await names.queue
    const tried = []
    await names.reach('a.local', async (at) => {
      tried.push(at)
      if (at === '127.0.0.2') {
        throw Object.assign(new TypeError('fetch failed'), {
          cause: { code: 'EHOSTUNREACH' },
        })
      }
    })
    await names.queue
    expect(tried).toEqual(['127.0.0.2', '127.0.0.1'])
    expect(names.get('a.local').host).toBe('127.0.0.1')
  })

  it('isn\'t tried elsewhere when the device answered with an error, and reports the first failure when none answer', async () => {
    const names = new Names({ lookup: two })
    names.get('a.local')
    await names.queue
    const request = vi.fn(async () => {
      throw new Error('HTTP 500')
    })
    await expect(names.reach('a.local', request)).rejects.toThrow('HTTP 500')
    expect(request).toHaveBeenCalledTimes(1)
    await expect(names.reach('a.local', async (at) => {
      throw new TypeError(`fetch failed ${at}`)
    })).rejects.toThrow('fetch failed 127.0.0.2')
    expect(names.get('a.local').host).toBe('127.0.0.2')
  })
})

describe('what is said and kept while a name is looked up', () => {
  it('a name that leads outside the home network says so, for a device and for the meter', async () => {
    const lookup = async () => v4('100.80.1.2')
    const fetchImpl = vi.fn()
    const devices = new ShellyDevices({
      hosts: ['plug.local'],
      fetchImpl,
      live: false,
      lookup,
    })
    await devices.pollAll()
    await devices.names.queue
    await devices.pollAll()
    expect(devices.status()[0].msg).toContain('isn\'t on your home network')

    const poller = new EmPoller({
      log: {
        info() {},
        warn() {},
        debug() {},
      },
      onSample() {},
      fetchImpl,
      live: false,
      lookup,
    })
    poller.set('meter.local', 'auto')
    expect(poller.status.waiting).toBe(true)
    await poller.poll()
    expect(poller.status).toMatchObject({ ok: false, waiting: true })
    await poller.names.queue
    await poller.poll()
    expect(poller.status.msg).toContain('isn\'t on your home network')
    expect(poller.status.waiting).toBeUndefined()
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('the last watts are cleared at once when the address goes to another device', async () => {
    let mac = 'AA'
    const engine = new Engine({
      file: path.join(os.tmpdir(), `names-test-${process.pid}.json`),
    })
    let devices = null
    devices = new ShellyDevices({
      hosts: ['plug.local'],
      fetchImpl: url => shelly(mac)(url),
      live: false,
      lookup: async () => v4('192.168.1.50'),
      onChange: () => devices && engine.setSource('shelly', devices.list()),
    })
    await devices.pollAll()
    await devices.names.queue
    await devices.pollAll()
    const [plug] = devices.list()
    expect(plug.values.Watts).toBe(10)
    const s = engine.track(plug.id)
    engine.setSource('shelly', devices.list())
    const id = s?.id ?? engine.sigs[0].id
    expect(engine.meterNow(id)).toBe(10)
    mac = 'BB'
    await devices.pollAll()
    expect(devices.list()[0]).toMatchObject({ reachable: false, values: {} })
    expect(engine.meterNow(id)).toBe(0)
    expect(engine.meterChanges).toEqual([])
  })
})

describe('a name that leads to two different Shellys', () => {
  const REAL = '192.168.1.10'
  const WRONG = '192.168.1.11'

  // one home: which hardware id answers at each address (none: nothing answers), and what the name leads to
  function home({ kind = 'em1:0', wrongKind = kind, silent = false } = {}) {
    const h = {
      at: { [REAL]: 'AA', [WRONG]: 'BB' },
      leads: [REAL, WRONG],
      read: [],
      lookup: async () => h.leads.map(address => ({ address, family: 4 })),
      fetchImpl: async (url) => {
        const { hostname, pathname } = new URL(url)
        const mac = h.at[hostname]
        if (!mac && silent) {
          throw new DOMException('The operation was aborted due to timeout', 'TimeoutError')
        }
        if (!mac) {
          throw Object.assign(new TypeError('fetch failed'), {
            cause: { code: 'EHOSTUNREACH' },
          })
        }
        const part = mac === 'AA'
          ? kind
          : wrongKind
        const w = { AA: 300, BB: 999, CC: 500 }[mac]
        if (pathname === '/shelly' || pathname.endsWith('GetDeviceInfo')) {
          return reply({ id: `s-${mac}`, mac, gen: 2 })
        }
        if (pathname.endsWith('GetConfig')) {
          return reply({
            sys: {
              device: { name: `Name ${mac}`, mac },
            },
          })
        }
        if (pathname.endsWith('GetStatus')) {
          h.read.push(mac)
          return reply({
            sys: { mac },
            [part]: part.startsWith('em1')
              ? { act_power: w }
              : { output: true, apower: w },
          })
        }
        return reply({ code: 404, message: 'No handler' })
      },
    }
    return h
  }

  function meter(h, ids) {
    const got = []
    const poller = new EmPoller({
      log: {
        info() {},
        warn() {},
        debug() {},
      },
      onSample: (t, w) => got.push(w),
      fetchImpl: h.fetchImpl,
      live: false,
      timing: {
        down: [0],
      },
      lookup: h.lookup,
      ids,
    })
    poller.set('meter.local', 'auto')
    return {
      poller,
      got,
      polls: async (n) => {
        for (let i = 0; i < n; i++) {
          await poller.poll()
          await poller.names.queue
        }
      },
    }
  }

  function device(h, ids) {
    const devices = new ShellyDevices({
      hosts: ['plug.local'],
      fetchImpl: h.fetchImpl,
      live: false,
      lookup: h.lookup,
      ids,
    })
    return {
      devices,
      polls: async (n) => {
        for (let i = 0; i < n; i++) {
          await devices.pollAll()
          await devices.names.queue
        }
      },
    }
  }

  for (const wrongKind of ['em1:0', 'switch:0']) {
    it(`the meter restarts: the other one (${wrongKind}) is never taken for it, and it is read again when it is back`, async () => {
      const h = home({ wrongKind })
      const { poller, got, polls } = meter(h)
      await polls(3)
      expect(new Set(got)).toEqual(new Set([300]))
      h.at[REAL] = null
      got.length = 0
      await polls(6)
      expect(got).toEqual([])
      expect(poller.status.ok).toBe(false)
      // the name is looked up again meanwhile, and the other address comes first
      h.leads = [WRONG, REAL]
      poller.names.forget('meter.local')
      await polls(6)
      expect(got).toEqual([])
      h.at[REAL] = 'AA'
      await polls(3)
      expect(got.length).toBeGreaterThan(0)
      expect(new Set(got)).toEqual(new Set([300]))
      expect(poller.address()).toBe(REAL)
    })
  }

  it('a listed device restarts: the same', async () => {
    const h = home({ kind: 'switch:0' })
    const { devices, polls } = device(h)
    await polls(3)
    expect(devices.list()[0]).toMatchObject({
      values: { Watts: 300 },
    })
    h.at[REAL] = null
    await polls(12) // long enough for it to be detected afresh
    h.leads = [WRONG, REAL]
    devices.names.forget('plug.local')
    await polls(6)
    expect(devices.status()[0].ok).toBe(false)
    expect(devices.list().every(d => d.values.Watts !== 999)).toBe(true)
    h.at[REAL] = 'AA'
    await polls(4)
    expect(devices.status()[0]).toMatchObject({ ok: true, name: 'Name AA' })
    expect(devices.list()[0].values.Watts).toBe(300)
    expect(devices.addressOf('plug.local')).toBe(REAL)
  })

  it('a replacement is accepted once it is the one at every address the name leads to', async () => {
    const h = home()
    const m = meter(h)
    const p = home({ kind: 'switch:0' })
    const d = device(p)
    await m.polls(3)
    await d.polls(3)
    for (const x of [h, p]) x.at = { [REAL]: 'CC', [WRONG]: 'BB' } // replaced, but the old address is still another's
    m.got.length = 0
    await m.polls(5)
    await d.polls(5)
    expect(m.got).toEqual([])
    expect(d.devices.status()[0].ok).toBe(false)
    for (const x of [h, p]) x.at[WRONG] = 'CC' // both addresses (say, IPv4 and IPv6) are the new one's
    await m.polls(3)
    await d.polls(4)
    expect(m.got[0]).toBe(500)
    expect(d.devices.list()[0].values.Watts).toBe(500)
    expect(d.devices.status()[0].name).toBe('Name CC')
  })

  it('homebridge restarts while the real one is down: the other one is still not taken for it', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ids-')), 'known.json')
    const h = home()
    const p = home({ kind: 'switch:0' })
    const start = () => {
      const ids = new KnownIds({ file }) // one file for both here; the plugin gives the meter its own
      return [
        meter(h, ids),
        device(p, ids),
      ]
    }
    const [m1, d1] = start()
    await m1.polls(3)
    await d1.polls(3)
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ 'meter.local': 'AA', 'plug.local': 'AA' })
    if (process.platform !== 'win32') {
      expect(fs.statSync(file).mode & 0o777).toBe(0o600)
    }

    for (const x of [h, p]) {
      x.at[REAL] = null
      x.leads = [WRONG, REAL]
    }
    const [m, d] = start()
    await m.polls(6)
    await d.polls(12)
    expect(m.got).toEqual([])
    expect(d.devices.status()[0].ok).toBe(false)
    expect(d.devices.list()).toEqual([])
    for (const x of [h, p]) x.at[REAL] = 'AA'
    await m.polls(4)
    await d.polls(4)
    expect(m.got[0]).toBe(300)
    expect(d.devices.list()[0].values.Watts).toBe(300)

    // replaced while Homebridge was off: accepted
    for (const x of [h, p]) {
      x.at = { [REAL]: 'CC' }
      x.leads = [REAL]
    }
    const [m2, d2] = start()
    await m2.polls(4)
    await d2.polls(4)
    expect(m2.got[0]).toBe(500)
    expect(d2.devices.list()[0].values.Watts).toBe(500)
    expect(new KnownIds({ file }).get('plug.local')).toBe('CC')

    // removed: forgotten, so it is taken as new when added again
    d2.devices.setHosts([])
    m2.poller.set('192.168.1.10', 'auto')
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({})
  })

  // the old address is still listed, but nothing answers there: the new one isn't taken by itself, so what to do has to be said
  for (const [first, leads] of [
    [
      'dead',
      [REAL, WRONG],
    ],
    [
      'new',
      [WRONG, REAL],
    ],
  ]) {
    for (const silent of [false, true]) {
      const setup = (kind, name) => {
        const h = home({ kind, silent })
        h.at = { [WRONG]: 'CC' }
        h.leads = leads
        const ids = new KnownIds()
        ids.set(name, 'AA')
        return [h, ids]
      }
      const how = `the ${first} address first, ${silent ? 'no reply' : 'unreachable'}`

      it(`a replaced meter: what to do is said, and stays (${how})`, async () => {
        const { poller, got, polls } = meter(...setup('em1:0', 'meter.local'))
        await polls(3)
        for (let i = 0; i < 25; i++) {
          await polls(1)
          expect(poller.status).toMatchObject({
            ok: false,
            msg: expect.stringMatching(/another device.*If you replaced the meter, use its IP address instead$/),
          })
        }
        expect(got).toEqual([])
      })

      it(`a replaced device: what to do is said, and stays (${how})`, async () => {
        const { devices, polls } = device(...setup('switch:0', 'plug.local'))
        await polls(3)
        for (let i = 0; i < 25; i++) {
          await polls(1)
          expect(devices.status()[0]).toMatchObject({
            ok: false,
            msg: expect.stringMatching(/another device.*If you replaced it, remove it here and add it again/),
          })
        }
        expect(devices.list()).toEqual([])
      })
    }
  }

  it('nothing is said about a replacement when no other device answers', async () => {
    const h = home()
    const p = home({ kind: 'switch:0' })
    const m = meter(h)
    const d = device(p)
    await m.polls(3)
    await d.polls(3)
    for (const x of [h, p]) x.at = {}
    await m.polls(3)
    await d.polls(3)
    expect(m.poller.status.msg).toBe('Can\'t reach the Shelly EM at meter.local')
    expect(d.devices.status()[0].msg).toBe('Couldn\'t reach it')
  })

  it('the meter: the wrong one was saved at the first start, and setting the name again finds the right one', async () => {
    const h = home()
    h.at[REAL] = null
    const { poller, got, polls } = meter(h)
    await polls(3)
    expect(new Set(got)).toEqual(new Set([999]))
    h.at[REAL] = 'AA'
    poller.set('', 'auto')
    await polls(2)
    got.length = 0
    poller.set('meter.local', 'auto')
    await polls(3)
    expect(new Set(got)).toEqual(new Set([300]))
  })

  it('a device: the wrong one was saved at the first start, and adding it again finds the right one', async () => {
    const h = home({ kind: 'switch:0' })
    h.at[REAL] = null
    const { devices, polls } = device(h)
    await polls(3)
    expect(devices.list()[0].values.Watts).toBe(999)
    h.at[REAL] = 'AA'
    devices.setHosts([])
    await polls(2)
    devices.setHosts(['plug.local'])
    await polls(3)
    expect(devices.list()[0].values.Watts).toBe(300)
  })

  // the whole plugin, not started: the meter and the device list with the same name
  for (const again of ['meter', 'device']) {
    it(`the ${again} is added again while the other still has the wrong one under the same name: it finds the right one, also after a restart`, async () => {
      const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'ids-'))
      const h = home()
      const start = () => {
        const p = new ShellyHomeEnergyPlatform(fakeLog(), { host: 'same.local' }, fakeApi({
          storage,
          configPath: path.join(storage, 'config.json'),
        }))
        for (const x of [p.em, p.shelly]) {
          x.fetch = h.fetchImpl
          x.WS = null
          x.names.lookup = h.lookup
        }
        p.em.T.down = [0]
        p.em.set('same.local', 'auto')
        p.shelly.setHosts(['same.local'])
        return p
      }
      const polls = async (p, n) => {
        for (let i = 0; i < n; i++) {
          await p.em.poll()
          await p.shelly.pollAll()
          await p.em.names.queue
          await p.shelly.names.queue
        }
      }
      const found = p => ({
        meter: p.em.mac,
        device: p.shelly.idOf('same.local'),
      })

      h.at[REAL] = null
      const p = start()
      await polls(p, 3)
      expect(found(p)).toEqual({ meter: 'BB', device: 'BB' })
      h.at[REAL] = 'AA'
      const put = on => again === 'meter'
        ? p.em.set(on ? 'same.local' : '', 'auto')
        : p.shelly.setHosts(on
            ? ['same.local']
            : [])
      put(false)
      await polls(p, 2)
      put(true)
      await polls(p, 3)
      expect(found(p)[again]).toBe('AA')

      const p2 = start()
      await polls(p2, 3)
      expect(found(p2)[again]).toBe('AA')
    })
  }

  it('a damaged file is started afresh, and addresses are not kept', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ids-')), 'known.json')
    fs.writeFileSync(file, '{oops')
    const ids = new KnownIds({ file })
    expect(ids.get('plug.local')).toBe('')
    for (const host of ['192.168.1.10', '192.168.1.10:8080', '[fd00::1]:80']) ids.set(host, 'AA')
    expect(fs.readFileSync(file, 'utf8')).toBe('{oops')
    ids.set('plug.local:81', 'AA')
    expect(new KnownIds({ file }).get('plug.local:81')).toBe('AA')
  })
})
