// Which Shelly each name is (its hardware id), kept over a restart: a name can also lead to another Shelly, and if the right one
// is down as Homebridge starts, only this tells them apart. Names only: an address is taken as given. Not part of a backup.
import fs from 'node:fs'
import { isIP } from 'node:net'

const nameOf = host => String(host).replace(/:\d{1,5}$/, '')
const isAddress = host => String(host).startsWith('[') || !!isIP(String(host)) || !!isIP(nameOf(host))

export class KnownIds {
  constructor({ file = null, log = null } = {}) {
    this.file = file
    this.log = log
    this.ids = new Map()
    try {
      const saved = file
        ? JSON.parse(fs.readFileSync(file, 'utf8'))
        : {}
      for (const [host, id] of Object.entries(saved || {})) {
        if (typeof id === 'string' && id) {
          this.ids.set(host, id)
        }
      }
    } catch {} // none yet, or damaged: learned again
  }

  get(host) {
    return this.ids.get(host) || ''
  }

  set(host, id) {
    if (!host || !id || isAddress(host) || this.ids.get(host) === id) {
      return
    }

    this.ids.set(host, id)
    this.save()
  }

  delete(host) {
    if (this.ids.delete(host)) {
      this.save()
    }
  }

  save() {
    if (!this.file) {
      return
    }

    try {
      const tmp = `${this.file}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.ids)), { mode: 0o600 })
      fs.renameSync(tmp, this.file)
    } catch (e) {
      this.log?.debug?.(`Couldn't save which Shelly each name is: ${e.message}`)
    }
  }
}
