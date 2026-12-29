// Names are looked up apart from the requests, so a missing or slow one can't stop the other devices being read.

import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { describe, expect, it, vi } from 'vitest'

import { Engine } from './engine.js'
import { Names } from './names.js'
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
      expect(devices.addressesOf(host)).toHaveLength(2)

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
