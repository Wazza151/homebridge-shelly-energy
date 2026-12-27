// Checks carried over from the original author's tests, for what was added after 1.7.6.

import assert from 'node:assert/strict'

import { it } from 'vitest'

it('home-network only: an address written as a hexadecimal number is refused; a currency can\'t carry markup', async () => {
  const { lanHost, isLanHost } = await import('../lib/hosts.js')
  for (const h of [
    '0x08080808',
    '0X8080808',
    '8.8.8.8',
    '134744072',
  ]) assert.equal(lanHost(h), '', h)
  for (const h of [
    '192.168.1.50',
    '127.0.0.1:8080',
    'shelly1-ab.local',
    'nas',
    '[fd00::1]',
    'fe80::1',
  ]) assert.ok(lanHost(h) || isLanHost(h), h)
  assert.ok(isLanHost('::1'))
  assert.ok(!isLanHost('2001:db8::1'))
  const { cleanCurrency } = await import('../lib/engine-shared.js')
  assert.equal(cleanCurrency('<b>'), 'b')
  assert.equal(cleanCurrency('<>"\''), '$')
  assert.equal(cleanCurrency('CHF'), 'CHF')
})
