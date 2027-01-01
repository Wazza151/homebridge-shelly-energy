// A stand-in for Open-Meteo: towns, and sunshine worked out from where the sun is in the sky, with some cloudy days. For the
// tests and the page's test server, so neither needs the internet.
const RAD = Math.PI / 180
const TOWNS = [
  {
    name: 'Auckland',
    country: 'New Zealand',
    latitude: -36.85,
    longitude: 174.76,
  },
  {
    name: 'Sydney',
    country: 'Australia',
    latitude: -33.87,
    longitude: 151.21,
  },
  {
    name: 'London',
    country: 'United Kingdom',
    latitude: 51.51,
    longitude: -0.13,
  },
  {
    name: 'Los Angeles',
    country: 'United States',
    latitude: 34.05,
    longitude: -118.24,
  },
  {
    name: 'Singapore',
    country: 'Singapore',
    latitude: 1.29,
    longitude: 103.85,
  },
]

/** W/m² on a panel at time `t` (ms): azimuth 0 is south, 180 north, -90 east, 90 west. */
export function sunAt(t, lat, lon, tilt, azimuth) {
  const d = new Date(t)
  const day = (t - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5
  const dec = -23.44 * RAD * Math.cos((2 * Math.PI * (day + 10)) / 365.25)
  const turn = (((t / 36e5) % 24) * 15 + lon - 180) * RAD
  const p = lat * RAD
  const up = Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(turn)
  if (up <= 0) {
    return 0
  }
  const south = Math.sin(p) * Math.cos(dec) * Math.cos(turn) - Math.cos(p) * Math.sin(dec)
  const west = Math.cos(dec) * Math.sin(turn)
  const b = tilt * RAD
  const a = azimuth * RAD
  const on = up * Math.cos(b) + Math.sin(b) * (south * Math.cos(a) + west * Math.sin(a))
  const cloud = Math.sin(Math.floor(t / 864e5) * 12.9898) * 43758.5453
  const clear = 0.35 + 0.65 * (cloud - Math.floor(cloud)) // the day's share of a clear sky
  const beam = 900 * up ** 0.25 * clear ** 1.6
  const rest = 250 * up ** 0.5 * (1.3 - clear)
  return Math.max(0, on) * beam + rest * ((1 + Math.cos(b)) / 2) + 0.2 * (beam * up + rest) * ((1 - Math.cos(b)) / 2)
}

function reply(body) {
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify(body),
  }
}

/** Answers as Open-Meteo does for towns and a past year's sunshine; null for anything else. */
export function fakeMeteo(link) {
  const u = new URL(link)
  const q = k => u.searchParams.get(k)
  if (u.hostname === 'geocoding-api.open-meteo.com') {
    return reply({
      results: TOWNS.filter(t => t.name.toLowerCase().startsWith(q('name').toLowerCase())),
    })
  }
  if (u.hostname !== 'archive-api.open-meteo.com') {
    return null
  }
  const time = []
  const watts = []
  for (let t = Date.parse(`${q('start_date')}T00:00:00Z`); t < Date.parse(`${q('end_date')}T00:00:00Z`) + 864e5; t += 36e5) {
    time.push(t / 1000)
    watts.push(Math.round(sunAt(t - 18e5, +q('latitude'), +q('longitude'), +q('tilt'), +q('azimuth')) * 10) / 10)
  }
  return reply({
    hourly: { time, global_tilted_irradiance: watts },
  })
}
