// Is this plugin's bridge added to Apple Home? Homebridge keeps a record for each bridge: commissioning.json for Matter, written
// again whenever an app adds or removes the bridge, and AccessoryInfo for HomeKit. Only whether it's paired, and the maker of the
// app, are taken from them: the pairing codes and keys in the same files are never kept, logged or shown.
// It can't say whether a home hub is switched on just now: Homebridge doesn't tell plugins that.
import { readFile } from 'node:fs/promises'
import path from 'node:path'

const APPLE = new Set([0x1349, 0x1384]) // Apple Home and Apple's Passwords (Keychain), as the Matter standard numbers them

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return null // not there yet, or being written
  }
}

/** 'apple'; 'paired' (by an app it doesn't name); 'other' (only apps that aren't Apple's); 'none'; null when it can't tell. */
export function matterPairing(record) {
  if (typeof record?.commissioned !== 'boolean') {
    return null
  }
  const makers = (Array.isArray(record.fabrics)
    ? record.fabrics
    : []).map(f => +f?.rootVendorId)
  if (makers.some(m => APPLE.has(m))) {
    return 'apple'
  }
  if (!record.commissioned) {
    return 'none'
  }
  return makers.some(Boolean)
    ? 'other'
    : 'paired'
}

/** Whether HomeKit has added it: true, false, or null when it can't tell. */
export function homekitPairing(record) {
  return record?.pairedClients && typeof record.pairedClients === 'object'
    ? Object.keys(record.pairedClients).length > 0
    : null
}

/** The id Homebridge files this plugin's bridge under: its child bridge's, or the main bridge's. null when it can't be read. */
export function bridgeId(config, platform) {
  const mine = (config?.platforms || []).find(p => p?.platform === platform)
  const name = mine?._bridge
    ? mine._bridge.username
    : config?.bridge?.username
  const id = String(name ?? '').replaceAll(':', '').toUpperCase()
  return /^[0-9A-F]{12}$/.test(id)
    ? id
    : null
}

/** { matter, homekit } for the bridge this plugin runs on (see above). user: Homebridge's api.user. Never throws: it's only for a light. */
export async function appleHome(user, platform) {
  try {
    return await look(user, platform)
  } catch {
    return { matter: null, homekit: null }
  }
}

async function look(user, platform) {
  const id = bridgeId(await readJson(user.configPath()), platform)
  if (!id) {
    return { matter: null, homekit: null }
  }
  const [matter, homekit] = await Promise.all([
    readJson(path.join(user.storagePath(), 'matter', id, 'commissioning.json')),
    readJson(path.join(user.persistPath?.() ?? path.join(user.storagePath(), 'persist'), `AccessoryInfo.${id}.json`)),
  ])
  return {
    matter: matterPairing(matter),
    homekit: homekitPairing(homekit),
  }
}
