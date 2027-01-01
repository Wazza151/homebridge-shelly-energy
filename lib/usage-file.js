// Reads a usage file from a power company into kWh per day, and per hour when the file is that fine: New Zealand's standard file
// (EIEP 13A, both the older dd/mm/yyyy one and the newer ISO one), Green Button XML, and any CSV with dates and kWh, whose columns
// are guessed and can be corrected. Only dates and kWh are taken: names, addresses, account and meter numbers in the file are
// never returned. Pure functions.
import { dayKey } from './engine-util.js'

const MAX_ROWS = 400000
const HOUR = 60 // minutes
const LONGEST = 25 * HOUR // an interval longer than this is a bill or a meter reading, not a day
const WHOLE = 23 * HOUR // a day with this much covered is whole (one day a year has only 23 hours)
const ZONE = /(?:Z|[+-]\d\d:?\d\d)$/i
const MONTHS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
]

const NET = 'net'
const bad = m => Object.assign(new Error(m), { user: true })
const p2 = n => String(n).padStart(2, '0')
const key = (y, m, d) => `${y}-${p2(m)}-${p2(d)}`
function realDay(y, m, d) {
  const x = new Date(y, m - 1, d, 12)
  return x.getFullYear() === y && x.getMonth() === m - 1 && x.getDate() === d
}

// ---------- adding it up ----------
// a day is { kwh, sent, h, covered }: covered is the minutes each meter register accounts for, so two registers don't make a whole
// day out of two halves
class Days {
  constructor() {
    this.days = new Map()
    this.spans = [] // { from, to, kwh }: intervals too long to be days
    this.fine = true
  }

  /** wall: { y, m, d, min } in local time when it began; len: minutes it lasted. */
  add(wall, len, kwh, sent = false, register = '') {
    if (!Number.isFinite(kwh)) {
      return
    }
    if (len > LONGEST) {
      const end = new Date(wall.y, wall.m - 1, wall.d, 0, wall.min + len - 1)
      if (!sent) {
        this.spans.push({
          from: key(wall.y, wall.m, wall.d),
          to: dayKey(end.getTime()),
          kwh,
        })
      }
      return
    }
    const k = key(wall.y, wall.m, wall.d)
    let day = this.days.get(k)
    if (!day) {
      day = {
        kwh: 0,
        sent: 0,
        h: Array.from({ length: 24 }).fill(0),
        covered: new Map(),
      }
      this.days.set(k, day)
    }
    day[sent
      ? 'sent'
      : 'kwh'] += kwh
    if (len <= HOUR) {
      if (!sent) {
        day.h[Math.min(23, Math.floor(wall.min / 60))] += kwh
      }
    } else {
      this.fine = false
    }
    const c = register === NET
      ? NET // below zero or above, it's one register
      : `${sent}|${register}`
    day.covered.set(c, (day.covered.get(c) || 0) + len)
  }

  result(kind) {
    const keys = [
      ...this.days.keys(),
    ].sort()
    const days = {}
    let partial = 0
    for (const k of keys) {
      const d = this.days.get(k)
      if (Math.max(...d.covered.values()) < WHOLE) {
        partial++
        continue
      }
      const r = (v, n = 1000) => Math.round(v * n) / n
      days[k] = {
        kwh: r(d.kwh),
        ...(d.sent
          ? {
              sent: r(d.sent),
            }
          : {}),
        ...(this.fine
          ? {
              h: d.h.map(x => r(x)),
            }
          : {}),
      }
    }
    const whole = Object.keys(days)
    const spans = this.spans.sort((a, b) => a.from.localeCompare(b.from))
    if (!whole.length && !spans.length) {
      throw bad(partial
        ? 'No whole day was found in that file.'
        : 'No usage was found in that file.')
    }
    return {
      kind,
      from: whole[0] || spans[0].from,
      to: whole.at(-1) || spans.at(-1).to,
      partial,
      hourly: this.fine && whole.length > 0,
      kwh: Math.round((whole.length
        ? whole.reduce((s, k) => s + days[k].kwh, 0)
        : spans.reduce((s, x) => s + x.kwh, 0)) * 10) / 10,
      sent: Math.round(whole.reduce((s, k) => s + (days[k].sent || 0), 0) * 10) / 10,
      days,
      spans: spans.slice(-60),
    }
  }
}

function wallOf(t) {
  const d = new Date(t)
  return {
    y: d.getFullYear(),
    m: d.getMonth() + 1,
    d: d.getDate(),
    min: d.getHours() * 60 + d.getMinutes(),
  }
}

// ---------- dates and times ----------
const month = name => MONTHS.indexOf(name.toLowerCase()) + 1
// the ways a date is written, each followed by a time or nothing: [pattern, its parts as year, month, day]
const DATES = [
  [
    /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s,](.*))?$/,
    x => [+x[1], +x[2], +x[3]],
  ],
  [
    /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?:[T\s,](.*))?$/,
    (x, order) => (order === 'mdy'
      ? [+x[3], +x[1], +x[2]]
      : [+x[3], +x[2], +x[1]]),
  ],
  [
    /^(\d{1,2})[-\s]([a-z]{3})[a-z]*[-\s,](\d{4}|\d{2})(?:[T\s,](.*))?$/i,
    x => [
      +x[3],
      month(x[2]),
      +x[1],
    ],
  ],
  [
    /^([a-z]{3})[a-z]*\s(\d{1,2}),?\s(\d{4})(?:[\s,](.*))?$/i,
    x => [
      +x[3],
      month(x[1]),
      +x[2],
    ],
  ],
]
// a cell as { y, m, d, min, at }: min null when it has no time, at the instant when it says its time zone. order: 'dmy' or 'mdy'
function readWhen(text, order = 'dmy') {
  const s = String(text ?? '').trim().replace(/\s+/g, ' ')
  if (s.length < 6 || s.length > 60) {
    return null
  }
  let parts = null
  let rest = ''
  for (const [re, get] of DATES) {
    const x = re.exec(s)
    if (x) {
      parts = get(x, order)
      rest = (x[4] || '').replace(/^[\s,]+/, '')
      break
    }
  }
  const run = !parts && /^(\d{4})(\d\d)(\d\d)$/.exec(s) // 20260312
  if (run) {
    parts = [+run[1], +run[2], +run[3]]
  }
  if (!parts) {
    return null
  }
  const [yy, m, d] = parts
  const y = yy < 100
    ? 2000 + yy
    : yy
  if (y < 2000 || y > 2100 || !realDay(y, m, d)) {
    return null
  }
  if (!rest) {
    return { y, m, d, min: null, at: null }
  }
  const min = readTime(rest)
  if (min == null) {
    return null
  }
  const zone = ZONE.exec(rest)
  let at = null
  if (zone) {
    const z = zone[0].toUpperCase()
    const off = z === 'Z'
      ? 0
      : (z[0] === '-'
          ? -1
          : 1) * (+z.slice(1, 3) * 60 + +z.slice(-2))
    at = Date.UTC(y, m - 1, d, 0, min) - off * 60e3
  }
  return { y, m, d, min, at }
}

// minutes into the day; 24:00 is 1440. A second or two past the minute is how some files mark the start of an interval (00:30:01)
function readTime(text) {
  const s = String(text ?? '').replace(ZONE, '').replace(/\s/g, '').toLowerCase()
  const x = /^(\d{1,2})[:.](\d\d)(?:[:.]\d\d(?:\.\d+)?)?(am?|pm?|a\.m\.|p\.m\.)?$/.exec(s)
  if (!x) {
    return null
  }
  let h = +x[1]
  if (x[3]) {
    if (h < 1 || h > 12) {
      return null
    }
    h = (h % 12) + (x[3][0] === 'p'
      ? 12
      : 0)
  }
  return h <= 24 && +x[2] < 60
    ? h * 60 + +x[2]
    : null
}

const minutesOf = w => Date.UTC(w.y, w.m - 1, w.d, 0, w.min || 0) / 60e3
function wallPlus(w, min) {
  const d = new Date(Date.UTC(w.y, w.m - 1, w.d, 0, (w.min || 0) + min))
  return {
    y: d.getUTCFullYear(),
    m: d.getUTCMonth() + 1,
    d: d.getUTCDate(),
    min: d.getUTCHours() * 60 + d.getUTCMinutes(),
  }
}

// ---------- CSV ----------
function splitCsv(text) {
  const sample = text.slice(0, 20000)
  const count = c => sample.split(c).length
  const sep = [',', ';', '\t'].sort((a, b) => count(b) - count(a))[0]
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c !== '"') {
        cell += c
      } else if (text[i + 1] === '"') {
        cell += '"'
        i++
      } else {
        quoted = false
      }
    } else if (c === '"') {
      quoted = true
    } else if (c === sep) {
      row.push(cell.trim())
      cell = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') {
        i++
      }
      row.push(cell.trim())
      cell = ''
      if (row.some(Boolean)) {
        rows.push(row)
      }
      row = []
      if (rows.length > MAX_ROWS) {
        throw bad('That file has too many rows. Download a year at a time.')
      }
    } else {
      cell += c
    }
  }
  row.push(cell.trim())
  if (row.some(Boolean)) {
    rows.push(row)
  }
  return { rows, sep }
}

function readNumber(text, sep) {
  let s = String(text ?? '').replace(/\s/g, '').replace(/k?wh$/i, '') // the spaces first: looking for them before "kWh" is slow in a long row of them
  if (sep === ';' || (/^-?\d+,\d+$/.test(s) && sep !== ',')) {
    s = s.replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.') // 1.234,5 as written in much of Europe
  } else {
    s = s.replace(/,(?=\d{3}(?:\D|$))/g, '')
  }
  return /^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)
    ? +s
    : null
}

// ---------- New Zealand's EIEP 13A ----------
// X is power the home took from the network, I power it sent into it: named from the network's side
function readEiep(rows) {
  const out = new Days()
  const newer = rows.some(r => r[0]?.toUpperCase() === 'DET' && r.length >= 15 && /^\d{4}-/.test(r[9] || ''))
  const C = newer
    ? {
        serial: 4,
        channel: 5,
        flow: 6,
        code: 7,
        from: 9,
        to: 10,
        kwh: 13,
      }
    : {
        zone: 4,
        serial: 5,
        flow: 6,
        code: 7,
        from: 9,
        to: 10,
        kwh: 12,
      }
  const homes = new Set()
  let refused = false
  for (const r of rows) {
    if (r[0]?.toUpperCase() !== 'DET') {
      continue
    }
    if (+r[3] !== 0) {
      refused = true
      continue
    }
    homes.add(r[2])
    const a = readWhen(r[C.from])
    const b = readWhen(r[C.to])
    const kwh = readNumber(r[C.kwh], ',')
    if (!a || !b || kwh == null) {
      continue
    }
    let wall = a
    let len = minutesOf(b) - minutesOf(a)
    if (a.at != null && b.at != null) {
      wall = wallOf(a.at)
      len = (b.at - a.at) / 60e3
    } else if (C.zone && r[C.zone]?.toUpperCase() === 'NZST') {
      wall = wallOf(Date.UTC(a.y, a.m - 1, a.d, 0, a.min || 0) - 12 * 3600e3) // winter time all year
    }
    if (len <= 0) {
      continue
    }
    out.add(wall, len, kwh, r[C.flow]?.toUpperCase() === 'I', `${r[C.serial]}|${C.channel
      ? r[C.channel]
      : ''}|${r[C.code]}`)
  }
  if (homes.size > 1) {
    throw bad('That file covers more than one connection (ICP). Ask for a file with only this home\'s.')
  }
  if (!out.days.size && !out.spans.length && refused) {
    throw bad('The power company turned the request down, so the file has no usage in it.')
  }
  return out.result('eiep13a')
}

// the newer standard may also come as JSON
function readEiepJson(data) {
  const rows = []
  for (const r of data.ICPResponses || []) {
    for (const m of r.MeterData || []) {
      for (const p of m.ReadPeriods || []) {
        rows.push([
          'DET',
          '',
          String(r.ICP ?? ''),
          String(r.ResponseCode ?? ''),
          String(m.MeterSerial ?? ''),
          String(m.MeterChannel ?? ''),
          String(m.FlowDirection ?? ''),
          String(m.RegisterContentCode ?? ''),
          '',
          String(p.StartDateTime ?? ''),
          String(p.EndDateTime ?? ''),
          '',
          '',
          String(p.kWh ?? ''),
          '',
        ])
      }
    }
  }
  return readEiep(rows)
}

// ---------- Green Button XML ----------
const tag = (xml, name) => new RegExp(`<(?:\\w+:)?${name}(?:\\s[^<>]*)?>([^<]*)<`).exec(xml)?.[1].trim()
function linksOf(entry) {
  const out = { self: '', related: [] }
  for (const [l] of entry.matchAll(/<(?:\w+:)?link\s[^<>]*>/g)) {
    const href = /href\s*=\s*["']([^"']*)["']/.exec(l)?.[1] || ''
    const rel = /rel\s*=\s*["']([^"']*)["']/.exec(l)?.[1]
    if (rel === 'self') {
      out.self = href
    } else if (rel) {
      out.related.push(href)
    }
  }
  return out
}
function readGreenButton(xml) {
  const types = new Map()
  const meters = []
  const blocks = []
  for (const entry of xml.split(/<(?:\w+:)?entry[\s>]/).slice(1)) {
    const L = linksOf(entry.slice(0, 5000))
    if (/<(?:\w+:)?ReadingType[\s>]/.test(entry)) {
      types.set(L.self, {
        uom: +tag(entry, 'uom'),
        power: +tag(entry, 'powerOfTenMultiplier') || 0,
        flow: +tag(entry, 'flowDirection') || 1,
        len: +tag(entry, 'intervalLength') || 0,
      })
    } else if (/<(?:\w+:)?IntervalBlock[\s>]/.test(entry)) {
      blocks.push({ L, entry })
    } else if (/<(?:\w+:)?MeterReading[\s/>]/.test(entry)) {
      meters.push(L)
    }
  }
  const typeOf = (L) => {
    const meter = meters.find(m => m.self && [L.self, ...L.related].some(h => h === m.self || h.startsWith(`${m.self}/`)))
    return [
      meter?.related.find(h => types.has(h)),
      ...L.related,
    ].map(h => types.get(h)).find(Boolean)
    || (types.size === 1
      ? [
          ...types.values(),
        ][0]
      : null)
  }
  const sets = new Map()
  for (const { L, entry } of blocks) {
    const type = typeOf(L)
    if (!type || type.uom !== 72 || ![1, 4, 19].includes(type.flow)) {
      continue // gas, water, or volts and amps
    }
    if (!sets.has(type)) {
      sets.set(type, [])
    }
    for (const r of entry.split(/<(?:\w+:)?IntervalReading[\s>]/).slice(1)) {
      const start = +tag(r, 'start')
      const len = +tag(r, 'duration') || type.len
      const v = tag(r, 'value')
      if (start > 1e8 && len > 0 && v !== undefined && v !== '') {
        sets.get(type).push({ t: start * 1000, len: len / 60, kwh: (+v * 10 ** type.power) / 1000 })
      }
    }
  }
  // the same use can be there twice, by the quarter hour and by the day: the finest is taken, each way
  const out = new Days()
  const finest = list => list.filter(([, r]) => r.length).sort(([, a], [, b]) => a[0].len - b[0].len || b.length - a.length)[0]
  const all = [...sets]
  const used = finest(all.filter(([t]) => t.flow !== 19))
  const sent = finest(all.filter(([t]) => t.flow === 19))
  const seen = new Set()
  for (const [set, isSent] of [
    [used, false],
    [sent, true],
  ]) {
    for (const r of set?.[1] || []) {
      const id = `${isSent}|${r.t}`
      if (!seen.has(id)) {
        seen.add(id)
        // net readings go below zero when more was sent back than used
        out.add(wallOf(r.t), r.len, Math.abs(r.kwh), isSent || r.kwh < 0, set[0].flow === 4
          ? NET
          : '')
      }
    }
  }
  if (!seen.size && types.size) {
    throw bad('No electricity use was found in that Green Button file.')
  }
  return out.result('greenbutton')
}

// ---------- any other CSV ----------
const TIMES = /^(\d{1,2}[:.]\d\d)(?::\d\d)?(?:\s*[ap]m)?(?:\s*(?:-|–|to)\s*\d{1,2}[:.]\d\d.*)?$/i
function guessColumns(head, body, sep) {
  const col = (test, share = 0.8) => head.map((_, i) => {
    const v = body.slice(0, 200).map(r => r[i]).filter(Boolean)
    return v.length > 0 && v.filter(test).length >= v.length * share
  })
  const isDate = col(v => readWhen(v) || readWhen(v, 'mdy'))
  const isTime = col(v => readTime(v) != null)
  const isNum = col(v => readNumber(v, sep) != null)
  const pick = (ok, ...tests) => {
    for (const re of tests) {
      const i = head.findIndex((h, k) => ok[k] && re.test(h))
      if (i >= 0) {
        return i
      }
    }
    return -1
  }
  const money = /cost|amount|price|[$£€]|charge|tariff|rate|temp|estimat|id\b|icp|serial|account|register/i
  const num = isNum.map((x, i) => x && !isDate[i] && !money.test(head[i]))
  const sent = pick(num, /export|sent|feed.?in|inject|solar|generat|returned|received/i)
  const use = num.map((x, i) => x && i !== sent)
  const date = pick(isDate, /start|from|begin/i, /date|day|time|period|interval/i, /./)
  return {
    dates: isDate,
    date: date >= 0
      ? date
      : isDate.indexOf(true),
    time: pick(isTime.map((x, i) => x && !isDate[i]), /start|from|begin/i, /time|hour|period|interval/i),
    kwh: pick(use, /kwh/i, /usage|consum|import|used|energy|delivered|units|value|quantity/i) >= 0
      ? pick(use, /kwh/i, /usage|consum|import|used|energy|delivered|units|value|quantity/i)
      : use.indexOf(true),
    sent,
    wide: head.filter(h => TIMES.test(h)).length >= 24,
  }
}

// day first or month first: from a date that can only be read one way, else from which reading goes on a day at a time
function guessOrder(cells, others) {
  let both = 0
  for (const c of [
    ...cells,
    ...others,
  ]) {
    const a = readWhen(c, 'dmy')
    const b = readWhen(c, 'mdy')
    if (a && !b) {
      return 'dmy'
    }
    if (b && !a) {
      return 'mdy'
    }
    if (a && b && (a.d !== b.d || a.m !== b.m)) {
      both++
    }
  }
  if (!both) {
    return 'dmy' // the same either way (ISO dates, names of months)
  }
  const steady = (order) => {
    const days = [
      ...new Set(cells.map(c => readWhen(c, order)).filter(Boolean).map(w => Math.floor(minutesOf(w) / 1440))),
    ]
    return days.slice(1).filter((d, i) => Math.abs(d - days[i]) === 1).length
  }
  const [a, b] = [
    steady('dmy'),
    steady('mdy'),
  ]
  return a === b
    ? null
    : a > b
      ? 'dmy'
      : 'mdy'
}

function readCsv(rows, sep, chosen) {
  // above the table some companies put the name, address and account: the headings are the first row whose next rows look like data
  const looksLike = r => r?.some(c => readWhen(c) || readWhen(c, 'mdy')) && r.some(c => readNumber(c, sep) != null)
  let top = rows.findIndex((r, i) => i < 60 && !looksLike(r) && r.length >= 2 && looksLike(rows[i + 1]))
  let head
  if (top >= 0) {
    head = rows[top]
  } else if (looksLike(rows[0])) {
    head = rows[0].map((_, i) => `Column ${i + 1}`)
    top = -1
  } else {
    throw bad('No dates with kWh beside them were found in that file.')
  }
  const body = rows.slice(top + 1).filter(r => r.length >= 2)
  const G = guessColumns(head, body, sep)
  const first = body.slice(0, 5000)
  const order = guessOrder(first.map(r => r[chosen?.date ?? G.date]), first.flatMap(r => r.filter((_, i) => G.dates[i])))
  const pick = {
    date: G.date,
    time: G.time,
    kwh: G.wide
      ? -1
      : G.kwh,
    sent: G.sent,
    order: order || 'dmy',
    ...chosen,
  }
  const columns = {
    head: head.map(h => h.slice(0, 40)),
    sample: body.slice(0, 4).map(r => r.map(c => c.slice(0, 40))),
    wide: G.wide,
    pick,
    sure: !!order, // false: 3/4 could be March or April, so it's asked
  }
  const give = (r) => {
    return { ...r, columns }
  }
  const out = new Days()
  try {
    if (pick.date < 0 || (!G.wide && pick.kwh < 0)) {
      throw bad('Choose which column is the date and which is the kWh.')
    }
    if (G.wide) {
      // a row for each day, a column for each half hour
      const cols = head.map((h, i) => (TIMES.test(h)
        ? {
            i,
            min: readTime(TIMES.exec(h)[1] + (/[ap]m/i.exec(h)?.[0] || '')),
          }
        : null)).filter(c => c && c.min != null)
      const len = 1440 / cols.length
      const late = cols[0].min >= len // headings that are the end of each half hour
        ? len
        : 0
      for (const r of body) {
        const w = readWhen(r[pick.date], pick.order)
        for (const c of w
          ? cols
          : []) {
          const v = readNumber(r[c.i], sep)
          if (v != null) {
            out.add({
              ...w,
              min: late
                ? (c.min || 1440) - late
                : c.min,
            }, len, v)
          }
        }
      }
      return give(out.result('csv'))
    }
    const scale = /\bwh\b/i.test(head[pick.kwh]) && !/kwh/i.test(head[pick.kwh])
      ? 0.001
      : 1
    const list = []
    for (const r of body) {
      const w = readWhen(r[pick.date], pick.order)
      if (!w) {
        continue
      }
      if (pick.time >= 0) {
        w.min = readTime(r[pick.time])
      }
      const at = w.at == null
        ? w
        : wallOf(w.at)
      const v = readNumber(r[pick.kwh], sep)
      const s = pick.sent >= 0
        ? readNumber(r[pick.sent], sep)
        : null
      if (v != null || s != null) {
        list.push({
          w: at,
          t: (w.at ?? minutesOf(w) * 60e3) / 60e3,
          v,
          s,
        })
      }
    }
    if (!list.length) {
      throw bad('No dates with kWh beside them were found in those columns.')
    }
    // how long each row covers: the usual step from one to the next
    const times = [
      ...new Set(list.map(x => x.t)),
    ].sort((a, b) => a - b)
    const steps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b)
    const step = steps.length
      ? steps[steps.length >> 1]
      : 1440
    const len = list.some(x => x.w.min)
      ? Math.min(step, 1440)
      : step >= 27 * 1440
        ? 0 // a bill on each row: it says when one ended, or began, but not both
        : step
    if (!len || len > LONGEST) {
      throw bad('That file has a total for each bill, not for each day. Look for a daily, hourly or half-hourly download.')
    }
    const end = /\bend|until|\bto\b/i.test(head[pick.time >= 0
      ? pick.time
      : pick.date])
    // "ending" times also show when the first whole day starts one step late and runs to midnight
    const ends = len < 1440 && (end || (times.length > 2 && ((times[0] % 1440) + 1440) % 1440 === len && times.at(-1) % 1440 === 0))
    for (const x of list) {
      const w = ends
        ? wallPlus(x.w, -len)
        : { ...x.w, min: x.w.min || 0 }
      if (x.v != null) {
        out.add(w, len, Math.abs(x.v) * scale, x.v < 0, NET)
      }
      if (x.s) {
        out.add(w, len, Math.abs(x.s) * scale, true)
      }
    }
    return give(out.result('csv'))
  } catch (e) {
    if (!e.user) {
      throw e
    }
    return { kind: 'csv', error: e.message, columns }
  }
}

/** A choice of columns from the page, checked. */
function cleanChoice(c, n) {
  if (!c || typeof c !== 'object') {
    return undefined
  }
  const at = v => (Number.isInteger(v) && v >= -1 && v < n
    ? v
    : -1)
  return {
    date: at(c.date),
    time: at(c.time),
    kwh: at(c.kwh),
    sent: at(c.sent),
    order: c.order === 'mdy'
      ? 'mdy'
      : 'dmy',
  }
}

/**
 * The file's text as { kind, from, to, kwh, sent, hourly, partial, days: { 'YYYY-MM-DD': { kwh, sent?, h? } }, spans }. A CSV that
 * isn't a standard one also has `columns`: its headings, first rows and what was guessed, to check or correct (`chosen`); with
 * `error` instead of days when the guess found nothing.
 */
export function readUsage(text, chosen) {
  const s = String(text ?? '').replace(/^\uFEFF/, '')
  const start = s.slice(0, 3000).trimStart()
  if (start.startsWith('<')) {
    if (!/espi|IntervalBlock/i.test(s.slice(0, 200000))) {
      throw bad('That isn\'t a Green Button file.')
    }
    return readGreenButton(s)
  }
  if (start.startsWith('{')) {
    let data
    try {
      data = JSON.parse(s)
    } catch {}
    if (!Array.isArray(data?.ICPResponses)) {
      throw bad('That isn\'t a usage file.')
    }
    return readEiepJson(data)
  }
  if (/^(?:%PDF|PK)/.test(start) || start.includes('\0')) {
    throw bad(start.startsWith('PK')
      ? 'That\'s a zip or Excel file. Unzip it, or save it as CSV, and choose the CSV.'
      : 'That isn\'t a usage file. Look for a CSV or Green Button download on your power company\'s site.')
  }
  const { rows, sep } = splitCsv(s)
  if (!rows.length) {
    throw bad('That file is empty.')
  }
  if (rows.slice(0, 5).some(r => r[0]?.toUpperCase() === 'HDR' && r[1]?.toUpperCase() === 'ICPCONS') || rows[0][0]?.toUpperCase() === 'DET') {
    return readEiep(rows)
  }
  return readCsv(rows, sep, cleanChoice(chosen, Math.max(...rows.slice(0, 100).map(r => r.length))))
}

// ---------- beside the plugin's own readings ----------
const GAP = 1800 // s of readings missing in a day: more than this and it isn't compared

/** What's kept of a file: only the days there are readings for, checked. */
export function cleanUsage(u) {
  const days = {}
  for (const [k, d] of Object.entries(u?.days && typeof u.days === 'object'
    ? u.days
    : {}).slice(-800)) {
    if (/^\d{4}-\d\d-\d\d$/.test(k) && d?.kwh >= 0 && d.kwh < 1e5) {
      days[k] = {
        kwh: +d.kwh,
        ...(d.sent > 0 && d.sent < 1e5
          ? { sent: +d.sent }
          : {}),
        ...(Array.isArray(d.h) && d.h.length === 24 && d.h.every(x => x >= 0 && x < 1e4)
          ? {
              h: d.h.map(Number),
            }
          : {}),
      }
    }
  }
  return Object.keys(days).length
    ? {
        days,
        at: Number.isFinite(u.at)
          ? u.at
          : null,
      }
    : null
}

/**
 * The company's days beside the plugin's: { days: [{ key, ours, theirs }], ours, theirs, pct, left: days left out for missing
 * readings, hours: the company's less ours for each hour of the day (kWh a day) or null, worst: { from, to, kwh } }. With
 * Solar on, ours is what came from the grid.
 */
export function compareUsage(usage, energy, solar = false) {
  if (!usage) {
    return null
  }
  const days = []
  let left = 0
  const gap = Array.from({ length: 24 }).fill(0)
  let withHours = 0
  for (const k of Object.keys(usage.days).sort()) {
    const e = energy[k]
    if (!e || !(e.total > 0)) {
      continue
    }
    if ((e.miss || 0) > GAP) {
      left++
      continue
    }
    const u = usage.days[k]
    days.push({
      key: k,
      theirs: u.kwh,
      ours: solar
        ? e.imp ?? e.total
        : e.total,
    })
    const h = solar && e.imp != null
      ? e.impH
      : e.h
    if (u.h && h) {
      withHours++
      for (let i = 0; i < 24; i++) gap[i] += (u.h[i] || 0) - (h[i] || 0)
    }
  }
  const sum = f => days.reduce((s, d) => s + d[f], 0)
  const ours = sum('ours')
  const theirs = sum('theirs')
  const hours = withHours >= 3
    ? gap.map(x => x / withHours)
    : null
  // the three hours in a row where they're furthest apart, when that's a good part of the difference
  let worst = null
  if (hours) {
    for (let i = 0; i < 24; i++) {
      const kwh = hours[i] + hours[(i + 1) % 24] + hours[(i + 2) % 24]
      if (!worst || Math.abs(kwh) > Math.abs(worst.kwh)) {
        worst = { from: i, to: (i + 3) % 24, kwh }
      }
    }
    const most = hours.reduce((s, x) => s + Math.abs(x), 0)
    if (Math.abs(worst.kwh) < Math.max(0.3, most * 0.4)) {
      worst = null
    }
  }
  return {
    days,
    ours,
    theirs,
    pct: theirs > 0
      ? (ours / theirs - 1) * 100
      : null,
    left,
    hours,
    worst,
  }
}
