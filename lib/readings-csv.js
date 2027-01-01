// Your readings as a spreadsheet file: a row a day, or a row an hour, with a column an appliance. Made of the same sums as the Energy
// card, so the totals agree. Pure: lib/platform.js gives it the engine.
import { dayKey, daysBack } from './engine-util.js'
import { fixedPerDay, hasPlan, priceAt } from './tariff.js'

/** A cell. A name that a spreadsheet would run as a formula gets a ' in front; quotes only where they're needed. */
export function cell(v) {
  if (v == null || (typeof v === 'number' && !Number.isFinite(v))) {
    return ''
  }
  if (typeof v === 'number') {
    return String(Math.round(v * 1e4) / 1e4)
  }
  const s = /^[\s=+\-@]/.test(v)
    ? `'${v}`
    : v
  return /[",\r\n]/.test(s)
    ? `"${s.replaceAll('"', '""')}"`
    : s
}

/** by: 'day' or 'hour'. otherName: what the rest is called on the page. Days or hours that weren't read are left empty. */
export function readingsCsv(engine, by, otherName = 'Other appliances', now = Date.now()) {
  const T = engine.settings.tariff
  const plan = hasPlan(T)
  const solar = !!engine.solarOn?.()
  const E = engine.energy
  const hourly = by === 'hour'
  const have = Object.keys(E).filter(k => E[k]?.total > 0 && (!hourly || E[k].h?.length === 24)).sort()
  const used = new Set(have.flatMap(k => Object.keys(E[k].apps || {})))
  const sigs = engine.sigs.filter(s => used.has(s.id))
  const gone = [...used].filter(id => !engine.sigById(id)) // removed since, but it's still in the totals
  // two appliances can share a name: the room tells them apart
  const names = sigs.map(s => engine.label(s))
  const head = [
    'Date',
    ...(hourly
      ? ['Hour']
      : []),
    'Whole house (kWh)',
    ...(plan
      ? [`Cost of energy${engine.settings.currency
          ? ` (${engine.settings.currency})`
          : ''}`]
      : []),
    ...(plan && !hourly
      ? ['Daily charge']
      : []),
    ...(solar
      ? ['Solar made (kWh)', 'Sent back (kWh)']
      : []),
    ...names.map(n => `${n} (kWh)`),
    ...(gone.length
      ? ['Removed appliances (kWh)']
      : []),
    `${otherName} (kWh)`,
  ]
  const rows = [head]
  const blank = first => [
    ...first,
    ...Array.from({ length: head.length - first.length }).fill(null),
  ]
  const two = n => String(n).padStart(2, '0')
  if (have.length) {
    const days = []
    for (let i = 0; days.at(-1) !== have[0] && i < 5000; i++) {
      days.push(i
        ? daysBack(now, i)
        : dayKey(now))
    }
    days.reverse()
    for (const key of days.slice(0, days.indexOf(have.at(-1)) + 1)) {
      const d = have.includes(key)
        ? E[key]
        : null
      if (!hourly) {
        if (!d) {
          rows.push(blank([key]))
          continue
        }
        const t = engine.tally([key])
        rows.push([
          key,
          t.total,
          ...(plan
            ? [
                t.totalCost,
                fixedPerDay(T),
              ]
            : []),
          ...(solar
            ? [d.gen ?? null, d.exp ?? null]
            : []),
          ...sigs.map(s => t.per[s.id]?.kwh ?? 0),
          ...(gone.length
            ? [
                gone.reduce((x, id) => x + (d.apps[id] || 0), 0),
              ]
            : []),
          t.other,
        ])
        continue
      }
      const [y, m, dd] = key.split('-').map(Number)
      for (let h = 0; h < 24; h++) {
        const first = [key, `${two(h)}:00`]
        // nothing at all in an hour means it wasn't read: a house always draws something
        if (!(d?.h[h] > 0)) {
          rows.push(blank(first))
          continue
        }
        rows.push([
          ...first,
          d.h[h],
          ...(plan
            ? [d.h[h] * priceAt(T, new Date(y, m - 1, dd, h, 30))]
            : []),
          ...(solar
            ? [d.genH?.[h] ?? null, d.expH?.[h] ?? null]
            : []),
          ...sigs.map(s => d.ah?.[s.id]?.[h] ?? 0),
          ...(gone.length
            ? [
                gone.reduce((x, id) => x + (d.ah?.[id]?.[h] || 0), 0),
              ]
            : []),
          d.oh?.[h] ?? null,
        ])
      }
    }
  }
  return {
    // the mark at the start tells Excel it's UTF-8, for names like Küche
    text: `\uFEFF${rows.map(r => r.map(cell).join(',')).join('\r\n')}\r\n`,
    name: `shelly-energy-by-${hourly ? 'hour' : 'day'}-${dayKey(now)}.csv`,
    rows: rows.length - 1,
  }
}
