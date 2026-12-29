// Turns a device's name (shelly-abc.local) into its address, apart from the requests to it. Node looks names up on a small
// shared pool of threads, so a few slow or missing names asked for with every request leave every other request waiting until it
// times out. Here they are looked up one at a time, with no deadline, and the last address found is kept while a name fails.

import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP } from 'node:net'

import { isLanHost } from './hosts.js'

const AGAIN = 60e3 // a found address is checked again after this
const RETRY = 15e3 // and a name that didn't resolve, after this

export class Names {
  constructor({ lookup = dnsLookup, again = AGAIN, retry = RETRY } = {}) {
    this.lookup = lookup
    this.again = again
    this.retry = retry
    this.known = new Map() // name -> { address, at, failed, waiting }
    this.queue = Promise.resolve()
  }

  // "name:port" -> { host: "address:port" } | { pending: true } | { failed: true }. Never waits.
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
        at: 0,
        failed: false,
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
      ? { failed: true }
      : { pending: true }
  }

  ask(name, n) {
    n.waiting = true
    this.queue = this.queue.then(async () => {
      try {
        const all = await this.lookup(name, { all: true })
        // IPv4 first; an IPv6 link-local address can't be used without its network's name, so those are left alone
        const found = all.find(a => a.family === 4) || all.find(a => !/^fe80:/i.test(a.address))
        const address = found && (found.family === 6
          ? `[${found.address}]`
          : found.address)
        if (!address || !isLanHost(address)) {
          throw new Error('no home-network address')
        }

        n.address = address
        n.failed = false
      } catch {
        n.failed = true
      }
      n.at = Date.now()
      n.waiting = false
    })
  }

  forget(host) {
    this.known.delete(host.replace(/:\d{1,5}$/, ''))
  }
}
