// Turns a device's name (shelly-abc.local) into its address, apart from the requests to it. Node looks names up on a small
// shared pool of threads, so a few slow or missing names asked for with every request leave every other request waiting until it
// times out. Here they are looked up one at a time, with no deadline, and the last address found is kept while a name fails.
// A name can stand for several addresses: the one that last answered is used, and the others are tried when it doesn't.

import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP } from 'node:net'

import { isLanHost } from './hosts.js'

const AGAIN = 60e3 // a found address is checked again after this
const RETRY = 15e3 // and a name that didn't resolve, after this
const MOST = 4 // addresses tried for one name

// nothing answered at that address, as opposed to an answer that can't be used
function noAnswer(e) {
  return e?.name === 'TimeoutError' || /fetch failed/.test(e?.message) || /^E(?:CONN|HOST|NET)/.test(e?.cause?.code || e?.code || '')
}

export class Names {
  constructor({ lookup = dnsLookup, again = AGAIN, retry = RETRY } = {}) {
    this.lookup = lookup
    this.again = again
    this.retry = retry
    this.known = new Map() // name -> { address (in use), all, at, failed, outside, waiting }
    this.queue = Promise.resolve()
  }

  // "name:port" -> { host: "address:port" } | { pending: true } | { failed: true, outside }. Never waits.
  // outside: the name was found, but not at an address on the home network
  get(host) {
    const port = /:\d{1,5}$/.exec(host)?.[0] || ''
    const name = host.slice(0, host.length - port.length)
    if (name.startsWith('[') || isIP(name) || isIP(host)) {
      return { host }
    }

    let n = this.known.get(name)
    if (!n) {
      this.known.set(name, (n = {
        address: null,
        all: [],
        at: 0,
        failed: false,
        outside: false,
        waiting: false,
      }))
    }

    if (!n.waiting && Date.now() - n.at >= (n.failed || !n.address
      ? this.retry
      : this.again)) {
      this.ask(name, n)
    }

    if (n.address) {
      return { host: n.address + port, stale: n.failed }
    }

    return n.failed
      ? { failed: true, outside: n.outside }
      : { pending: true }
  }

  ask(name, n) {
    n.waiting = true
    this.queue = this.queue.then(async () => {
      try {
        const found = await this.lookup(name, { all: true })
        // IPv4 first; an IPv6 link-local address can't be used without its network's name, so those are left alone
        const usable = [
          ...found.filter(a => a.family === 4).map(a => a.address),
          ...found.filter(a => a.family === 6 && !/^fe80:/i.test(a.address)).map(a => `[${a.address}]`),
        ]
        const home = [
          ...new Set(usable.filter(isLanHost)),
        ].slice(0, MOST)
        n.failed = !home.length
        n.outside = !home.length && usable.length > 0
        if (home.length) {
          n.all = home
          n.address = home.includes(n.address)
            ? n.address
            : home[0]
        }
      } catch {
        n.failed = true
        n.outside = false
      }
      n.at = Date.now()
      n.waiting = false
    })
  }

  // Runs request("address:port") on the address in use, then on the name's others when nothing answers there, or when another
  // device does (an error with `other`). One of the others is used from then on, but only once it has answered and isIt()
  // has said it is the same device: an old address of this name may be another device's now. Call it only once get() gives a host.
  // The error thrown has `another` when a different device answered at one of the others: it may be a replacement.
  async reach(host, request, isIt = () => true) {
    const at = this.get(host).host
    try {
      return await request(at)
    } catch (e) {
      if (!noAnswer(e) && !e?.other) {
        throw e
      }

      for (const address of this.addresses(host).filter(a => a !== at)) {
        try {
          const answer = await request(address)
          if (await isIt(address, answer)) {
            this.use(host, address)
            return answer
          }
          e.another = true
        } catch (x) {
          e.another ||= !!x?.other
        }
      }
      throw e
    }
  }

  use(host, address) {
    const name = host.replace(/:\d{1,5}$/, '')
    const bare = address.slice(0, address.length - (host.length - name.length))
    const n = this.known.get(name)
    if (n?.all.includes(bare)) {
      n.address = bare
    }
  }

  // the one in use is another device's: the next one is used
  skip(host) {
    const all = this.addresses(host)
    this.use(host, all[(all.indexOf(this.get(host).host) + 1) % all.length])
  }

  // every address a name stands for, or what was given when that is an address or isn't known yet
  addresses(host) {
    const at = this.get(host).host
    if (!at || at === host) {
      return [host]
    }

    const name = host.replace(/:\d{1,5}$/, '')
    return this.known.get(name).all.map(a => a + host.slice(name.length))
  }

  // The hardware id that every address of a name answers with, or '' when one doesn't answer, they differ, or the name isn't
  // found now. This is how a replaced device is told from an old address that has gone to another one.
  async agreed(host, idAt) {
    const at = this.get(host)
    if (!at.host || at.stale) {
      return ''
    }

    const ids = await Promise.all(this.addresses(host).map(a => idAt(a).catch(() => '')))
    return ids.every(x => x === ids[0])
      ? ids[0]
      : ''
  }

  forget(host) {
    this.known.delete(host.replace(/:\d{1,5}$/, ''))
  }
}
