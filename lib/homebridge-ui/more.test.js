// Checks carried over from the original author's tests, for what was added after 1.7.6.

import assert from 'node:assert/strict'

import { it } from 'vitest'

import { makeHandlers } from './handlers.js'

const calls = []
async function fake(dir, action, args) {
  calls.push([action, args])
  if (action === 'exportData') {
    return {
      big: 'x'.repeat(700 * 1024),
    }
  }
  if (action === 'importFile') {
    return {
      counts: { appliances: args.data.sigs.length },
    }
  }
  return { action }
}

it('files in pieces stay within the size given, and only two are held at once', async () => {
  const H = makeHandlers('/tmp/x', fake)
  const u = await H['/upload/start']({ size: 10 })
  await assert.rejects(H['/upload/piece']({ id: u.id, i: 1, data: 'x' }), /Bad piece|larger than/)
  await assert.rejects(H['/upload/piece']({
    id: u.id,
    i: 0,
    data: 'x'.repeat(u.piece + 1),
  }), /Bad piece|larger than/)
  await H['/upload/start']({ size: 10 })
  await H['/upload/start']({ size: 10 })
  await assert.rejects(H['/upload/piece']({ id: u.id, i: 0, data: 'x' }), /expired/)
})
