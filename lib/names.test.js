// Names are looked up apart from the requests, so a missing or slow one can't stop the other devices being read.

import { describe, expect, it, vi } from 'vitest'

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
