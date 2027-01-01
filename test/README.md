# Tests (development only: `.npmignore` leaves this folder and every `*.test.js` out of the package)

No Homebridge, Shelly or Matter hardware needed: everything runs against stand-ins on this computer.

- `npm test`: every test below except the browser test (vitest, about 10 seconds).
- Unit tests, next to the code in `lib/`:
  - `engine.test.js`: step detection, naming, stages, runs, measured and estimated appliances, combined devices, rooms,
    power factor, variable loads, Other, costs, billing period and budget, suggestions, saving, memory caps.
  - `data.test.js`: gaps filled from the meter's count, the check against it, saving in two files, falling back to `.prev`.
  - `home-meter.test.js`: the whole-home meter in Apple Home's Energy view: publishing, renaming, totals, off and on.
  - `engine-recognition.test.js`, `score.test.js`: quick double switches, two-way switch-offs, circuits, learned watts and
    checking recognition on a recording.
  - `data-more.test.js`, `shelly-more.test.js`, `web-tls.test.js`, `homebridge-ui/more.test.js`: the Energy card's figures,
    per-clamp readings, the web page's certificate, and limits on what the settings page accepts.
  - `recorder.test.js`: recording readings (Settings → Data → Record readings) and replaying one.
  - `shelly-devices.test.js`: home-network addresses, the Shelly EM poller, the HomeKit-firmware, Gen1 and Gen2+ readers,
    offline and back, the live connection (WebSocket) and falling back to reading every few seconds.
  - `names.test.js`: devices and the whole-house meter listed by name: slow, missing and changed names.
  - `matter-devices.test.js`: Matter devices through `test/fake-matter-worker.js` and the real `lib/matter-hub.js`
    (GRILLPLATS mirror rule, pairing, reconnecting after a restart, controller restarts).
  - `tiles.test.js`: Matter outlets and HAP tiles against `test/fake-homebridge.js` (identities, copies, Cheap Power Now,
    never removing tiles this plugin didn't publish).
  - `overload.test.js`, `readings-csv.test.js`: too much on at once, and the spreadsheet file.
  - `apple-home.test.js`: whether Apple Home has added the bridge, from made-up Homebridge records.
  - `discover.test.js`: Find Shellys: which addresses are asked (home network only), each kind of Shelly found, .local names.
  - `programmes.test.js`: appliances on their own plug: long pauses, starts, finishing, time left and what they're doing.
  - `money.test.js`, `outcome.test.js`, `watch.test.js`, `usage-file.test.js`: the cost figures and another plan, whether a tip
    worked, the left-on and not-running alerts, and usage files (all made up) from power companies.
  - `steps.test.js`: whole-house steps that aren't one clean jump (surges, slow switch-ons, a compressor's switch-off).
  - `one-matter.test.js`: the Matter reader uses one copy of matter.js, however npm laid them out.
  - `clean.test.js`: clean power: asking Electricity Maps (a pretend one), the cleaner hours, CO₂, the tile, tips, and the key kept out
    of the page and backups.
  - `cycles.test.js`: learning an appliance's cycles from runs that vary like real ones, and matching a run part-way through.
  - `import.test.js`: backups: saving, listing and restoring. `test/fixtures/backup.json` is a made-up backup in this
    plugin's own format.
  - `insights.test.js`: Ways to save on made-up history (each tip, no plan, dismissing).
  - `homebridge-ui/handlers.test.js`: the settings page's server side (allowed actions, files in pieces, plugin not running).
- Tests of the whole plugin, in `test/`:
  - `e2e.test.js`: the plugin inside Homebridge's own API and HAP (`harness.js`, loaded by file path from the `homebridge`
    dev dependency), with a stand-in Matter API that keeps Homebridge's rules (`matter-stand-in.js`), against a pretend
    Shelly EM.
  - `web.test.js`: the web page on port 18591 with the real plugin: host names, header and origin checks, PIN, lock-out,
    nothing secret sent, the web page can't change its own PIN.
  - `boot.test.js`: starts the real plugin on a stand-in Homebridge and drives it through the settings-page link.
  - `config-schema.test.js`: keeps `config.schema.json` valid for the Homebridge UI and Homebridge verification.
- `test/real/`: checks on recordings of real appliances, run by hand before a release (not by `npm test`, and not in the
  package). `node test/real/prepare.js` gets the recordings the first time (about 300 MB, 3 GB unpacked, kept in
  `test/real/data`, which git ignores). Then:
  - `node test/real/names.js`: how often it guesses right what each appliance is.
  - `node test/real/cycles.js`: machines taught by one whole cycle: how many of their later runs it recognises.
  - `node test/real/plugs.js`: each appliance on its own plug: runs counted once, finishing on time, time left.
  - `node test/real/home.js [--plugs] [--reactive]`: a home of them for thirteen weeks: energy, on and off, what each is
    doing.

  `--code <folder>` runs all but `prepare.js` on another copy of the plugin, such as the last release, to compare. The
  recordings are from Germany (230 V), so they say nothing about homes on 100-127 V. Contains information from the
  tracebase data set, which is made available at http://www.tracebase.org under the Open Database License (ODbL). Don't
  put the recordings, or anything made up of them, in this repo.
- `node test/replay.js <file> [--json]` replays a real recording and reports how the engine did, including how many of the
  measured devices' switches the whole-house meter caught.

Browser test of the settings page, shown inside a sandboxed frame like the Homebridge UI (needs Python Playwright and Chrome
at /usr/bin/google-chrome; takes about 2 minutes, because it waits for a repeating step to appear; `fake-sun.js` makes up the towns and sunshine, so no test needs the internet; `ui-new.py`, run the
same way on a freshly started `ui-serve.js`, checks the newer cards and takes about 8 minutes):

```
node test/ui-serve.js 8599 &          # the real plugin + page on stand-ins, at http://127.0.0.1:8599/
python3 -I -u test/ui-test.py 8599 /tmp/shots
```

Stand-ins: `fake-shelly.js` (HomeKit firmware Shelly 1, Gen1 and Gen2 Shellys, Shelly EM Gen4, with a small WebSocket
server for the live connection), `fake-matter-worker.js` (the Matter controller helper), `fake-homebridge.js` (HAP +
api.matter, for the unit tests).

`ui-costs.py`, run the same way on a freshly started `ui-serve.js`, checks the cost cards, tips, alerts, the usage file and a
week's recording on made-up history (about a minute). `/meter?w=-2100&w2=3200&bat=1500` on `ui-serve.js`
sets what the two clamps read, and a battery's watts, for the house picture.

A fresh install (no block in config.json, plugin not running):

```
node test/ui-serve.js 8609 fresh &
python3 -I -u test/ui-fresh.py 8609
```
