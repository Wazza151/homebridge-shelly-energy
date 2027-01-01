// Whether Apple Home has added this plugin's bridge, from the records Homebridge keeps (all made up here).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { it } from 'vitest'

import { appleHome, bridgeId, homekitPairing, matterPairing } from './apple-home.js'

const ID = '0E0000000002'
const config = {
  bridge: { username: '0E:00:00:00:00:01' },
  platforms: [
    {
      platform: 'P',
      _bridge: { username: '0e:00:00:00:00:02' },
    },
  ],
}

it('finds its own bridge: the child bridge, or the main one', () => {
  assert.equal(bridgeId(config, 'P'), ID)
  assert.equal(bridgeId({
    bridge: config.bridge,
    platforms: [
      { platform: 'P' },
    ],
  }, 'P'), '0E0000000001')
  for (const odd of [
    null,
    {},
    {
      platforms: [
        { platform: 'P', _bridge: {} },
      ],
    },
    {
      bridge: { username: '../../etc' },
    },
  ]) {
    assert.equal(bridgeId(odd, 'P'), null)
  }
})

it('matter: Apple Home, another app, nobody, or not known', () => {
  const by = (...makers) => ({
    commissioned: makers.length > 0,
    fabrics: makers.map(rootVendorId => ({ rootVendorId })),
  })
  assert.equal(matterPairing(by(0x1349)), 'apple')
  assert.equal(matterPairing(by(0x6006, 0x1384)), 'apple', 'beside another app')
  assert.equal(matterPairing(by(0x6006)), 'other')
  assert.equal(matterPairing(by()), 'none')
  assert.equal(matterPairing({ commissioned: true }), 'paired', 'the record doesn\'t name the app')
  assert.equal(matterPairing(null), null)
  assert.equal(matterPairing({}), null)
  assert.equal(homekitPairing({ pairedClients: {} }), false)
  assert.equal(homekitPairing({
    pairedClients: { x: 'key' },
  }), true)
  assert.equal(homekitPairing(null), null)
})

it('follows the records as they change, and takes no codes or keys from them', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apple-'))
  const user = {
    configPath: () => path.join(dir, 'config.json'),
    storagePath: () => dir,
    persistPath: () => path.join(dir, 'persist'),
  }
  const put = (file, o) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
    fs.writeFileSync(path.join(dir, file), typeof o === 'string'
      ? o
      : JSON.stringify(o))
  }
  assert.deepEqual(await appleHome(user, 'P'), { matter: null, homekit: null })
  assert.deepEqual(await appleHome({}, 'P'), { matter: null, homekit: null }, 'never stops the plugin')
  put('config.json', config)
  assert.deepEqual(await appleHome(user, 'P'), { matter: null, homekit: null })
  put(`matter/${ID}/commissioning.json`, {
    commissioned: true,
    passcode: 1,
    qrCode: 'secret',
    fabrics: [
      { rootVendorId: 0x1349 },
    ],
  })
  put(`persist/AccessoryInfo.${ID}.json`, { pincode: 'secret', signSk: 'secret', pairedClients: {} })
  const got = await appleHome(user, 'P')
  assert.deepEqual(got, { matter: 'apple', homekit: false })
  put(`matter/${ID}/commissioning.json`, { commissioned: false, fabrics: [] })
  assert.equal((await appleHome(user, 'P')).matter, 'none', 'removed from Apple Home')
  put(`matter/${ID}/commissioning.json`, '{"comm')
  assert.equal((await appleHome(user, 'P')).matter, null, 'half written')
})
