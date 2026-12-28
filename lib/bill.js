// Bill check: what the power company billed for a period, against what the plugin recorded for the same days with the
// electricity plan as it is now. Pure functions.
import { daysBack } from './engine-util.js'
import { fixedPerDay, hasPlan, moneyOf } from './tariff.js'

const KEEP = 24
const DATE = /^\d{4}-\d\d-\d\d$/
const at = key => new Date(`${key}T12:00:00`).getTime()
const nextDay = key => daysBack(at(key), -1)

export function cleanBills(list) {
  return (Array.isArray(list)
    ? list
    : [])
    .filter(b => b && DATE.test(b.from) && DATE.test(b.to) && b.from <= b.to && +b.cost > 0 && +b.cost <= 1e6)
    .slice(-KEEP)
    .map(b => ({
      from: b.from,
      to: b.to,
      cost: Math.round(+b.cost * 100) / 100,
      kwh: +b.kwh > 0 && +b.kwh <= 1e6
        ? Math.round(+b.kwh * 10) / 10
        : null,
    }))
}

const pct = (ours, theirs) => (ours / theirs - 1) * 100

export function checkBill(bill, energy, tariff, solar = null) {
  const plan = hasPlan(tariff)
  let days = 0
  let have = 0
  let missSec = 0
  let kwh = 0
  let cost = 0
  for (let key = bill.from; key <= bill.to && days < 400; key = nextDay(key)) {
    days++
    const e = energy[key]
    if (!e || !(e.total > 0)) {
      continue
    }
    have++
    missSec += e.miss || 0
    kwh += solar
      ? e.imp ?? e.total
      : e.total // a bill shows what came from the grid
    cost += moneyOf(tariff, key, e, solar).cost + fixedPerDay(tariff)
  }
  // figures are only compared when every day of the bill has readings: a part of a bill says nothing about the rest
  const whole = have === days
  return {
    ...bill,
    days,
    have,
    missHours: Math.round(missSec / 3600),
    ours: {
      kwh: Math.round(kwh * 10) / 10,
      cost: plan
        ? Math.round(cost * 100) / 100
        : null,
    },
    kwhPct: whole && bill.kwh
      ? pct(kwh, bill.kwh)
      : null,
    costPct: whole && plan
      ? pct(cost, bill.cost)
      : null,
  }
}
