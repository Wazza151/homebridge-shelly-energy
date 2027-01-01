// The web page's own certificate, and what happens to settings saved before the page was encrypted.
import assert from 'node:assert/strict'
import { X509Certificate } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { it } from 'vitest'

import { cleanWeb } from './web-auth.js'
import { webCert } from './web-tls.js'

it('the certificate is kept, and made again only for a new address or near its end', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'he-tls-'))
  const names = {
    dns: ['localhost', 'pi.local'],
    ips: [
      '127.0.0.1',
      '::1',
      '192.168.1.50',
      'fd12::5',
    ],
  }
  const a = webCert(dir, names)
  const x = new X509Certificate(a.cert)
  assert.equal(x.checkHost('pi.local'), 'pi.local')
  assert.equal(x.checkIP('192.168.1.50'), '192.168.1.50')
  assert.ok(x.checkIP('fd12::5'))
  assert.ok(x.verify(x.publicKey))
  assert.equal(x.ca, false)
  assert.equal(webCert(dir, {
    dns: ['localhost'],
    ips: ['192.168.1.50'],
  }).fingerprint, a.fingerprint)
  assert.notEqual(webCert(dir, {
    dns: ['localhost'],
    ips: ['192.168.1.77'],
  }).fingerprint, a.fingerprint)
  const b = webCert(dir, names)
  assert.notEqual(webCert(dir, names, Date.now() + 790 * 86400e3).fingerprint, b.fingerprint)
})

it('settings saved before the page was encrypted: view-only, and browsers sign in again', () => {
  const old = {
    on: true,
    readOnly: false,
    pin: {
      salt: 'a'.repeat(32),
      hash: 'b'.repeat(128),
    },
    tokens: [
      {
        h: 'c'.repeat(64),
        at: Date.now(),
      },
    ],
  }
  const w = cleanWeb(old)
  assert.equal(w.readOnly, true)
  assert.equal(w.tokens.length, 0)
  assert.ok(w.pin, 'the PIN stays')
  assert.equal(w.today, false, 'and it shows everything until told otherwise')
  assert.equal(cleanWeb({ ...w, readOnly: false }).readOnly, false, 'the choice made since is kept')
})
