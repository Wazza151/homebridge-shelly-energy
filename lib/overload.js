// "Too much on at once": on once the whole house has stayed above a limit its owner set. An early warning only, it can't stand in
// for a breaker. Pure; the engine gives it each reading, and the tile is in lib/hap-tiles.js.
const WAIT = 30e3 // ms above it before it's said: a kettle or a motor starting isn't an overload
const BACK = 0.95 // it's over once the house is this far back under the limit, for as long: no flicker around it
const STALE = 60e3 // readings further apart than this say nothing of what came between

export const OVER_MAX = 100 // kW

/** The limit in kW as typed, to 0.1; 0 = none. */
export function cleanOver(v) {
  const n = Math.round(+v * 10) / 10
  return Number.isFinite(n) && n >= 0.5
    ? Math.min(OVER_MAX, n)
    : 0
}

/** q: { on, turn: since when it has been on the other side of the line, at: the last reading, top: the most W since it went on }. */
export function overStep(q, watts, limitKw, now) {
  const on = q?.on === true
  const limit = limitKw * 1000
  const gone = !q || now - q.at > STALE || now < q.at
  const other = on
    ? watts < limit * BACK
    : watts > limit
  const turn = !other
    ? null
    : gone
      ? now
      : q.turn ?? now
  const flips = turn != null && now - turn >= WAIT
  const is = flips
    ? !on
    : on
  return {
    on: is,
    turn: flips
      ? null
      : turn,
    at: now,
    top: is
      ? Math.max(on
          ? q.top
          : 0, watts)
      : 0,
  }
}

/** Still true now? Not once the readings have stopped. */
export const overNow = (q, now) => q?.on === true && now - q.at <= STALE
