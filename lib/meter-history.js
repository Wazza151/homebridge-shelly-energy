// The minute records a Gen2+ Shelly energy meter keeps (EM1Data / EMData): read after a gap in the readings, to see when the
// energy was used. Only the meter is asked, and only for the gap. Gen1 meters and plugs have none: null.
import { getDevice } from './net.js'

const MAX_REQUESTS = 60
const PHASES = ['a', 'b', 'c']

// rows of one answer: [{ t (ms), inWh, outWh }]
export function parseRecords(body, threePhase) {
  const keys = Array.isArray(body?.keys)
    ? body.keys
    : []
  const cols = name => (threePhase
    ? PHASES.map(x => keys.indexOf(`${x}_${name}`))
    : [
        keys.indexOf(name),
      ]).filter(i => i >= 0)
  const used = cols('total_act_energy')
  const back = cols('total_act_ret_energy')
  const sum = (row, list) => list.reduce((s, i) => s + (Number.isFinite(row[i]) && row[i] > 0
    ? row[i]
    : 0), 0)
  const out = []
  if (!used.length) {
    return out
  }
  for (const block of Array.isArray(body.data)
    ? body.data
    : []) {
    const period = +block?.period
    if (!(period > 0) || !Number.isFinite(+block.ts)) {
      continue
    }
    for (const [i, row] of (Array.isArray(block.values)
      ? block.values
      : []).entries()) {
      if (Array.isArray(row)) {
        out.push({
          t: (+block.ts + i * period) * 1000,
          inWh: sum(row, used),
          outWh: sum(row, back),
        })
      }
    }
  }
  return out
}

// one meter component ('em1:0' or 'em:0') from `from` to `to` (ms); null when it keeps no records
export async function readHistory(host, key, from, to, fetchImpl = fetch) {
  const [kind, id] = String(key).split(':')
  if (kind !== 'em1' && kind !== 'em') {
    return null
  }
  const method = kind === 'em'
    ? 'EMData.GetData'
    : 'EM1Data.GetData'
  const out = []
  let ts = Math.floor(from / 1000)
  const end = Math.ceil(to / 1000)
  for (let i = 0; i < MAX_REQUESTS && ts <= end; i++) {
    const r = await getDevice(fetchImpl, host, `rpc/${method}?id=${Number(id)}&ts=${ts}&end_ts=${end}&add_keys=true`, { timeout: 8000 })
    if (!r.ok) {
      return null
    }
    out.push(...parseRecords(r.json, kind === 'em'))
    const next = +r.json?.next_record_ts
    if (!(next > ts)) {
      break
    }
    ts = next
  }
  return out
}
