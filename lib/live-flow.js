// Where the power is coming from and going right now, for the house picture in At a glance. Pure; the engine gives it the latest
// reading. All in watts: `grid` and `bat` are above zero coming into the home, below zero going out of it (sent back, charging).
const IDLE = 15 // W: a clamp's own noise isn't power moving
const MOST = 0.97 // as good as all of it

function watts(w) {
  return w >= 1000
    ? `${(w / 1000).toFixed(1)} kW`
    : `${Math.round(w)} W`
}
function quiet(w) {
  return w == null || !Number.isFinite(w)
    ? null
    : Math.abs(w) < IDLE
      ? 0
      : Math.round(w)
}

/**
 * q: { use, grid, sun, bat, solar, hour }. `solar`: the Solar switch is on. `sun`: what the panels make, null without a clamp on
 * them. `bat`: null while no battery is measured, and the picture then leaves it out.
 * Returns { use, grid, sun, bat, solar, least, sky, say: [bold, more] }. `use` is null when it can't be known: solar with no clamp,
 * while power is going back. `least`: the panels may be giving the home more than is shown.
 */
export function liveFlow({ use, grid, sun = null, bat = null, solar = false, hour = 12 }) {
  const g = quiet(grid) ?? 0
  const b = quiet(bat)
  const s = solar
    ? quiet(sun)
    : null
  const blind = solar && s == null // panels, but nothing measuring them
  const home = blind && g < 0
    ? null
    : Math.max(0, Math.round(use))
  const day = hour >= 7 && hour < 17
  return {
    use: home,
    grid: g,
    sun: s,
    bat: b,
    solar,
    least: blind && home != null,
    sky: !solar
      ? null
      : s > 0 || (blind && (g < 0 || day))
        ? 'sun'
        : day
          ? 'cloud'
          : 'moon',
    say: say(home, g, s, b, solar, blind),
  }
}

function say(use, grid, sun, bat, solar, blind) {
  if (!solar && bat == null) {
    return ['', ''] // it all comes from one place: the picture says so
  }
  const back = grid < 0
    ? `${watts(-grid)} is going back.`
    : ''
  if (blind) {
    return grid < 0
      ? ['Your panels are making more than you use.', back]
      : ['', 'A clamp on your solar would show what the panels make.']
  }
  const more = [
    bat < 0
      ? `${watts(-bat)} is charging the battery.`
      : '',
    back,
  ].filter(Boolean).join(' ')
  if (!use) {
    return ['', more]
  }
  // the sun goes to the home first, then the battery, and the rest is bought
  const fromSun = Math.min(use, sun || 0) / use
  const fromBat = Math.min(1 - fromSun, Math.max(0, bat || 0) / use)
  const pct = f => `about ${Math.max(1, Math.round(f * 100))}%`
  if (fromSun + fromBat >= MOST) {
    return [
      fromBat < 1 - MOST
        ? 'The sun is running your home.'
        : fromSun < 1 - MOST
          ? 'The battery is running your home.'
          : 'The sun and the battery are running your home.',
      more,
    ]
  }
  if (fromSun + fromBat <= 1 - MOST) {
    return ['All of your power is being bought.', more]
  }
  const from = [
    fromSun > 1 - MOST && `the sun is covering ${pct(fromSun)}`,
    fromBat > 1 - MOST && `the battery is covering ${pct(fromBat)}`,
  ].filter(Boolean).join(' and ') || `the sun and the battery are covering ${pct(fromSun + fromBat)}`
  return [
    `${from[0].toUpperCase()}${from.slice(1)}.`,
    `The rest is bought. ${more}`.trim(),
  ]
}
