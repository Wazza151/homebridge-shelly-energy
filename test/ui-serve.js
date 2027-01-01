// node test/ui-serve.js <port> [fresh] - the settings page in a browser without Homebridge: runs the real plugin (index.js) on
// stand-ins (Shelly EM, a Gen2 plug, a HomeKit-firmware relay, the Matter controller), the page's real server-side handlers,
// and a stand-in for the Homebridge UI's `homebridge` object in the page. Used by test/ui-test.py. With `fresh`: a new
// install (no block in config.json, plugin not running), used by test/ui-fresh.py.

/* eslint-disable no-console, antfu/no-top-level-await -- a script run by hand for the browser test */
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

import { makeHandlers } from '../lib/homebridge-ui/handlers.js'
import { fakeApi, fakeLog } from './fake-homebridge.js'
import { startFakeEm, startFakeGen1, startFakeGen2, startFakeShelly } from './fake-shelly.js'
import { fakeMeteo } from './fake-sun.js'

// no internet: towns and sunshine are made up
const realFetch = globalThis.fetch
globalThis.fetch = (url, ...rest) => {
  // latitude -33.9 (Sydney) stands for a place whose sunshine is no longer supplied
  if (/archive-api\.open-meteo\.com\/.*latitude=-33\.9/.test(String(url))) {
    return Promise.resolve({ ok: false, status: 404 })
  }
  const made = /open-meteo\.com\//.test(String(url)) && fakeMeteo(url)
  return made
    ? Promise.resolve(made)
    : realFetch(url, ...rest)
}

const HERE = path.dirname(fileURLToPath(import.meta.url))
const port = +(process.argv[2] || 8599)
const { default: plugin } = await import('../lib/index.js')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'he-ui-'))
const cfgPath = path.join(dir, 'config.json')
// files the browser test chooses with "Import a backup file…" (it knows this folder from the port)
const files = path.join(os.tmpdir(), `he-ui-files-${port}`)
fs.rmSync(files, { recursive: true, force: true })
fs.mkdirSync(files)
fs.copyFileSync(path.join(HERE, 'fixtures', 'backup.json'), path.join(files, 'saved.json'))
// a third file: a month of made-up history with a dryer at 6 pm and a time-of-use plan, so Ways to save has something to show
{
  const x = JSON.parse(fs.readFileSync(path.join(HERE, 'fixtures', 'backup.json'), 'utf8'))
  const key = (t) => {
    const d = new Date(t)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  x.sigs.push({
    id: 'testdryer01',
    name: 'Dryer',
    icon: 'dry_cleaning',
    watts: 2200,
    kwh: 40,
    runs: 30,
    stages: [],
  })
  x.settings.tariff = {
    mode: 'tou',
    rate: 0.3,
    periods: [
      {
        name: 'Night',
        from: 21,
        to: 7,
        rate: 0.15,
        days: 'all',
      },
      {
        name: 'Peak',
        from: 17,
        to: 21,
        rate: 0.4,
        days: 'all',
      },
    ],
  }
  x.energy = {}
  // its region's hours, cleaner around midday
  x.settings.clean = { zone: 'NZ', name: 'New Zealand' }
  x.carbon = {}
  for (let i = 1; i <= 30; i++) {
    const h = Array.from({ length: 24 }).fill(0.3)
    const ah = Array.from({ length: 24 }).fill(0)
    ah[18] = 1.5
    x.carbon[key(Date.now() - i * 86400e3)] = Array.from({ length: 24 }, (_, c) => Math.round(200 - 110 * Math.exp(-(((c - 13) / 3) ** 2)) + 60 * Math.exp(-(((c - 18.5) / 2) ** 2))))
    h[18] += 1.5
    x.energy[key(Date.now() - i * 86400e3)] = {
      total: h.reduce((a, b) => a + b, 0),
      apps: { testdryer01: 1.5 },
      other: 7.2,
      peak: 2500,
      peakT: 0,
      h,
      ah: { testdryer01: ah },
      oh: Array.from({ length: 24 }).fill(0.3),
      base: 250,
    }
  }
  fs.writeFileSync(path.join(files, 'month.json'), JSON.stringify(x))
  // eighty days of it, cheaper in the last month, with an oven on beside the dryer some evenings and a freezer; and the power
  // company's own file for the last three weeks, half-hourly, in New Zealand's standard form (for ui-costs.py)
  const long = JSON.parse(JSON.stringify(x))
  long.sigs.push({
    id: 'testoven0001',
    name: 'Oven',
    icon: 'oven',
    watts: 2400,
    kwh: 20,
    runs: 20,
    stages: [],
  })
  const p2 = n => String(n).padStart(2, '0')
  const rows = ['HDR,ICPCONS,1.4,PWRCO,PWRC,CUST,01/01/2026,REQ1,1,01/01/2026,01/01/2026']
  for (let i = 1; i <= 80; i++) {
    const t = new Date()
    t.setHours(12, 0, 0, 0)
    t.setDate(t.getDate() - i)
    const h = Array.from({ length: 24 }).fill(i > 30
      ? 0.4
      : 0.3)
    const none = () => Array.from({ length: 24 }).fill(0)
    const dry = none()
    dry[18] = 1.5 + (i % 3) * 0.1
    const oven = none()
    oven[18] = i % 3
      ? 0
      : 1.2
    const oh = [...h]
    h[18] += dry[18] + oven[18]
    const total = h.reduce((a, b) => a + b, 0)
    long.energy[key(t.getTime())] = {
      total,
      apps: { testdryer01: dry[18], testoven0001: oven[18] },
      other: total - dry[18] - oven[18],
      peak: 2500,
      peakT: 0,
      h,
      ah: { testdryer01: dry, testoven0001: oven },
      oh,
      base: 250,
    }
    if (i <= 21) {
      const at = (n, sec) => {
        const x = new Date(t.getFullYear(), t.getMonth(), t.getDate(), 0, n * 30, sec)
        return `${p2(x.getDate())}/${p2(x.getMonth() + 1)}/${x.getFullYear()} ${p2(x.getHours())}:${p2(x.getMinutes())}:${p2(x.getSeconds())}`
      }
      for (let n = 0; n < 48; n++) {
        const v = h[n >> 1] / 2 + (n >= 34 && n < 40
          ? 0.2
          : 0)
        rows.push(`DET,,0000000000XX000,000,,M1,X,UN,24,${at(n, 1)},${at(n + 1, 0)},RD,${v.toFixed(2)},`)
      }
    }
  }
  fs.writeFileSync(path.join(files, 'long.json'), JSON.stringify(long))
  fs.writeFileSync(path.join(files, 'usage.csv'), rows.join('\r\n'))
  fs.writeFileSync(path.join(files, 'other.csv'), `Name,A PERSON\nWhen,Reading,Used\n${[1, 2, 3].map(n => `${p2(n)}/04/2026,${900 + n},${5 + n}`).join('\n')}\n`)
}
let config = [
  {
    platform: 'ShellyHomeEnergy',
    name: 'Shelly Home Energy',
    host: `127.0.0.1:${port + 1}`,
    channel: 'em1:0',
    webPort: port + 5,
    _bridge: {
      username: '0E:00:00:00:00:02',
      port: 51998,
      matter: { port: 5542 },
    },
  },
]
fs.writeFileSync(
  cfgPath,
  JSON.stringify({
    bridge: { name: 'Test' },
    platforms: config,
  }),
)
// Electricity Maps, pretended: no test asks the real one. The key "wrong-key-0000" is refused
{
  const real = globalThis.fetch
  globalThis.fetch = (url, o) => {
    if (!String(url).startsWith('https://api.electricitymaps.com/')) {
      return real(url, o)
    }
    if (String(url).endsWith('/zones')) {
      return Promise.resolve(Response.json({
        'NZ': { zoneName: 'New Zealand' },
        'AU-NSW': { zoneName: 'New South Wales', countryName: 'Australia' },
      }))
    }
    return Promise.resolve(o.headers['auth-token'] === 'wrong-key-0000'
      ? Response.json({ status: 'error', code: 'api_key_not_found' }, { status: 401 })
      : Response.json({
          status: 'ok',
          data: { carbonIntensity: 84, fossilFuelPercentage: 12 },
        }))
  }
}
const em = startFakeEm(port + 1)
const plug = startFakeGen2(port + 2, { name: 'Dryer' })
const relay = startFakeShelly(port + 3, { name: 'Garage heater' })
// Find Shellys looks at these instead of this computer's network: the two above (added during the test), a Gen1 relay not added
// yet, a Shelly with a password, and the meter (not a Shelly by /shelly here, so it isn't listed)
startFakeGen1(port + 6, { type: 'SHSW-PM', name: 'Workshop' })
startFakeGen2(port + 7, { password: true, id: 'shellyplus1-locked' })
// a device whose name is HTML: must show as text, never run
startFakeGen1(port + 8, { type: 'SHSW-1', name: '<img src=x onerror="window.__pwned=1">Evil', mac: 'A1B2C3D4E5F7' })
const scanHosts = [1, 2, 3, 6, 7, 8].map(n => `127.0.0.1:${port + n}`)
let held = false // /meter sets the clamps by hand
// the house: 300 W, a 1.2 kW load on for 20 s every 70 s, so steps to name appear quickly
let k = 0
setInterval(() => {
  k = (k + 1) % 70
  if (held) {
    return
  }
  em.st.w = 300 + (k < 20
    ? 1200
    : 0) + (relay.st.state ? 1500 : 0) + (plug.st.on[0] ? plug.st.w[0] : 0)
}, 1000)
setInterval(() => {
  relay.st.state = !relay.st.state
}, 45000)
// a made-up yesterday and today so far, minute by minute (always-on, a fridge cycling, a kettle, evening cooking), for the
// power graph on Today
{
  const mins = []
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  const y0 = d.getTime() - 86400e3
  const end = Math.floor(Date.now() / 60e3) * 60e3 - 60e3
  for (let t = y0; t <= end; t += 60e3) {
    const m = Math.floor((t - y0) / 60e3) % 1440
    const h = m / 60
    const day = t < y0 + 86400e3
      ? 0
      : 1
    let w = 260 + (m % 40 < 15
      ? 120
      : 0) // always on, and the fridge
    if ((m >= 420 && m < 424) || (m >= 1110 && m < 1113 + day)) {
      w += 2000 // kettle, morning and evening
    }
    if (h >= 17.5 && h < 19 + day * 0.25) {
      w += 1800 + (m % 7 < 3
        ? 900
        : 0) // cooking
    }
    if (h >= 19 && h < 23) {
      w += 350 // lights and TV
    }
    mins.push([
      t,
      Math.round(w + (Math.sin(m) + 1) * 15),
    ])
  }
  fs.mkdirSync(path.join(dir, 'home-energy'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'home-energy', 'state.json'), JSON.stringify({ format: 'home-energy-1', minutes: mins }))
}
// "fresh": a new install, as Homebridge leaves it: no block in config.json, so the plugin isn't running
const fresh = process.argv[3] === 'fresh'
if (fresh) {
  config = []
}
const api = fakeApi({ storage: dir, configPath: cfgPath })
api.matter.deviceTypes.ElectricalMeter = 'ElectricalMeter' // Homebridge 2.5: the whole-home meter
// who has added the plugin's bridge, as Homebridge records it. /pairing?matter=4937&homekit=1 changes it (4937 is Apple Home)
function pairing(matter, homekit) {
  const put = (file, o) => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(o))
  }
  put(path.join(dir, 'matter', '0E0000000002', 'commissioning.json'), {
    commissioned: !!matter,
    fabrics: matter
      ? [
          { rootVendorId: matter },
        ]
      : [],
  })
  put(path.join(dir, 'persist', 'AccessoryInfo.0E0000000002.json'), {
    pairedClients: homekit
      ? { home: 'key' }
      : {},
  })
}
pairing(4937, true)
const log = fakeLog()
let platform = null
if (!fresh) {
  plugin(api)
  platform = new api.Platform(log, config[0], api)
  platform.matterDevices.worker = path.join(HERE, 'fake-matter-worker.js')
  platform.scanAddresses = () => ({
    networks: ['test'],
    hosts: scanHosts,
  })
  api.emit('didFinishLaunching')
}
const H = makeHandlers(dir)
const page = fs.readFileSync(path.join(HERE, '..', 'lib', 'homebridge-ui', 'public', 'index.html'), 'utf8')
const stub = `<script>
window.homebridge = {
  async request(route, payload) { const r = await fetch('/hb', { method: 'POST', body: JSON.stringify({ route, payload }) }); const j = await r.json(); if (j.error) throw new Error(j.error); return j.result; },
  toast: { success: (m, t) => window.__toasts.push(['ok', m]), error: (m, t) => window.__toasts.push(['error', m]) },
  showSpinner() {}, hideSpinner() {},
  disableSaveButton() { window.__save = false }, enableSaveButton() { window.__save = true },
  async getPluginConfig() { return (await fetch('/config')).json(); },
  async updatePluginConfig(c) { await fetch('/config', { method: 'POST', body: JSON.stringify(c) }); return c; },
  async savePluginConfig() {},
};
window.__toasts = [];
</script>`
http
  .createServer((req, res) => {
    const body = () =>
      new Promise((r) => {
        let b = ''
        req.on('data', c => (b += c))
        req.on('end', () => r(b))
      })
    const json = (o, code = 200) => {
      res.writeHead(code, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(o))
    }
    if (req.url.startsWith('/pairing?')) {
      const q = new URL(req.url, 'http://x').searchParams
      pairing(+q.get('matter'), q.get('homekit') === '1')
      return json({})
    }
    // /meter?w=-2100&w2=3200&bat=1500: what the two clamps read from now on, and a battery's watts, which nothing measures yet
    if (req.url.startsWith('/meter?')) {
      const q = new URL(req.url, 'http://x').searchParams
      held = true
      em.st.w = +q.get('w')
      em.st.w2 = +(q.get('w2') || 0)
      platform.engine.batNow = q.has('bat')
        ? +q.get('bat')
        : null
      return json({})
    }
    // like the Homebridge UI: the page runs in a sandboxed frame without allow-modals or allow-downloads, so confirm(), prompt() and downloads are blocked
    if (req.url === '/app.js' || req.url === '/style.css') {
      res.writeHead(200, {
        'Content-Type': req.url === '/app.js'
          ? 'text/javascript'
          : 'text/css',
      })
      return res.end(fs.readFileSync(path.join(HERE, '..', 'lib', 'homebridge-ui', 'public', req.url.slice(1))))
    }
    if (req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html' })
      return res.end(
        '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body style="margin:0"><iframe id="ui" src="/inner" sandbox="allow-scripts allow-same-origin allow-forms allow-popups" style="border:0;width:100%;height:100vh"></iframe></body></html>',
      )
    }
    if (req.url === '/inner') {
      res.writeHead(200, { 'Content-Type': 'text/html' })
      return res.end(
        `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${stub}</head><body style="font-family:sans-serif;max-width:1000px;margin:1rem auto">${page}</body></html>`,
      )
    }
    if (req.url === '/hb') {
      return body().then(async (b) => {
        const { route, payload } = JSON.parse(b)
        try {
          json({ result: await H[route](payload) })
        } catch (e) {
          json({ error: e.message })
        }
      })
    }
    if (req.url === '/config' && req.method === 'GET') {
      return json(config)
    }
    if (req.url === '/config') {
      return body().then((b) => {
        config = JSON.parse(b)
        json(true)
      })
    }
    if (req.url === '/log') {
      return json(log.lines)
    }
    if (req.url === '/favicon.ico') {
      res.writeHead(204)
      return res.end()
    }
    res.writeHead(404)
    res.end()
  })
  .listen(port, '127.0.0.1', () =>
    console.log(
      `settings page on http://127.0.0.1:${port}/ (Shelly plug at 127.0.0.1:${port + 2}, relay at 127.0.0.1:${port + 3})`,
    ))
process.on('SIGTERM', () => {
  api.emit('shutdown')
  process.exit(0)
})
