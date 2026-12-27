// The web page's certificate, so the PIN and everything else crosses the home network encrypted. No certificate authority
// gives one out for a home address, so the plugin signs its own: browsers ask once whether to trust it, and the settings page
// shows its fingerprint to compare with. Kept in <data>/web-tls.json (this account only, never in a backup); made again only
// when it is near its end or the computer has an address or name it doesn't cover.
import { Buffer } from 'node:buffer'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { isLanHost } from './hosts.js'
import { privateDir } from './private-dir.js'

const DAYS = 800
const RENEW = 30 * 86400e3 // Apple's devices refuse server certificates longer than 825 days

// just enough DER to write one certificate (RFC 5280)
function der(tag, ...parts) {
  const body = Buffer.concat(parts)
  const n = body.length
  const len = n < 128
    ? [n]
    : n < 256
      ? [0x81, n]
      : [0x82, n >> 8, n & 255]
  return Buffer.concat([
    Buffer.from([tag, ...len]),
    body,
  ])
}
const seq = (...p) => der(0x30, ...p)
const octets = b => der(0x04, b)
const yes = der(0x01, Buffer.from([0xFF]))
function oid(s) {
  const [a, b, ...rest] = s.split('.').map(Number)
  const out = [a * 40 + b]
  for (let v of rest) {
    const x = [v & 127]
    for (v >>= 7; v; v >>= 7) x.unshift((v & 127) | 128)
    out.push(...x)
  }
  return der(0x06, Buffer.from(out))
}
const utc = d => der(0x17, Buffer.from(`${d.toISOString().replace(/[-:T]/g, '').slice(2, 14)}Z`))
function ext(id, value, critical = false) {
  return seq(oid(id), ...(critical
    ? [yes]
    : []), octets(value))
}
function ipBytes(ip) {
  if (!ip.includes(':')) {
    return Buffer.from(ip.split('.').map(Number))
  }

  const [head, tail] = ip.split('::')
  const words = s => (s
    ? s.split(':')
    : [])
  const a = words(head)
  const b = words(tail)
  const all = tail === undefined
    ? a
    : [
        ...a,
        ...Array.from({ length: 8 - a.length - b.length }).fill('0'),
        ...b,
      ]
  return Buffer.from(
    all.flatMap((w) => {
      const v = Number.parseInt(w, 16)
      return [v >> 8, v & 255]
    }),
  )
}

/** The names and addresses this computer is reached by on the home network. */
export function certNames(ifaces = os.networkInterfaces(), hostname = os.hostname()) {
  const short = String(hostname)
    .toLowerCase()
    .replace(/\.local$/, '')
  const dns = [
    'localhost',
    ...(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(short)
      ? [short, `${short}.local`]
      : []),
  ]
  const ips = Object.values(ifaces)
    .flat()
    .filter(a => a && !a.internal && isLanHost(a.address) && !/^fe80/i.test(a.address))
    .map(a => a.address)
  return {
    dns: [
      ...new Set(dns),
    ],
    ips: [
      ...new Set(['127.0.0.1', '::1', ...ips]),
    ],
  }
}

export function makeCert({ dns, ips }, now = Date.now()) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const serial = crypto.randomBytes(16)
  serial[0] = (serial[0] & 0x3F) | 0x40
  const alg = seq(oid('1.2.840.10045.4.3.2')) // ECDSA with SHA-256
  const name = seq(der(0x31, seq(oid('2.5.4.3'), der(0x0C, Buffer.from('Shelly Home Energy')))))
  const alt = seq(...dns.map(d => der(0x82, Buffer.from(d))), ...ips.map(ip => der(0x87, ipBytes(ip))))
  const tbs = seq(
    der(0xA0, der(0x02, Buffer.from([2]))),
    der(0x02, serial),
    alg,
    name,
    seq(utc(new Date(now - 86400e3)), utc(new Date(now + DAYS * 86400e3))),
    name,
    publicKey.export({ type: 'spki', format: 'der' }),
    der(
      0xA3,
      seq(
        ext('2.5.29.19', seq(), true), // not an authority: it can vouch for nothing else
        ext('2.5.29.15', der(0x03, Buffer.from([7, 0x80])), true), // for signing only
        ext('2.5.29.37', seq(oid('1.3.6.1.5.5.7.3.1'))), // as a web server
        ext('2.5.29.17', alt),
      ),
    ),
  )
  const sig = crypto.sign('sha256', tbs, privateKey)
  const cert = seq(tbs, alg, der(0x03, Buffer.from([0]), sig))
  return {
    cert: `-----BEGIN CERTIFICATE-----\n${cert
      .toString('base64')
      .match(/.{1,64}/g)
      .join('\n')}\n-----END CERTIFICATE-----\n`,
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  }
}

/** { key, cert, fingerprint } for the web page: the saved one while it still fits, otherwise a new one, saved. */
export function webCert(dataDir, names = certNames(), now = Date.now()) {
  const file = path.join(dataDir, 'web-tls.json')
  const done = c => ({ key: c.key, cert: c.cert, fingerprint: new crypto.X509Certificate(c.cert).fingerprint256 })
  try {
    const c = JSON.parse(fs.readFileSync(file, 'utf8'))
    const x = new crypto.X509Certificate(c.cert)
    const covered = names.dns.every(d => c.names.dns.includes(d)) && names.ips.every(i => c.names.ips.includes(i))
    if (covered && Date.parse(x.validTo) - now > RENEW && x.checkPrivateKey(crypto.createPrivateKey(c.key))) {
      return done(c)
    }
  } catch {
    /* none yet, or unreadable: make one */
  }
  const c = {
    ...makeCert(names, now),
    names,
  }
  privateDir(dataDir)
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(c), { mode: 0o600 })
  fs.renameSync(`${file}.tmp`, file)
  return done(c)
}
