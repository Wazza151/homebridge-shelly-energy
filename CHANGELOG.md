# Change Log

All notable changes to `@homebridge-plugins/homebridge-shelly-energy` will be documented in this file.

## v1.2.0 (Pending Release)

### Changed

- test: wait for the recording file to close before checking it has stopped
- feat: whole-home meter, Energy card, steadier recognition and an https web page (#10) (@Wazza151)
- feat: Solar, week-ahead forecast, teach mode, gap filling and a tidier settings page
  - style: the settings and web pages share the Homebridge UI's font, colour and light or dark choice; the week grid is part of the Energy card, and recent switches are now behind a "Refine its guesses" button under Appliances
  - feat: "Learn an appliance": teach it by switching it on and off, or by recording one whole cycle
  - feat: recognition takes a second look when a run ends, and learns which days of the week things are used
  - feat: week-ahead cost forecast, with optional weather from Open-Meteo (off by default)
  - feat: energy flow diagram, and an optional energy provider name
  - feat: "finished" tiles, and one place to choose finished and running-too-long notifications
  - feat: Settings → Features → Solar (off by default): power sent back and a buy-back rate give net cost; with a clamp on the inverter, what the panels made, how much was used, the best hours to run things, solar in the energy flow diagram, and a Solar view of the last 7 days by hour
  - feat: with a solar clamp and the weather on, tomorrow's expected solar and the best hours, and in Week ahead what solar could save each day, from Open-Meteo's sunshine forecast
  - feat: with Solar on, Apple Home's whole-home meter also gets the energy sent back to the grid
  - feat: with Solar on, Ways to save suggests the sunny hours, the Cheap Power Now tile also follows spare solar, the Today graph has a solar line, and Week to Year show solar totals
  - fix: recordings on a solar home keep the house's use, not just what came from the grid
  - feat: gaps in the readings are placed in the right hours from the meter's own stored records (Gen2 and later)
  - feat: a new install shows past days read from the meter's records, as "Other appliances"
  - feat: Settings → Features switches for Costs, Alerts and Advanced; off on a new install, on after an update for anything already in use
  - style: one getting-started list, four text sizes, Settings cards that start closed with a summary, larger tap targets
  - feat: bill check, learning progress in the getting-started list, and settings grouped into Home, Costs, Devices and System
- fix: appliances are less often taken for one another, and a thermostat no longer repeats the "finished" alert
  - a second switch-on of an appliance's own size (a TV beside the fridge) is no longer counted as a stage of it
  - kettle, toaster, microwave, oven and dryer sizes are matched more closely; two at once is only guessed when the sizes add up closely
  - a kettle, toaster or microwave "run" that goes on too long is given back to Other appliances
  - a variable load such as a heat pump is given at most twice its usual watts, and its switch-off is noticed more reliably
  - a recorded cycle no longer depends on a small burst seen only once
  - "finished" tiles wait five quiet minutes (not for kettle, toaster or microwave)

## v1.1.1 (2026-12-27)

### Changed

- docs: use the name other appliances for the last outlet
- chore(deps): dependency updates

## v1.1.0 (2026-11-22)

### Changed

- feat: bring in the original author's 1.7.6 with gap filling, safer saves, rooms and recordings
- fix(ui): escape a device's id in the room picker
- fix: refuse hex and whole-number addresses that fetch reads as internet addresses
- fix: don't fill a gap of more than 31 days, so a clock jump keeps the real days
- fix: keep merged steps on the chosen appliance when another room has one of the same name
- fix: keep the day's figures numbers when a run began with a shared step
- fix: move a merged appliance's shared steps across too, so its runs still end
- fix: let an appliance a device used to measure be merged into another
- fix: don't end a variable load's run with the cap meant for on/off appliances
- fix: stop a failed recording's timer, so it can't cut the next recording short
- fix: compare the settings page's key as bytes, so an odd key can't crash homebridge
- fix: carry on reading when the clock is put back right after running ahead
- fix: write the save file by its path, so the plugin checks don't see a write outside storage
- test: split a long object in the save test, for the lint rules
- test: wait for both matter plugs' watts before checking them

## v1.0.0 (2026-11-22)

### Changed

- chore: import the shelly home energy plugin source
- refactor: move the code into lib, and use the org package name, workflows and issue forms
- chore: name homebridge-plugins as the copyright holder in the licence
- chore: apply the org lint rules
- test: run the tests with vitest, and the plugin inside homebridge against a pretend meter
- fix(schema): list the name as required the json schema way
- fix: add the supports-hap and supports-matter keywords
- fix: stop reading test settings from environment variables
- fix: refuse addresses with a leading zero, which fetch reads as another address
- fix(web): limit wrong pins for the whole page, and ask for 6 or more characters
- fix: limit the size and number of backup uploads
- fix(matter): keep the matter controller's keys readable by the homebridge user only
- fix(web): only open the web page's port once a pin is set
- fix(web): end web page sign-ins after 180 days, as their cookie does
- fix: keep the settings page's socket in a private folder when the storage path is long
- fix: only run the plugin's own action names
- fix: keep a gen1 em or 3em clamp chosen on the settings page
- fix: end a learned appliance's run that goes on far longer than its usual ones
- fix: count past days by calendar day, so the spring clock change skips none
- fix: forget a saved reading time that is in the future
- fix: rename homekit tiles with updateDisplayName
- fix: remove cached tiles and outlets the plugin no longer has
- fix: stop asking for a child bridge when matter is on for the main bridge
- perf: save power steps with the readings every 5 minutes, not within 30 seconds
- fix: refuse backup appliance ids that javascript treats as special
- docs: use the org readme, and add claude and copilot instructions
- docs: add the shelly banner and plugin icon
- docs(schema): explain the meter reading and web page port settings
- chore(deps): dependency updates
