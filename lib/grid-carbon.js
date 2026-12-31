// How clean the grid is right now, from Electricity Maps (https://www.electricitymaps.com). Off unless switched on, with the user's own
// free key: it's for personal, non-commercial use, gives one region, and the hour we're in only (no history, no forecast). All that's
// sent is the region and that key. What the hours ahead may be is worked out here, from the hours seen (lib/clean.js).
const ZONES = 'https://api.electricitymaps.com/v3/zones'
const NOW = 'https://api.electricitymaps.com/v5/home-assistant'
const EVERY = 20 * 60e3 // ms: a new figure comes about once an hour, and a free key allows 50 requests an hour
const RETRY = 10 * 60e3
const RETRY_KEY = 6 * 3600e3 // a key or region it refuses won't work a few minutes later
const RETRY_BUSY = 3600e3
const MAX_BYTES = 200_000

/** What went wrong, in words, and how long to wait before asking again. */
function refused(status, code) {
  if (status === 429) {
    return ['the key has used up its requests for now', RETRY_BUSY]
  }
  if (code === 'zone_not_found' || code === 'invalid_location' || status === 404) {
    return ['it doesn\'t know that region', RETRY_KEY]
  }
  if (code === 'location_not_covered') {
    return ['it has no figures for that region', RETRY_KEY]
  }
  if (code === 'not_licensed' || status === 403) {
    return ['the key isn\'t for that region. A free key covers one: choose the one shown beside your key', RETRY_KEY]
  }
  if (status === 401) {
    return ['it didn\'t accept the key', RETRY_KEY]
  }
  return [`it answered ${status}`, RETRY]
}

export class GridCarbon {
  constructor({ fetcher = (...a) => fetch(...a) } = {}) {
    this.fetcher = fetcher
    this.zones = null
    this.reset()
  }

  /** Ask at the next look, whatever happened before (the settings changed). */
  reset() {
    this.next = 0
    this.error = null
    this.at = null // when it last answered
  }

  async get(url, headers = {}) {
    const res = await this.fetcher(url, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    }).catch(() => {
      throw new Error('Electricity Maps couldn\'t be reached. Check that the Homebridge computer is on the internet, then try again.')
    })
    const text = await res.text()
    if (text.length > MAX_BYTES) {
      throw new Error('the answer was too large')
    }
    let d = null
    try {
      d = JSON.parse(text)
    } catch {}
    return { ok: res.ok, status: res.status, d }
  }

  /** Regions whose name or code matches, for the user to choose from: [{ zone, name }]. */
  async find(words) {
    const q = String(words ?? '').trim().toLowerCase().slice(0, 60)
    if (q.length < 2) {
      throw new Error('Type at least two letters of your country or region.')
    }
    if (!this.zones) {
      const { ok, status, d } = await this.get(ZONES)
      if (!ok || !d || typeof d !== 'object') {
        throw new Error(`Electricity Maps couldn't be asked for its regions (it answered ${status}).`)
      }
      this.zones = Object.entries(d)
        .filter(([k, v]) => /^[A-Z][\w-]{1,30}$/i.test(k) && typeof v?.zoneName === 'string')
        .map(([zone, v]) => ({
          zone,
          name: (v.countryName && v.countryName !== v.zoneName
            ? `${v.zoneName}, ${v.countryName}`
            : v.zoneName).slice(0, 80),
        }))
    }
    const hit = z => z.zone.toLowerCase() === q
      ? 0
      : z.name.toLowerCase().startsWith(q)
        ? 1
        : 2
    return this.zones
      .filter(z => z.zone.toLowerCase() === q || z.zone.toLowerCase().startsWith(`${q}-`) || z.name.toLowerCase().includes(q))
      .sort((a, b) => hit(a) - hit(b) || a.name.localeCompare(b.name))
      .slice(0, 40)
  }

  /** The grid now: { g: grams of CO2 per kWh, fossil: % } when a new answer came, null when it isn't time or there was none. */
  async read({ zone, key }, now = Date.now()) {
    if (now < this.next || this.asking) {
      return null
    }
    this.asking = true
    const asked = this.next = now + RETRY
    // settings changed while it was asked: the answer is for the old ones
    const old = () => this.next !== asked
    try {
      const { ok, status, d } = await this.get(`${NOW}?${new URLSearchParams({ zone })}`, { 'auth-token': key })
      if (old()) {
        return null
      }
      if (!ok) {
        const [why, wait] = refused(status, d?.code)
        this.error = why
        this.next = now + wait
        return null
      }
      const g = d?.data?.carbonIntensity
      if (d?.status !== 'ok' || !Number.isFinite(g) || g < 0 || g > 3000) {
        this.error = 'it has no figure for that region just now'
        return null
      }
      const fossil = d.data.fossilFuelPercentage
      this.error = null
      this.at = now
      this.next = now + EVERY
      return {
        g: Math.round(g),
        fossil: Number.isFinite(fossil) && fossil >= 0 && fossil <= 100
          ? Math.round(fossil)
          : null,
      }
    } catch {
      if (!old()) {
        this.error = 'it couldn\'t be reached' // never the message itself, which could carry what was asked
      }
      return null
    } finally {
      this.asking = false
    }
  }
}
