<p align="center">
   <a href="https://github.com/homebridge-plugins/homebridge-shelly-energy"><img alt="homebridge-shelly-energy" src="https://raw.githubusercontent.com/homebridge-plugins/homebridge-shelly-energy/latest/branding/Homebridge_x_Shelly.png" width="600px"></a>
</p>
<span align="center">

## homebridge-shelly-energy

Homebridge plugin that learns your appliances from a Shelly whole-house energy meter and shows each one in Apple Home

[![npm](https://img.shields.io/npm/v/@homebridge-plugins/homebridge-shelly-energy/latest?label=latest)](https://www.npmjs.com/package/@homebridge-plugins/homebridge-shelly-energy)
[![npm](https://img.shields.io/npm/v/@homebridge-plugins/homebridge-shelly-energy/beta?label=beta)](https://github.com/homebridge-plugins/homebridge-shelly-energy/wiki/Beta-Version)<br>
[![certified-by-homebridge](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/homebridge/plugins/latest/assets/badges/@homebridge-plugins/homebridge-shelly-energy.json&style=flat)](https://github.com/homebridge/plugins/wiki/Certified-by-Homebridge)<br>
[![npm](https://img.shields.io/npm/dt/@homebridge-plugins/homebridge-shelly-energy)](https://www.npmjs.com/package/@homebridge-plugins/homebridge-shelly-energy)
[![Discord](https://img.shields.io/discord/432663330281226270?color=728ED5&logo=discord&label=hb-discord)](https://discord.gg/bHjKNkN)

</span>

### Plugin Information

- This plugin reads one Shelly energy meter on your whole house (a Shelly EM, Pro EM, 3EM or Gen1 EM) and works out what is using power. The plugin:
  - learns your appliances from the power steps that repeat, and counts each one's runs and energy per day and per hour
  - can be taught an appliance: switch it on and off a few times, or record one whole wash cycle
  - shows each appliance in Apple Home as a **Matter outlet with live watts and energy**, plus an **Other appliances** outlet for the rest
  - reads Shelly plugs, relays and meters, and Matter plugs, for exact figures, and can find your Shellys on the network
  - keeps a **live connection** to Gen2 and newer Shellys, so each switch and change in watts arrives the moment it happens
  - learns each appliance's cycles (Eco, Quick…) and shows the time left in a run
  - can combine devices into one appliance (two lamps, or a hob on two circuits), and tells similar appliances apart by their power factor and start spike
  - works out the cost per day and per hour, by appliance or by room, a forecast for the month or bill (from the bill day you set) against an optional budget, and money-saving tips from your own readings
  - fills gaps in the readings (a restart, Wi-Fi dropping out) from the meter's own energy count, so the day's total still adds up, and on Gen2 and later meters puts it in the right hours from the meter's stored records
  - on a new install, shows the past days the meter still has (up to 60, depending on the model) as **Other appliances**
  - for homes with solar (Settings → Features → **Solar**, off by default; its week of savings and solar tips show with **Costs** on too): counts power sent back and credits it at your buy-back rate. With a second clamp on the inverter it also shows what the panels made, how much you used, and the best hours to run things. With the weather on too, it estimates tomorrow's solar. Apple Home's Energy view gets what came from the grid and what was sent back
  - can show HomeKit tiles for when an appliance is running, a **Cheap Power Now** tile, and alert tiles for an appliance running long or the month going over budget
  - can record a day of readings to a file, so recognition can be checked on your real data
  - forecasts the cost of each of the next seven days and shows how last week's forecast compared with what you used. Optionally it allows for the weather, using [Open-Meteo](https://open-meteo.com/) (off by default, free for non-commercial use)
  - can tell you in Apple Home when an appliance finishes or runs too long, and checks its figures against your power bill
  - keeps the extras in three groups you can switch on under Settings → Features: **Costs** (week ahead, weather, bill check, ways to save), **Alerts** (finished and running-too-long tiles) and **Advanced** (web page, recordings, recognition check). A new install starts with all three off. Solar is a fourth switch
- No account and no cloud. Your readings stay on your home network, and the plugin only reads: it never switches anything. The one exception to staying local is the weather option: if you turn it on, the town you search for and its position (to about 10 km) go to Open-Meteo.
- Everything is set up on the plugin's own page in the Homebridge UI. The same page can also be opened from a browser on your home network, behind a PIN, and can be set to view only.

### Prerequisites

- To use this plugin, you will need to already have:
  - [Node](https://nodejs.org): latest version of `v22`, `v24` or `v26` - any other major version is not supported.
  - [Homebridge](https://homebridge.io): `v2.4` or above, with Matter turned on for the bridge this plugin runs on - refer to link for more information and installation instructions.
  - A Shelly energy meter for the whole house, without a device password.
  - For live watts in the Home app: iOS `27` or above.

### Setup

- [Installation](https://github.com/homebridge-plugins/homebridge-shelly-energy/wiki/Installation)
- [Configuration](https://github.com/homebridge-plugins/homebridge-shelly-energy/wiki/Configuration)
- [Beta Version](https://github.com/homebridge-plugins/homebridge-shelly-energy/wiki/Beta-Version)
- [Node Version](https://github.com/homebridge-plugins/homebridge-shelly-energy/wiki/Node-Version)

### Features

- [Supported Devices](https://github.com/homebridge-plugins/homebridge-shelly-energy/wiki/Supported-Devices)
- [How It Learns](https://github.com/homebridge-plugins/homebridge-shelly-energy/wiki/How-It-Learns)
- [Apple Home Tiles](https://github.com/homebridge-plugins/homebridge-shelly-energy/wiki/Apple-Home-Tiles)
- [Matter Devices](https://github.com/homebridge-plugins/homebridge-shelly-energy/wiki/Matter-Devices)
- [Web Page](https://github.com/homebridge-plugins/homebridge-shelly-energy/wiki/Web-Page)
- [Privacy and Data](https://github.com/homebridge-plugins/homebridge-shelly-energy/wiki/Privacy-and-Data)

### Help/About

- [Common Errors](https://github.com/homebridge-plugins/homebridge-shelly-energy/wiki/Common-Errors)
- [Support Request](https://github.com/homebridge-plugins/homebridge-shelly-energy/issues/new/choose)
- [Changelog](https://github.com/homebridge-plugins/homebridge-shelly-energy/blob/latest/CHANGELOG.md)

### Credits

- To [@Wazza151](https://github.com/Wazza151): the creator of this plugin.
- To the creators/contributors of [homebridge-appliance-monitor](https://github.com/rummeyer/homebridge-appliance-monitor) (MIT), whose ideas the run learning of measured appliances is based on, and whose matter.js controller calls the Matter device reading follows.
- To the creators/contributors of [matter.js](https://github.com/matter-js/matter.js), which reads your Matter devices.
- To the creators/contributors of [homebridge-opower](https://github.com/tech4life2015/homebridge-opower) (Apache License 2.0), whose approach the whole-home meter follows.
- To Google's [Material Symbols](https://fonts.google.com/icons) (Apache License 2.0, see NOTICE), used for the appliance icons.
- To the creators/contributors of [Homebridge](https://homebridge.io) who make this plugin possible.

### Disclaimer

- I am in no way affiliated with Shelly and this plugin is a personal project that I maintain in my free time.
- Use this plugin entirely at your own risk - please see licence for more information.
