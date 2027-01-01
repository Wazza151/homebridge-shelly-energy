// Usage files from power companies, all made up: New Zealand's standard file (old and new, CSV and JSON), Green Button XML, and the
// kinds of CSV companies make themselves. Then the comparison with the plugin's own readings.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { afterAll, beforeAll, it } from 'vitest'

import { Engine } from './engine.js'
import { makeHandlers } from './homebridge-ui/handlers.js'
import { cleanUsage, compareUsage, readUsage } from './usage-file.js'

const TZ = process.env.TZ
beforeAll(() => {
  process.env.TZ = 'Pacific/Auckland'
})
afterAll(() => {
  if (TZ === undefined) {
    delete process.env.TZ
  } else {
    process.env.TZ = TZ
  }
})
const p2 = n => String(n).padStart(2, '0')
const near = (a, b, d = 0.01) => assert.ok(Math.abs(a - b) <= d, `${a} against ${b}`)
// each half hour from local midnight on the 1st: [start, end]
function* halves(y, m, d, days) {
  const end = new Date(y, m - 1, d + days).getTime()
  for (let t = new Date(y, m - 1, d).getTime(); t < end; t += 1800e3) {
    yield [
      new Date(t),
      new Date(t + 1800e3),
    ]
  }
}
const nz = (t, sec = 0) => `${p2(t.getDate())}/${p2(t.getMonth() + 1)}/${t.getFullYear()} ${p2(t.getHours())}:${p2(t.getMinutes())}:${p2(sec)}`
function iso(t) {
  const o = -t.getTimezoneOffset()
  return `${t.getFullYear()}-${p2(t.getMonth() + 1)}-${p2(t.getDate())}T${p2(t.getHours())}:${p2(t.getMinutes())}:00+${p2(o / 60)}00`
}

it('eIEP 13A, the older one: half hours, two registers added, power sent back apart; one day a year of 25 hours', () => {
  const rows = ['HDR,ICPCONS,1.4,PWRCO,PWRC,CUST,10/04/2026,REQ1,9,03/04/2026,06/04/2026']
  for (const [a, b] of halves(2026, 4, 3, 4)) {
    rows.push(`DET,,0000000000XX000,000,,M1,X,UN,24,${nz(a, 1)},${nz(b)},RD,0.50,`)
    rows.push(`DET,,0000000000XX000,000,,M2,X,CN,17,${nz(a, 1)},${nz(b)},RD,0.25,`)
    rows.push(`DET,,0000000000XX000,000,,M3,I,EG,24,${nz(a, 1)},${nz(b)},RD,0.10,`)
  }
  const r = readUsage(rows.join('\r\n'))
  assert.equal(r.kind, 'eiep13a')
  assert.deepEqual([r.from, r.to, r.hourly, r.partial], ['2026-04-03', '2026-04-06', true, 0])
  near(r.days['2026-04-04'].kwh, 36)
  near(r.days['2026-04-04'].sent, 4.8)
  near(r.days['2026-04-04'].h[7], 1.5)
  assert.ok(!JSON.stringify(r).includes('0000000000'), 'the connection\'s number isn\'t passed on')
})

it('eIEP 13A, the newer one: ISO times with their zone, over the end of daylight saving, as CSV and as JSON', () => {
  const rows = ['HDR,ICPCONS,2.01,PWRCO,PWRC,CUST,2026-04-10T09:00:00+1200,REQ1,2,2026-04-04,2026-04-06', 'DES,Consumer authorisation code,ICP']
  const reads = []
  for (const [a, b] of halves(2026, 4, 4, 3)) {
    rows.push(`DET,,0000000000XX000,000,M1,1,X,UN,24,${iso(a)},${iso(b)},RD,,0.5000,`)
    reads.push({
      StartDateTime: iso(a),
      EndDateTime: iso(b),
      ReadStatus: 'RD',
      kWh: 0.5,
    })
  }
  rows.push('DET,,0000000000XX001,001,,,,,,,,,,,')
  const r = readUsage(rows.join('\n'))
  near(r.days['2026-04-04'].kwh, 24)
  near(r.days['2026-04-05'].kwh, 25) // the clocks went back
  near(r.days['2026-04-05'].h[2], 2)
  near(r.days['2026-04-06'].kwh, 24)
  const j = readUsage(JSON.stringify({
    FileType: 'ICPCONS',
    ICPResponses: [
      {
        ICP: 'X',
        ResponseCode: '000',
        MeterData: [
          {
            MeterSerial: 'M1',
            FlowDirection: 'X',
            MeterChannel: 1,
            RegisterContentCode: 'UN',
            ReadPeriods: reads,
          },
        ],
      },
    ],
  }))
  assert.deepEqual(j.days, r.days)
})

it('eIEP 13A without the daylight saving hour added; a file of daily and of monthly readings; a refused request', () => {
  const head = 'HDR,ICPCONS,1.4,PWRCO,PWRC,CUST,10/01/2026,REQ1,9,05/01/2026,06/01/2026\n'
  // winter time in January: 23:00 there is midnight here
  const r = readUsage(`${head}${Array.from({ length: 48 }, (_, i) => {
    const t = new Date(Date.UTC(2026, 0, 4, 23, i * 30))
    const e = new Date(t.getTime() + 1800e3)
    const f = x => `${p2(x.getUTCDate())}/01/2026 ${p2(x.getUTCHours())}:${p2(x.getUTCMinutes())}:00`
    return `DET,,A,000,NZST,M1,X,UN,24,${f(t)},${f(e)},RD,${i < 2
      ? 1
      : 0},`
  }).join('\n')}`)
  assert.deepEqual(Object.keys(r.days), ['2026-01-05'])
  near(r.days['2026-01-05'].h[0], 2)
  const daily = readUsage(`${head}DET,,A,000,,M1,X,UN,24,05/01/2026 00:00:01,06/01/2026 00:00:00,RD,18.20,\nDET,,A,000,,M1,X,UN,24,06/01/2026 00:00:01,06/01/2026 24:00:00,RD,20,`)
  assert.deepEqual([daily.days['2026-01-05'].kwh, daily.days['2026-01-06'].kwh, daily.hourly], [18.2, 20, false])
  const monthly = readUsage(`${head}DET,,A,000,,M1,X,UN,24,01/01/2026 00:00:01,01/02/2026 00:00:00,RD,512,`)
  assert.deepEqual(monthly.spans, [
    { from: '2026-01-01', to: '2026-01-31', kwh: 512 },
  ])
  assert.deepEqual(monthly.days, {})
  assert.throws(() => readUsage(`${head}DET,,A,003,,,,,,,,,,`), /turned the request down/)
  assert.throws(() => readUsage(`${head}DET,,A,000,,M1,X,UN,24,05/01/2026 00:00:01,06/01/2026 00:00:00,RD,1,\nDET,,B,000,,M1,X,UN,24,05/01/2026 00:00:01,06/01/2026 00:00:00,RD,1,`), /more than one connection/)
})

it('green Button: its own units, gas left out, use and power sent back apart, and the same use twice counted once', () => {
  const base = 'https://example.com/espi/1_1/resource'
  const type = (n, uom, flow, len, power = 0) => `<entry><link rel="self" href="${base}/ReadingType/${n}"/><content><espi:ReadingType><espi:flowDirection>${flow}</espi:flowDirection><espi:intervalLength>${len}</espi:intervalLength><espi:powerOfTenMultiplier>${power}</espi:powerOfTenMultiplier><espi:uom>${uom}</espi:uom></espi:ReadingType></content></entry>`
  const meter = n => `<entry><link rel="self" href="${base}/UsagePoint/1/MeterReading/${n}"/><link rel="up" href="${base}/UsagePoint/1/MeterReading"/><link rel="related" href="${base}/ReadingType/${n}"/><content><espi:MeterReading/></content></entry>`
  const block = (n, step, value) => {
    let s = `<entry><link rel="self" href="${base}/UsagePoint/1/MeterReading/${n}/IntervalBlock/1"/><link rel="up" href="${base}/UsagePoint/1/MeterReading/${n}/IntervalBlock"/><content><espi:IntervalBlock><espi:interval><espi:duration>172800</espi:duration><espi:start>${new Date(2026, 5, 1).getTime() / 1000}</espi:start></espi:interval>`
    for (let t = new Date(2026, 5, 1).getTime(); t < new Date(2026, 5, 3).getTime(); t += step * 1000) {
      s += `<espi:IntervalReading><espi:cost>9</espi:cost><espi:timePeriod><espi:duration>${step}</espi:duration><espi:start>${t / 1000}</espi:start></espi:timePeriod><espi:value>${value}</espi:value></espi:IntervalReading>`
    }
    return `${s}</espi:IntervalBlock></content></entry>`
  }
  const xml = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:espi="http://naesb.org/espi"><title>A Person, 1 Some Street</title>
    ${type(1, 72, 1, 900, -3)}${type(2, 72, 19, 900)}${type(3, 169, 1, 86400)}${type(4, 72, 1, 86400, 3)}
    ${meter(1)}${meter(2)}${meter(3)}${meter(4)}
    ${block(1, 900, 250000)}${block(2, 900, 50)}${block(3, 86400, 7)}${block(4, 86400, 24)}</feed>`
  const r = readUsage(xml)
  assert.equal(r.kind, 'greenbutton')
  assert.deepEqual(Object.keys(r.days), ['2026-06-01', '2026-06-02'])
  near(r.days['2026-06-01'].kwh, 24)
  near(r.days['2026-06-01'].sent, 4.8)
  near(r.days['2026-06-01'].h[5], 1)
  assert.ok(!JSON.stringify(r).includes('Street'))
  assert.throws(() => readUsage(`<feed xmlns:espi="http://naesb.org/espi">${type(3, 169, 1, 86400)}${meter(3)}${block(3, 86400, 7)}</feed>`), /No electricity use/)
  assert.throws(() => readUsage('<html><body>Sign in</body></html>'), /isn't a Green Button/)
})

it('a company\'s own CSV: name and address above the table, month first, start and end times, cost beside it', () => {
  const rows = [
    'Name,A PERSON',
    'Address,"1 SOME STREET, TOWN"',
    'Account Number,123456',
    '',
    'TYPE,DATE,START TIME,END TIME,USAGE (kWh),COST,NOTES',
  ]
  for (let d = 9; d <= 14; d++) {
    for (let h = 0; h < 24; h++) {
      rows.push(`Electric usage,3/${d}/2026,${p2(h)}:00,${p2(h)}:59,${h === 18
        ? 2
        : 0.5},$0.21,`)
    }
  }
  const r = readUsage(rows.join('\n'))
  assert.equal(r.kind, 'csv')
  assert.equal(r.columns.pick.order, 'mdy')
  assert.deepEqual([r.from, r.to], ['2026-03-09', '2026-03-14'])
  near(r.days['2026-03-10'].kwh, 13.5)
  near(r.days['2026-03-10'].h[18], 2)
  assert.equal(r.columns.head[r.columns.pick.kwh], 'USAGE (kWh)')
  assert.ok(!JSON.stringify(r).includes('SOME STREET') && !JSON.stringify(r).includes('123456'))
})

it('other shapes of CSV: daily; times at the end of each half hour; a column for each half hour; semicolons and decimal commas; Wh; am and pm', () => {
  const daily = readUsage('Date,Usage kWh\n13/05/2026,10.5\n14/05/2026,11\n15/05/2026,"1,012"\n')
  assert.deepEqual(Object.values(daily.days).map(d => d.kwh), [10.5, 11, 1012])
  assert.equal(daily.hourly, false)

  const ends = ['Reading end,kWh']
  for (const [, b] of halves(2026, 5, 13, 2)) {
    ends.push(`${iso(b).slice(0, 16).replace('T', ' ')},${b.getHours() === 0 && b.getMinutes() === 30
      ? 3
      : 0.1}`)
  }
  const e = readUsage(ends.join('\n'))
  assert.deepEqual(Object.keys(e.days), ['2026-05-13', '2026-05-14'])
  near(e.days['2026-05-13'].h[0], 3.1)

  const wide = [`Date,${Array.from({ length: 48 }, (_, i) => `${p2(i >> 1)}:${i % 2
    ? '30'
    : '00'}`).join(',')}`, `2026-05-13,${Array.from({ length: 48 }, (_, i) => (i === 47
    ? 4
    : 0.25)).join(',')}`]
  const w = readUsage(wide.join('\n'))
  near(w.days['2026-05-13'].kwh, 47 * 0.25 + 4)
  near(w.days['2026-05-13'].h[23], 4.25)

  const euro = readUsage('Datum;Verbrauch (kWh);Import\n13.05.2026;12,5;1\n14.05.2026;1.013,25;1\n15.05.2026;9;1')
  assert.deepEqual(Object.values(euro.days).map(d => d.kwh), [12.5, 1013.25, 9])

  const ampm = ['Start,Energy (Wh)']
  for (let h = 0; h < 24; h++) {
    ampm.push(`May 13 2026 ${h % 12 || 12}:00 ${h < 12
      ? 'AM'
      : 'PM'},${h === 13
      ? 1500
      : 500}`)
  }
  const a = readUsage(ampm.join('\n'))
  near(a.days['2026-05-13'].kwh, 13)
  near(a.days['2026-05-13'].h[13], 1.5)
})

it('solar columns, and a net figure below zero', () => {
  const r = readUsage('Date,Import kWh,Export kWh\n2026-05-13,10,4\n2026-05-14,8,6\n')
  assert.deepEqual([r.kwh, r.sent], [18, 10])
  const net = ['Time,Net kWh']
  for (let h = 0; h < 24; h++) {
    net.push(`2026-05-13 ${p2(h)}:00,${h > 9 && h < 14
      ? -1
      : 0.5}`)
  }
  const n = readUsage(net.join('\n'))
  assert.deepEqual([n.kwh, n.sent], [10, 4])
})

it('when day and month can\'t be told apart it says so; the columns can be corrected', () => {
  const text = 'When,Reading,Used\n3/4/2026,900,5\n5/6/2026,905,6\n'
  const r = readUsage(text)
  assert.equal(r.columns.sure, false)
  const ok = readUsage('When,Reading,Used\n3/4/2026,900,5\n4/4/2026,905,6\n5/4/2026,911,7\n', {
    date: 0,
    time: -1,
    kwh: 2,
    sent: -1,
    order: 'dmy',
  })
  assert.deepEqual(ok.days, {
    '2026-04-03': { kwh: 5 },
    '2026-04-04': { kwh: 6 },
    '2026-04-05': { kwh: 7 },
  })
  const wrong = readUsage('When,Name\n3/4/2026,abc\n4/4/2026,2\n', { date: 1, time: 99, kwh: 0 })
  assert.ok(wrong.error)
  assert.equal(wrong.columns.pick.time, -1)
})

it('files that aren\'t usage are turned away in plain words', () => {
  for (const [text, say] of [
    ['', /empty/],
    ['%PDF-1.7 …', /isn't a usage file/],
    ['PK\u0003\u0004', /zip or Excel/],
    ['{"a":1}', /isn't a usage file/],
    ['hello there', /No dates/],
    ['Bill from,Bill to,kWh\n01/01/2026,31/01/2026,500\n01/02/2026,28/02/2026,450\n01/03/2026,31/03/2026,470\n', /total for each bill/],
  ]) {
    let m
    try {
      m = readUsage(text).error
    } catch (e) {
      m = e.message
    }
    assert.match(m, say)
  }
})

it('beside the plugin\'s readings: days with gaps left out, grid power with solar, and the hours they disagree on', () => {
  const energy = {}
  const days = {}
  for (let d = 1; d <= 10; d++) {
    const k = `2026-05-${p2(d)}`
    const h = Array.from({ length: 24 }).fill(0.5)
    energy[k] = {
      total: 12,
      h,
      imp: 9,
      impH: h.map(x => x * 0.75),
      miss: d === 4
        ? 7200
        : 0,
    }
    days[k] = {
      kwh: 13.5,
      h: h.map((x, i) => (i >= 18 && i < 21
        ? 1
        : x)),
    }
  }
  days['2026-05-20'] = { kwh: 5 }
  const c = compareUsage(cleanUsage({ days }), energy)
  assert.deepEqual([c.days.length, c.left], [9, 1])
  near(c.pct, (12 / 13.5 - 1) * 100)
  assert.deepEqual([c.worst.from, c.worst.to], [18, 21])
  near(c.worst.kwh, 1.5)
  near(compareUsage(cleanUsage({ days }), energy, true).ours, 81)
  assert.equal(compareUsage(null, energy), null)
  const same = compareUsage(cleanUsage({
    days: Object.fromEntries(Object.entries(energy).map(([k, e]) => [
      k,
      { kwh: e.total, h: e.h },
    ])),
  }), energy)
  assert.equal(same.worst, null)
})

it('only day totals reach the plugin, and only for days it has readings for; kept over a restart, gone when removed', async () => {
  const e = new Engine({
    file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'he-use-')), 'state.json'),
    log: {
      info() {},
      warn() {},
      error() {},
      debug() {},
    },
  })
  const h = Array.from({ length: 24 }).fill(0.5)
  e.energy['2026-05-13'] = { total: 12, h }
  const calls = []
  const H = makeHandlers('/x', async (_dir, action, args) => {
    calls.push([
      action,
      JSON.stringify(args),
    ])
    return action === 'usageSave'
      ? e.saveUsage(args)
      : null
  })
  const text = 'Name,A PERSON\nDate,kWh\n13/05/2026,11\n14/05/2026,12\n15/05/2026,9\n'
  const { id } = await H['/upload/start']({ size: text.length, name: 'a-person.csv' })
  await H['/upload/piece']({ id, i: 0, data: text })
  const seen = await H['/upload/usage']({ id })
  assert.equal(seen.ok, true)
  assert.equal(seen.result.kwh, 32)
  assert.equal(calls.length, 0, 'nothing is sent to the plugin until it\'s accepted')
  const done = await H['/upload/usage']({ id, save: true })
  assert.equal(done.ok, true)
  assert.ok(!calls[0][1].includes('PERSON') && !calls[0][1].includes('person'))
  assert.deepEqual(Object.keys(e.usage.days), ['2026-05-13'])
  assert.equal(e.settings.features.costs, true)
  assert.equal(e.usageCheck().days.length, 1)
  await assert.rejects(H['/upload/usage']({ id }), /expired/)
  const again = new Engine({
    file: e.file,
    log: {
      info() {},
      warn() {},
      error() {},
      debug() {},
    },
  })
  again.fromData(JSON.parse(JSON.stringify(e.toData())))
  assert.deepEqual(again.usage.days, e.usage.days)
  e.clearUsage()
  assert.equal(e.usageCheck(), null)
  // a file with nothing for the days the plugin knows
  assert.throws(() => e.saveUsage({
    days: {
      '2020-01-01': { kwh: 3 },
    },
  }), /no readings/)
})

it('a cell with a very long row of spaces is read as quickly as any other', () => {
  const gap = ' '.repeat(200_000)
  const rows = Array.from({ length: 48 }, (_, i) => `2026-07-01 ${p2(i >> 1)}:${i % 2
    ? '30'
    : '00'},${i === 3
    ? `1${gap}x`
    : i === 4
      ? `${gap}0.5${gap}kWh`
      : '0.5'}`)
  const t = Date.now()
  const r = readUsage(`Date,kWh\n${rows.join('\n')}\n`)
  assert.ok(Date.now() - t < 1500, `${Date.now() - t} ms`)
  assert.ok(r)
})
