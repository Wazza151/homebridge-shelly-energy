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
  - gives a washing machine or dishwasher a **tap that counts down the time left** (a HomeKit tile), and suggests a matching tile for others
  - knows appliance names in English, German, French, Spanish, Italian, Dutch, Portuguese, Swedish, Norwegian and Danish (the settings page itself is in English); in any other language, choose the appliance's icon
  - says what each appliance is doing: a washing machine heating or spinning, a fridge cooling or defrosting, an EV charging or topping up, a hot water cylinder heating or up to temperature, and more. The detail needs the appliance on its own Shelly or Matter plug, or a spare clamp of a Shelly on its circuit; one recognised from the whole house shows less, often one word such as Heating or Running
  - can combine devices into one appliance (two lamps, or a hob on two circuits), and tells similar appliances apart by their power factor and start spike
  - works out the cost per day and per hour, by appliance or by room, a forecast for the month or bill (from the bill day you set) against an optional budget, and money-saving tips from your own readings
  - fills gaps in the readings (a restart, Wi-Fi dropping out) from the meter's own energy count, so the day's total still adds up, and on Gen2 and later meters puts it in the right hours from the meter's stored records
  - on a new install, shows the past days the meter still has (up to 60, depending on the model) as **Other appliances**
  - for homes with solar (Settings → Features → **Solar**, off by default; its week of savings and solar tips show with **Costs** on too): counts power sent back and credits it at your buy-back rate. With a second clamp on the inverter it also shows what the panels made, how much you used, and the best hours to run things. With the weather on too, it estimates tomorrow's solar. Apple Home's Energy view gets what came from the grid and what was sent back
  - shows when your grid's power is cleanest (Settings → Features → **Clean power**, off by default): today's cleaner hours, the CO₂ your power makes, what your solar kept off, tips, and a **Clean Power Now** tile for automations. The figures come from [Electricity Maps](https://www.electricitymaps.com/), which covers most countries, with your own free key for personal use. A free key gives only the current hour, so the hours ahead are the plugin's own estimate and need 3 days first
  - can show HomeKit tiles for when an appliance is running, a **Cheap Power Now** tile, and alert tiles for an appliance running long or left on, a fridge or freezer on its own plug that has stopped, or the month going over budget
  - can record a day or a week of readings to a file, so recognition can be checked on your real data
  - forecasts the cost of each of the next seven days and shows how last week's forecast compared with what you used. Optionally it allows for the weather, using [Open-Meteo](https://open-meteo.com/) (off by default, free for non-commercial use)
  - can tell you in Apple Home when an appliance finishes or runs too long, and checks its figures against your power bill or your power company's usage file (New Zealand's EIEP 13A, Green Button or another CSV)
  - shows what a period cost against the one before, sums up your last month, prices your own days on another company's plan, and says whether a saving tip worked
  - for a home without panels, works out whether solar, and a battery, would pay off: the last year's real sunshine for your town ([Open-Meteo](https://open-meteo.com/)) beside what you used each hour, at your own prices, with pictures of how it works. A guide, not financial advice (Costs; off until you press the button, and it doesn't need the weather switched on)
  - keeps the extras in three groups you can switch on under Settings → Features: **Advanced** (web page, recordings, recognition check), **Alerts** (finished, running-too-long, left-on, not-running and too-much-on tiles) and **Costs** (last month, week ahead, weather, comparing plans, whether solar would pay, bill and usage check, ways to save). A new install starts with all three off. Solar and Clean power have switches of their own
- No account and no cloud needed. Your readings stay on your home network, and the plugin only reads: it never switches anything. There are three exceptions to staying local, all off by default. With the weather on, the town you search for and its position (to about 10 km) go to Open-Meteo. With clean power on, your region and your own key go to Electricity Maps; the key is never shown again on the page or put in the plugin's own backups. A full Homebridge backup holds all of the plugin's saved data, so it does include the key: keep those backups private. "Would solar or a battery pay off?" sends Open-Meteo the same rough position, with your roof's slope and direction. No readings are sent to either.
- Everything is set up on the plugin's own page in the Homebridge UI. The same page can also be opened from a browser on your home network, behind a PIN, and can be set to view only.

### Prerequisites

- To use this plugin, you will need to already have:
  - [Node](https://nodejs.org): latest version of `v22`, `v24` or `v26` - any other major version is not supported.
  - [Homebridge](https://homebridge.io): `v2.4` or above, with Matter turned on for the bridge this plugin runs on (**Set up the plugin** does this on a new install) - refer to link for more information and installation instructions.
  - A Shelly energy meter for the whole house, without a device password.
  - For live watts in the Home app: iOS `27` or above. For each appliance to be listed in its Energy view: iOS `27.3` or above.
  - For the whole-home meter in the Energy view: Homebridge `v2.5` or above.
- North America: the supply is two 120 V halves, so put a clamp on each and choose **All clamps added together** under **Which reading** in the settings. With one clamp, half the home is missed. If a clamp's watts show with a minus, turn it round

### Apple Home's Energy view

| | iOS 27 to 27.2 | iOS 27.3 or above |
| --- | --- | --- |
| Live watts on each appliance's tile | Yes | Yes |
| Whole-home use | Yes | Yes |
| Each appliance listed on its own in the Energy view | No | Yes |

- Homebridge accessories reach Apple Home through a bridge. Before iOS 27.3, the Energy view counted accessories behind a bridge in the home's total but didn't list them one by one. That was a limit in Apple Home, and nothing in the plugin needs changing: update your iPhone, and your home hub (Apple TV or HomePod) too.
- Apple Home's history starts when you add the plugin, because the plugin doesn't send it earlier days. The plugin's own page shows the past days your meter still has.

### Tips for Apple Home

- If a new appliance doesn't appear after about 5 minutes, restart your home hub (Apple TV or HomePod).
- **No Response** on an outlet or the home meter means the whole-house Shelly hasn't answered for more than about 90 seconds, so no old readings are shown. Check that it's on and connected to your network: they come back when it answers.
- An outlet can look like a light and still show its watts: in the Home app, open its settings and choose **Show As**, then **Light**.
- Uninstalling the plugin with the option to remove its data also unpairs its bridge from Apple Home, which loses the rooms and automations you set up. To keep them, leave that option off.

### Setup

- [Installation](https://github.com/homebridge-plugins/homebridge-shelly-energy/wiki/Installation)
- [User Guide](https://github.com/homebridge-plugins/homebridge-shelly-energy/wiki/User-Guide)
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
