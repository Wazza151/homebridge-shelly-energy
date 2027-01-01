// The plugin's own web page (https://<this computer>:8591/): the same page as in the Homebridge UI, in a full browser window.
// Only for the home network: requests from other addresses, or naming a host that isn't a home-network name, are refused
// (the second stops a website you visit from reaching this page through your browser). Encrypted (lib/web-tls.js): an
// http:// address on the same port is only sent on to https://. Everything but the page itself
// needs a PIN, set on the plugin's settings page in the Homebridge UI. The page can't change the PIN or the web settings.

import { Buffer } from 'node:buffer'
import fs from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

import { ACTIONS, makeHandlers } from './homebridge-ui/handlers.js'
import { isLanHost } from './hosts.js'
import { endSession, newSession, pinOk, SESSION_DAYS, sessionOk, viewOnly } from './web-auth.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PAGE = path.join(HERE, 'homebridge-ui', 'public', 'index.html')
const STYLE = path.join(HERE, 'homebridge-ui', 'public', 'style.css')
const SCRIPT = path.join(HERE, 'homebridge-ui', 'public', 'app.js')
const MAX_BODY = 2 * 1024 * 1024 // files arrive in 256 KB pieces
const COOKIE = 'he_session'
const FAILS = 5
const LOCK_MS = 10 * 60e3 // wrong PINs from one address before it has to wait
const ALL_FAILS = 30 // wrong PINs from all addresses together in 10 minutes before sign-in pauses for everyone
const READ_ONLY = new Set([
  'view',
  'summary',
  'report',
  'forecast',
  'bills',
  'usage',
  'outcomes',
  'trial',
  'solarPlan',
]) // all a view-only web page may do
const WEB_ACTIONS = new Set([...ACTIONS].filter(a => !a.startsWith('web')))

const VIEW_ONLY = 'The web page is view-only. Change things on the plugin\'s settings page in the Homebridge UI.'
const remoteOf = req => String(req.socket.remoteAddress || '').replace(/^::ffff:/, '')
function hostOf(req) {
  return String(req.headers.host || '')
    .replace(/:\d{1,5}$/, '')
    .replace(/^\[|\]$/g, '')
    .toLowerCase()
}
function cookieOf(req) {
  const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([0-9a-f]{64})`).exec(req.headers.cookie || '')
  return m ? m[1] : null
}

// The settings page's stand-in for the Homebridge UI (see wrap() below), served as /web-shim.js: with no script written
// into the page, the page's rules allow only this server's own scripts
const SHIM = `(() => {
  // Homebridge's "auto" lighting: light or dark as the device is set, and it follows a change
  const B = document.body;
  if (B.dataset.mode === 'auto') {
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const look = () => { B.className = dark.matches ? 'dark-mode config-ui-x-dark-mode-' + B.dataset.theme : 'config-ui-x-' + B.dataset.theme; };
    dark.addEventListener('change', look); look();
  }
  const post = async (url, body) => { const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Home-Energy': '1' }, credentials: 'same-origin', body: JSON.stringify(body || {}) });
    let j = null; try { j = await r.json(); } catch {} return { status: r.status, j }; };
  const toast = (m, cls) => { const d = document.createElement('div'); if (cls) d.className = cls; d.textContent = m; document.getElementById('he-toasts').appendChild(d); setTimeout(() => d.remove(), 4500); };
  const login = msg => { document.getElementById('he-login').style.display = 'block'; const p = document.getElementById('he-page'); if (p) p.style.display = 'none'; if (msg) document.getElementById('he-login-msg').textContent = msg; setTimeout(() => document.getElementById('he-pin').focus(), 50); };
  window.homebridge = {
    web: true,
    async request(route, payload) {
      const { status, j } = await post('/api/hb', { route, payload });
      if (status === 401) { login(); throw new Error('Sign in with your PIN.'); }
      if (status !== 200 || !j) throw new Error(j?.error || 'The plugin didn\\'t answer (HTTP ' + status + ').');
      if (j.error) throw new Error(j.error);
      return j.result;
    },
    toast: { success: (m) => toast(m), error: (m) => toast(m, 'e') },
    showSpinner() { document.body.style.cursor = 'progress'; }, hideSpinner() { document.body.style.cursor = ''; },
  };
  const go = async () => { const { status, j } = await post('/api/login', { pin: document.getElementById('he-pin').value });
    if (status === 200) location.reload(); else document.getElementById('he-login-err').textContent = j?.error || 'Sign-in failed.'; };
  document.getElementById('he-go').onclick = go;
  document.getElementById('he-pin').addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  document.getElementById('he-signout').onclick = async () => { await post('/api/logout'); location.reload(); };
  post('/api/session').then(({ j }) => { if (!j) return;
    if (!j.pinSet) login('No PIN has been set yet. Set one on the plugin\\'s settings page in the Homebridge UI (Settings → Web page), then reload.');
    else if (!j.signedIn) login(); else document.getElementById('he-signout').style.display = ''; });
})();
`

export function startWeb({ port, engine, actions, storagePath, configPath, tls, log, onSaveNeeded = () => {} }) {
  const handlers = makeHandlers(
    storagePath,
    (_dir, action, args) => {
      if (!WEB_ACTIONS.has(action) && action !== 'exportData' && action !== 'readingsCsv' && action !== 'importFile' && action !== 'usageSave' && action !== 'recRead') {
        throw new Error('Not allowed from the web page.')
      }
      if (viewOnly(engine.settings.web) && !READ_ONLY.has(action)) {
        throw new Error(VIEW_ONLY)
      }
      // switching Advanced off would switch this page off: the Homebridge UI only, like the other web page settings
      if (action === 'setSettings' && args?.features && 'advanced' in args.features) {
        throw new Error('Not allowed from the web page.')
      }
      return actions[action](args || {})
    },
    WEB_ACTIONS,
  )
  const fails = new Map() // address -> { n, until }
  let allFails = [] // when each wrong PIN came, from any address (the last 10 minutes)
  let page = null
  const html = () => (wrap((page ??= fs.readFileSync(PAGE, 'utf8')), uiLook(configPath))) // the look is read each time, so a change shows on reload
  // the page's own files, which never change while this runs: read once, and packed once for browsers that take them packed
  const files = new Map()
  const file = (f) => {
    if (!files.has(f)) {
      const text = f === SHIM
        ? SHIM
        : fs.readFileSync(f)
      files.set(f, {
        text,
        gz: gzipSync(text),
      })
    }
    return files.get(f)
  }
  const web = () => engine.settings.web

  const secure = https.createServer({ key: tls.key, cert: tls.cert, minVersion: 'TLSv1.2' }, async (req, res) => {
    const send = (code, body, type = 'application/json', extra = {}) => {
      const s = typeof body === 'string' || Buffer.isBuffer(body)
        ? body
        : JSON.stringify(body ?? null)
      res.writeHead(code, {
        'Content-Type': type,
        'Content-Length': Buffer.byteLength(s),
        'Cache-Control': 'no-store',
        'X-Frame-Options': 'DENY',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy':
          'default-src \'self\'; script-src \'self\'; style-src \'self\' \'unsafe-inline\'; img-src \'self\' data: blob:; connect-src \'self\'; frame-ancestors \'none\'; base-uri \'none\'; form-action \'none\'',
        ...extra,
      })
      res.end(s)
    }
    const sendFile = (f, type) => {
      const { text, gz } = file(f)
      const packed = /\bgzip\b/.test(req.headers['accept-encoding'] || '')
      send(200, packed ? gz : text, type, {
        Vary: 'Accept-Encoding',
        ...(packed
          ? { 'Content-Encoding': 'gzip' }
          : {}),
      })
    }
    try {
      if (!isLanHost(remoteOf(req))) {
        return send(403, 'Only for devices on your home network.', 'text/plain')
      }

      if (!isLanHost(hostOf(req))) {
        return send(
          403,
          'Open this page with the Homebridge computer\'s address on your home network (its IP address or .local name).',
          'text/plain',
        )
      }

      if (!web().on) {
        return send(404, 'The web page is switched off on the plugin\'s settings page.', 'text/plain')
      }

      const url = String(req.url || '/').replace(/\?.*$/, '')
      if (req.method === 'GET' && (url === '/' || url === '/index.html')) {
        return send(200, html(), 'text/html; charset=utf-8')
      }

      if (req.method === 'GET' && url === '/style.css') {
        return sendFile(STYLE, 'text/css; charset=utf-8')
      }

      if (req.method === 'GET' && url === '/web-shim.js') {
        return sendFile(SHIM, 'text/javascript; charset=utf-8')
      }

      if (req.method === 'GET' && url === '/app.js') {
        return sendFile(SCRIPT, 'text/javascript; charset=utf-8')
      }

      if (req.method === 'GET' && url === '/favicon.ico') {
        res.writeHead(204)
        return res.end()
      }
      if (req.method !== 'POST' || !url.startsWith('/api/')) {
        return send(404, { error: 'Not found' })
      }

      // a request from this page only: its own header, and if the browser says where it came from, from this same address
      if (req.headers['x-home-energy'] !== '1') {
        return send(403, { error: 'Not allowed' })
      }

      const origin = req.headers.origin
      if (origin) {
        let o
        try {
          const u = new URL(origin)
          if (u.protocol === 'https:') {
            o = u.host.toLowerCase()
          }
        } catch {}
        if (o !== String(req.headers.host || '').toLowerCase()) {
          return send(403, { error: 'Not allowed' })
        }
      }
      // signed in before anything larger than a sign-in is read
      const ip = remoteOf(req)
      const session = sessionOk(web(), cookieOf(req))
      const open = url === '/api/session' || url === '/api/login'
      if (!open && !session) {
        req.resume()
        return send(401, { error: 'Sign in with your PIN.' })
      }
      const body = await readBody(req, open ? 4096 : MAX_BODY)
      if (url === '/api/session') {
        return send(200, { pinSet: !!web().pin, signedIn: !!session })
      }

      if (url === '/api/login') {
        const f = fails.get(ip)
        if (f && f.until > Date.now()) {
          return send(429, {
            error: `Too many wrong PINs. Try again in ${Math.ceil((f.until - Date.now()) / 60000)} min.`,
          })
        }

        allFails = allFails.filter(t => Date.now() - t < LOCK_MS)
        if (allFails.length >= ALL_FAILS) {
          return send(429, { error: 'Too many wrong PINs on this network. Signing in is paused for a few minutes.' })
        }

        if (!web().pin) {
          return send(403, {
            error:
              'No PIN has been set yet. Set one on the plugin\'s settings page in the Homebridge UI: Settings → Web page.',
          })
        }

        // wrong PINs count for 10 minutes from the first; after a lock-out has passed, counting starts again. Counted before the
        // check, and taken back if it was right: many sent at once would all be let in before the first had been counted
        const at = Date.now()
        const fresh = !f || (f.until && f.until <= at) || at - f.first > LOCK_MS
        const n = (fresh ? 0 : f.n) + 1
        fails.set(ip, {
          n,
          first: fresh
            ? at
            : f.first,
          until: n >= FAILS
            ? at + LOCK_MS
            : 0,
        })
        allFails.push(at)
        if (!(await pinOk(web(), String(body?.pin ?? '')))) {
          if (allFails.length === ALL_FAILS) {
            log.warn(
              `Web page: ${ALL_FAILS} wrong PINs in 10 minutes from this network; signing in is paused for everyone for a while.`,
            )
          }
          // keep the list small without ever forgetting an address that has to wait
          if (fails.size > 1000) {
            for (const [k, v] of fails) {
              if (!(v.until > Date.now())) {
                fails.delete(k)
              }
              if (fails.size <= 500) {
                break
              }
            }
          }
          if (n >= FAILS) {
            log.warn(`Web page: ${FAILS} wrong PINs from ${ip}; that address has to wait 10 minutes.`)
          }
          return send(401, { error: 'That PIN isn\'t right.' })
        }
        fails.delete(ip)
        allFails.splice(allFails.indexOf(at), 1)
        const raw = newSession(web())
        onSaveNeeded()
        log.info(`Web page: a browser at ${ip} signed in.`)
        return send(200, { ok: true }, 'application/json', { 'Set-Cookie': `${COOKIE}=${raw}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${SESSION_DAYS * 86400}` })
      }
      if (!session) {
        return send(401, { error: 'Sign in with your PIN.' })
      }

      if (Date.now() - session.seen > 3600e3) {
        session.seen = Date.now()
        onSaveNeeded()
      }
      if (url === '/api/logout') {
        endSession(web(), cookieOf(req))
        onSaveNeeded()
        return send(200, { ok: true }, 'application/json', { 'Set-Cookie': `${COOKIE}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0` })
      }
      if (url === '/api/hb') {
        // own routes only: not 'constructor', 'toString' and the rest every object has
        const fn = Object.hasOwn(handlers, String(body?.route))
          ? handlers[body.route]
          : undefined
        if (typeof fn !== 'function') {
          return send(404, { error: 'Not found' })
        }

        // view-only: not even the first pieces of a file are taken in
        if (viewOnly(web()) && String(body?.route).startsWith('/upload/')) {
          return send(200, { error: VIEW_ONLY })
        }

        try {
          return send(200, { result: await fn(body.payload || {}) })
        } catch (e) {
          return send(200, {
            error: String(e.message || e).slice(0, 600),
          })
        }
      }
      return send(404, { error: 'Not found' })
    } catch (e) {
      // too large: answer, then close the connection rather than read the rest
      if (e.status === 413) {
        res.setHeader('Connection', 'close')
        res.on('finish', () => req.socket.destroy())
      }
      if (!res.headersSent) {
        send(e.status || 400, {
          error: e.status === 413
            ? 'Too large'
            : 'Bad request',
        })
      }
    }
  })
  // plain http on this port: nothing is read or served, only "it's at https://". The PIN is never asked for unencrypted.
  const plain = http.createServer((req, res) => {
    const host = String(req.headers.host || '')
    if (!isLanHost(remoteOf(req)) || !isLanHost(hostOf(req)) || !/^[\w.\-:[\]]+$/.test(host) || !['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(403, { Connection: 'close' })
      return res.end()
    }
    res.writeHead(301, { 'Location': `https://${host}/`, 'Cache-Control': 'no-store', 'Connection': 'close' })
    res.end()
  })
  // one port for both: a TLS connection begins with byte 22, which no http request does
  const open = new Set()
  const server = net.createServer((sock) => {
    open.add(sock)
    sock.on('close', () => open.delete(sock))
    sock.on('error', () => {})
    const idle = () => sock.destroy()
    sock.setTimeout(10e3, idle) // nothing sent: closed
    sock.once('data', (first) => {
      sock.setTimeout(0)
      sock.off('timeout', idle)
      sock.pause()
      sock.unshift(first)
      ;(first[0] === 22
        ? secure
        : plain).emit('connection', sock)
      process.nextTick(() => sock.resume())
    })
  })
  // a slow or idle caller can't hold the page's connections open (the two http servers don't listen themselves, so they
  // are told when the port does: that starts their checking of these time limits)
  server.maxConnections = 64
  for (const s of [secure, plain]) {
    s.headersTimeout = 20e3
    s.requestTimeout = 60e3
    s.on('clientError', (_e, sock) => sock.destroy())
  }
  secure.on('tlsClientError', (_e, sock) => sock.destroy())
  server.on('listening', () => {
    secure.emit('listening')
    plain.emit('listening')
  })
  server.on('error', e =>
    log.warn(
      e.code === 'EADDRINUSE'
        ? `The web page couldn't start: port ${port} is in use. Pick another "webPort" in the plugin's config, or switch the page off.`
        : `The web page couldn't start: ${e.message}`,
    ))
  server.listen(port, () =>
    log.info(`Web page on port ${port} (https, home network only, ${viewOnly(web())
      ? 'view only'
      : 'changes allowed'}).`))
  return {
    page: secure,
    close: () => {
      try {
        server.close()
        secure.close()
        plain.close()
        for (const s of open) s.destroy()
      } catch {}
    },
    server,
  }
}

function readBody(req, max = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    const onData = (c) => {
      size += c.length
      if (size > max) {
        req.off('data', onData)
        req.pause()
        reject(Object.assign(new Error('too large'), { status: 413 }))
      } else {
        chunks.push(c)
      }
    }
    req.on('data', onData)
    req.on('end', () => {
      try {
        resolve(chunks.length
          ? JSON.parse(Buffer.concat(chunks).toString('utf8'))
          : {})
      } catch {
        reject(new Error('bad json'))
      }
    })
    req.on('error', reject)
  })
}

// The settings page is written for the Homebridge UI, which provides `homebridge` (requests, toasts) and Bootstrap's look.
// the colour and light/dark choice made in the Homebridge UI (its settings in config.json), so this page matches it; the UI's
// own defaults if there are none
function uiLook(configPath) {
  let ui
  try {
    ui = (JSON.parse(fs.readFileSync(configPath, 'utf8')).platforms || []).find(p => p.platform === 'config')
  } catch {}
  return {
    theme: typeof ui?.theme === 'string' && /^[a-z-]{1,20}$/.test(ui.theme)
      ? ui.theme
      : 'deep-purple',
    mode: ['light', 'dark'].includes(ui?.lightingMode)
      ? ui.lightingMode
      : 'auto', // as the device it's opened on
  }
}
// Here a small stand-in (SHIM, above) provides both, and a sign-in box when needed.
function wrap(pageHtml, { theme, mode }) {
  const cls = mode === 'dark'
    ? `dark-mode config-ui-x-dark-mode-${theme}`
    : `config-ui-x-${theme}`
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Shelly Home Energy</title>
<style>
  body { color-scheme: light; --bg: #f4f4f6; --fg: #1d1d1f; --card: #fff; }
  body.dark-mode { color-scheme: dark; --bg: #242424; --fg: #f2f2f2; --card: #2b2b2b; }
  body { margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", "Noto Sans", "Liberation Sans", Arial, sans-serif; }
  .wrap { max-width: 1100px; margin: 0 auto; padding: 1rem; }
  .top { display: flex; align-items: center; gap: 1rem; background: var(--accent); color: #fff; padding: .6rem 1rem; }
  .top h1 { font-size: 1.15rem; font-weight: 500; margin: 0; } .top .btn-link { margin-left: auto; color: #fff; }
  .he details.sec, .he .status { background: var(--card); }
  .form-control { box-sizing: border-box; width: 100%; padding: .4rem .55rem; border: 1px solid rgba(127,127,127,.4); border-radius: 6px; background: transparent; color: inherit; font: inherit; }
  .form-control-sm { padding: .2rem .4rem; font-size: .9em; } select.form-control { background: var(--card); }
  .btn { display: inline-block; padding: .4rem .8rem; border-radius: 6px; border: 1px solid transparent; background: transparent; color: inherit; font: inherit; cursor: pointer; line-height: 1.3; }
  .btn-sm { padding: .2rem .55rem; font-size: .88em; } .btn:disabled { opacity: .5; cursor: default; }
  .btn-primary { background: var(--accent); color: #fff; } .btn-danger { background: #c94450; color: #fff; } .btn-secondary { background: rgba(127,127,127,.35); }
  .btn-outline-primary { border-color: var(--accent); color: var(--accent); } .btn-outline-secondary { border-color: rgba(127,127,127,.6); } .btn-outline-danger { border-color: #c94450; color: #c94450; }
  .btn-link { color: var(--accent); text-decoration: underline; border: 0; }
  h6 { font-size: 1rem; }
  #he-toasts { position: fixed; right: 1rem; bottom: 1rem; display: flex; flex-direction: column; gap: .5rem; z-index: 10; }
  #he-toasts div { background: var(--card); border-left: 4px solid #1f9d63; padding: .6rem .9rem; border-radius: 6px; box-shadow: 0 4px 16px rgba(0,0,0,.25); max-width: 22rem; }
  #he-toasts div.e { border-left-color: #c94450; }
  #he-login { max-width: 22rem; margin: 15vh auto; background: var(--card); padding: 1.4rem; border-radius: 12px; display: none; }
  #he-login input { margin: .6rem 0; font-size: 1.2rem; letter-spacing: .2em; }
</style></head><body class="${cls}" data-mode="${mode}" data-theme="${theme}">
<div class="top"><h1>Shelly Home Energy</h1><button class="btn btn-link btn-sm" id="he-signout" style="display:none">Sign out</button></div><div class="wrap">
<div id="he-login"><b>Sign in</b><p id="he-login-msg" style="opacity:.75;font-size:.9em">Enter the PIN set on the plugin's settings page in the Homebridge UI.</p>
  <input class="form-control" id="he-pin" type="password" inputmode="numeric" autocomplete="current-password"><button class="btn btn-primary" id="he-go">Sign in</button><div id="he-login-err" style="color:#c94450;margin-top:.5rem"></div></div>
<div id="he-toasts"></div>
<script src="web-shim.js"></script>
<div id="he-page">${pageHtml}</div>
</div></body></html>`
}
