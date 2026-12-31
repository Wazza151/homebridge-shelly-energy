# Shelly Home Energy: user guide

A guide for new users of `@homebridge-plugins/homebridge-shelly-energy`.

> Written for **v1.2.0 (pending release)**. Some features here are not in earlier versions. Screenshots use made-up data.

## Contents

1. [What it does](#1-what-it-does)
2. [What you need](#2-what-you-need)
3. [Install and first set-up](#3-install-and-first-set-up)
4. [Finding your way around](#4-finding-your-way-around)
5. [Your first two weeks](#5-your-first-two-weeks)
6. [Appliances](#6-appliances)
7. [Plugs and other devices](#7-plugs-and-other-devices)
8. [In Apple Home](#8-in-apple-home)
9. [Feature switches](#9-feature-switches)
10. [Costs](#10-costs)
11. [Solar](#11-solar)
12. [Clean power](#12-clean-power)
13. [Web page](#13-web-page)
14. [Your data](#14-your-data)
15. [Getting better accuracy](#15-getting-better-accuracy)
16. [Troubleshooting](#16-troubleshooting)
17. [Questions and answers](#17-questions-and-answers)

---

## 1. What it does

<img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/pr-images/clean/what-it-does.png" alt="The plugin reads your meter and plugs, works out what's on, what it's doing, the time left, energy and cost, and shows it in Apple Home and on its own page" width="700">

Costs, alerts, solar and clean power are optional and start switched off: see [Feature switches](#9-feature-switches).

A Shelly energy meter on your main supply measures what the whole house is using. The plugin watches that one number. When it steps up or down, the plugin works out which appliance switched, then keeps each appliance's runs, energy and cost.

- Each appliance appears in Apple Home as an outlet with watts and energy.
- It says what an appliance is doing, such as heating, spinning or defrosting.
- Whatever it can't place shows as **Other appliances**, so the parts add up to the whole.
- It **only reads**. It never switches anything on or off.
- No account and no cloud are needed. Weather and clean power are optional extras that use the internet.

**Be realistic about one meter.** The whole-house total comes straight from the meter. The split between appliances is an estimate. Appliances with their own Shelly or Matter plug are measured, not guessed.

## 2. What you need

| Need | Detail |
|---|---|
| Homebridge | 2.4 or later, with **Matter** on for this plugin's bridge |
| Node.js | 22, 24 or 26 |
| Meter | Shelly EM, Pro EM, 3EM or Gen1 EM, **without a device password** |
| Network | Meter and Homebridge on the same home network |
| Whole-home meter in Apple Home | Homebridge 2.5 or later and iOS 27 |
| Live watts in the Home app | iOS 27 or later |
| Each appliance listed in the Energy view | iOS 27.3 or later, on your home hub too |
| Running tiles and alerts | **HomeKit** on for this plugin's bridge too |

**North America:** the supply is two 120 V halves. Put a clamp on each and choose **All clamps added together** under **Which reading**. With one clamp, half the home is missed. If a clamp's watts show with a minus, have it turned round.

Have the meter fitted by a qualified electrician. Give it a fixed IP address in your router so it doesn't move.

## 3. Install and first set-up

1. In the Homebridge UI, open **Plugins**, search for **Shelly Energy** and install `@homebridge-plugins/homebridge-shelly-energy`.
2. Open the plugin's page and press **Set up the plugin**. It gets a bridge of its own, with **Matter** and **HomeKit** both on.
3. **Restart Homebridge.**
4. In the Home app choose **+ → Add Accessory** and add the plugin's bridge **twice**, with the two pairing codes Homebridge shows for it:
   - the **Matter** code, for the outlets with watts
   - the **HomeKit** code, for the taps with the time left, and alerts
5. Back on the plugin's page: **Settings → Whole-house meter**.
   - **Address:** the meter's IP address or `.local` name, for example `192.168.1.50`.
   - **Which reading:** the clamp on your main incoming supply, or all clamps added together.
   - **Smallest step:** leave at 40 W to begin with. Lower finds more, but picks up more noise.
6. Press **Save**. The line at the top of the page should show the meter connected.

To turn Matter or HomeKit off or on later: Plugins tab → the plugin's **⋮** menu → **Child Bridge Config**. An install from before version 1.2 keeps the settings it had.

On Gen2 and later meters, a new install also shows past days the meter still holds (up to 60, depending on the model) as **Other appliances**.

The **Save** at the bottom of the Homebridge window is greyed out while the plugin is running. Each card on the page has its own **Save**.

## 4. Finding your way around

The page has three sections.

| Section | What's in it |
|---|---|
| **Today** | Things needing attention, getting started list, today's figures, live power, cleaner hours, energy history, week ahead, ways to save |
| **Appliances** | Add a device, Learn an appliance, Refine its guesses, things found but not set up, your appliances |
| **Settings** | Feature switches, then Home, Costs, Devices and System |

<img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/pr-images/clean/today-top.png" alt="Today section" width="600">

**Today** includes:
- **Needs attention** and **Next steps:** tap a line to go to it, or ✕ to dismiss it.
- **Figures:** cost and kWh today, this month so far, "always on" power and what's unexplained now.
- **Power today:** a live dial and graph, with yesterday for comparison.
- **Cleaner hours today:** with Clean power on ([section 12](#12-clean-power)).
- **Energy:** Day, Week, Month, 6 months or Year. **Where it went** can be shown by appliance, by room, or as a flow diagram.
- **Last 7 days by hour:** darker squares mean more use or cost.

## 5. Your first two weeks

The **Getting started** list on the Today section tracks these for you.

**Day 1**
1. Connect the meter.
2. Add any Shellys or Matter plugs you already own ([section 7](#7-plugs-and-other-devices)).
3. Enter your electricity plan ([section 10](#10-costs)).
4. Teach the things you can switch yourself: kettle, toaster, microwave, oven, heaters ([section 6](#6-appliances)).

**Days 2 to 5**

5. Name the fridge when it appears under **Found, not set up yet**.
6. Record a whole cycle of the washing machine and dishwasher.

**Week 1 onwards**

7. Name other repeating steps you recognise.
8. Now and then use **Refine its guesses**.

**After 14 days** the week-ahead forecast starts.

## 6. Appliances

<img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/pr-images/flow/appliances.png" alt="Appliances section" width="600">

### Teach one (Learn an appliance)

Press **Learn an appliance**, give it a name, icon and room, then choose:

- **Switch it on and off** (kettle, heater, oven): switch it on, wait about 15 seconds, switch it off and wait again. Do this 3 times, then press **Done**.
- **Record one whole cycle** (washing machine, dishwasher): start the cycle, let it finish, then press **Done**.

While teaching, try not to switch anything else big. **Name the fridge first** if you can, so its starts aren't recorded as part of a wash cycle.

One cycle is enough: a drum that turns differently each time no longer stops it being recognised.

An appliance taught by a whole cycle is recognised after it finishes. It has no live watts and no outlet in Apple Home, but it can have a "Finished" alert.

<img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/pr-images/flow/learn.png" alt="Learn an appliance" width="600">

### Name a repeating step

The plugin lists power steps it keeps seeing, for example "1200 W, seen 16×". Press **Name it** if you know what it is, **Yes** to accept a suggestion, or ✕ to dismiss the suggestion. A suggestion is only a guess.

### Name heaters by what they are

Include **kettle**, **toaster**, **microwave**, **oven**, **dryer** or **jug** in the name. The plugin then matches their size more closely. A kettle or toaster "run" over 20 minutes, or a microwave over 45, is treated as a mistake and returned to Other appliances. Similarly, names like **Heat pump**, **Air con** or **EV charger** are treated as loads that vary.

### What it's doing

Beside its watts, a running appliance shows what it's doing.

<img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/pr-images/clean/appliances-doing.png" alt="Appliances showing what they are doing" width="600">

| Appliance | What it can show |
|---|---|
| Washing machine | Heating, Washing, Spinning, Pausing |
| Dishwasher | Heating, Washing, Pausing, Drying |
| Dryer | Drying, Pausing |
| Fridge, freezer | Cooling, Defrosting, Resting |
| Oven | Preheating, At temperature |
| Cooktop | Cooking, Simmering |
| Bread maker | Kneading, Rising, Baking, Keeping warm |
| EV charger | Charging, Topping up |
| Hot water cylinder | Heating, Up to temperature |
| Spa | Heating, Filtering |

Coffee makers, microwaves, heat pumps, TVs, 3D printers and robot vacuums have their own words too.

- **It goes by the name and icon,** so call a washing machine a washing machine, not "Bosch". Other languages work too: see [Names in your language](#names-in-your-language).
- **The detail needs its own plug,** or a spare clamp on its circuit. One recognised from the whole house shows less, often one word such as Heating or Running.
- **Spinning and defrosting are learned** from its first few runs.

**Time left** shows once the plugin knows the cycle. A long pause, such as a dishwasher drying, no longer ends the run early. If your dishwasher dries quietly and then pumps out, it learns that ending after about three runs. No time is shown for appliances that don't run programmes, or whose runs are all different.

### Names in your language

Name an appliance in your own language and the plugin still knows what it is. The name always stays as you typed it.

It knows appliance names in **English, German, French, Spanish, Italian, Dutch, Portuguese, Swedish, Norwegian and Danish**.

<img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/pr-images/clean/languages.png" alt="Appliances named in six languages" width="600">

(The rooms in this picture are named after languages only to show which is which.)

| You type | It's treated as | It can show |
|---|---|---|
| Geschirrspüler | Dishwasher | Heating, Washing, Drying, and a tap with the time left |
| Lavadora | Washing machine | Heating, Washing, Spinning, and a tap with the time left |
| Koelkast | Fridge | Cooling, Defrosting, Resting |
| Kühlschranklicht | A light, not a fridge | On |

- **There's no setting for it.** All ten languages work at once, so you can mix them.
- **Nothing is sent online.** The word list is part of the plugin.
- **Choose the icon yourself.** It isn't changed to match the name.
- **It only says "Running"?** It may not know that word. Choose the matching icon, such as the washing machine, and it works the same. This is also the way for any other language.
- **The page itself is in English,** including words such as Washing and Drying.

### Refine its guesses

Shows recent switches and who the plugin gave them to. Press **Right** or **Wrong**. Your answers help it tell similar appliances apart.

### Edit an appliance

Press **Edit** on any appliance.

| Setting | What it does |
|---|---|
| Name, icon, room | How it shows here and in Apple Home |
| Matter outlet | Show it in Apple Home with watts and energy, or not |
| Outlet shows On | While running, through short pauses, or always (fridge, freezer) |
| Running tile (HomeKit) | An extra tile that shows when it runs: faucet (with the time left), switch, light, fan and others. The one that suits it is suggested |
| Copies of the running tile | One for each room you want it in |
| Alert | When it finishes, or runs far longer than usual |
| Varies while it runs | For heat pumps, air conditioners and EV chargers |
| Measure it with a device | Link a plug or relay so it is measured |
| Refresh in Apple Home | If the outlet shows no watts |
| Forget | Removes it and its tiles. Its energy stays in the daily totals |

**Devices that make one thing** (two lamps as "Study lights") can be combined with **Add another device to it**.

## 7. Plugs and other devices

A device with its own reading gives exact figures for that appliance.

**Supported:** Wi-Fi Shellys that measure power or switch (Gen1 to Gen4, including HomeKit firmware): plugs, relays, dimmers, shutter controllers and EM meters. Shellys with a password can't be read. Matter devices can be added too.

**Add a Shelly:** Appliances → **+ Add a device** → **Find Shellys on this network** (about 10 seconds), or type its address.

**Add a Matter device:** in the Home app open the device's settings → **Turn On Pairing Mode**, copy the code, then enter a name and the code on the plugin page. The device stays in Apple Home; the plugin only reads it.

Then, under **Found, not set up yet**, press **Track** (or **Hide** if it isn't an appliance). A device that only reports on or off has its watts learned from the meter: switch it a few times while little else is running.

## 8. In Apple Home

### Your energy in Apple Home

The plugin sends your energy to Apple Home's **Energy view**, so you can see the whole house and each appliance there.

<img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/pr-images/clean/energy-flow.png" alt="How energy goes from your meter and plugs, through the plugin, into Apple Home" width="800">

| In the Energy view | What it means |
|---|---|
| Home Meter | The whole house, straight from your Shelly meter: watts now and energy used. With Solar on, also the energy sent back to the grid |
| Each appliance | Its watts now and energy used. Exact if it has its own plug, otherwise the plugin's estimate |
| Other appliances | Everything the plugin hasn't matched to an appliance |

**What you need**

| To see | You need |
|---|---|
| Live watts on each appliance's tile | iOS 27 or later |
| The whole house | iOS 27 or later, and Homebridge 2.5 or later |
| Each appliance listed on its own in the Energy view | iOS 27.3 or later, on your iPhone and your home hub |

**Good to know**
- **Before iOS 27.3,** the Energy view counts your appliances in the home's total but doesn't list them one by one.
- **Apple Home's history starts the day you add the plugin.** Earlier days your meter still holds are on the plugin's own page.
- **Costs, CO₂ and the cleaner hours graph** are on the plugin's page only.
- **A plug you track starts without an outlet,** because it may already be in Apple Home. If it isn't there, open **Edit** and set **Matter outlet** to Yes. If it is, leave it at No so it isn't there twice.
- **An appliance taught by a whole cycle** isn't in the Energy view, as it has no live watts. Its use is part of Other appliances there until it has its own plug.
- **It comes over Matter,** so add the plugin's bridge with its **Matter** code ([section 3](#3-install-and-first-set-up)).

### Everything it adds

| Item | What it is | Needs |
|---|---|---|
| One outlet per appliance | On while running, with watts and energy | Matter |
| Other appliances outlet | Everything not explained | Matter |
| Home Meter | The whole house in the Energy view; with Solar, also energy sent back | Matter, Homebridge 2.5, iOS 27 |
| Tap with the time left | A faucet tile that counts down the run, up to 4 hours. Added by itself for a washing machine or dishwasher | HomeKit |
| Running tiles | A visual "it's running" tile for any appliance | HomeKit |
| "Finished" sensor | On for 5 minutes after a run | HomeKit, Alerts on |
| "Running long" sensor | On at twice the usual run and at least 30 minutes over | HomeKit, Alerts on |
| Cheap Power Now | On in your cheapest hours, or with spare solar | HomeKit |
| Clean Power Now | On in the grid's cleaner hours | HomeKit, Clean power on |
| Over Budget | On while the bill is heading over budget | HomeKit |

**The tap with the time left:** when you name a washing machine or dishwasher, untick it if you don't want it. For ones you already have, press the offer under **Next steps**. It can't start or stop the machine, and it only says "running" until the plugin has seen the cycle about twice.

**Notifications:** turn on a sensor under **Settings → Notifications**, then in the Home app open that sensor's settings and switch its notifications on.

A "Finished" alert waits five quiet minutes, so an oven or heater clicking on and off doesn't notify you repeatedly. Kettle, toaster and microwave alerts are immediate.

**If the Shelly can't be read,** outlets show no watts after about 15 seconds and **No Response** after about 90, rather than old readings. They come back when it answers.

**Tips**
- If a new appliance hasn't appeared after 5 minutes, restart your home hub.
- An outlet can look like a light and keep its watts: open its settings in the Home app, then **Show As** → **Light**.
- Uninstalling the plugin with the option to remove its data also unpairs its bridge, and you lose its rooms and automations.

**Automations:** Cheap Power Now and Clean Power Now can start your own automations, for example a plug or a scene. The plugin itself switches nothing.

## 9. Feature switches

**Settings → Features.** A new install starts with all five off. Turning one off hides it and keeps its settings.

| Switch | Adds |
|---|---|
| **Costs** | Week ahead, weather, bill check, ways to save |
| **Alerts** | "Finished" and "running too long" tiles |
| **Advanced** | Web page, recordings, recognition check |
| **Solar** | Power sent back, buy-back credit, self-use |
| **Clean power** | The grid's cleaner hours, the CO₂ your power makes |

<img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/pr-images/clean/features.png" alt="The Features switches" width="600">

## 10. Costs

### Electricity plan (Settings → Electricity plan)

- **Energy company:** optional. It can be added to the Home Meter's name.
- **Plan:** *One rate all day*, or *Day and night rates*. With day and night you can add other rates, such as a peak or weekend rate.
- **Daily fixed charge, tax, currency symbol:** copy these from your bill. Say whether your prices already include tax.
- **Starts on day:** the day your bill period begins.
- **Budget:** optional, per bill.

### Week ahead

A forecast of kWh and cost for the next seven days, once it has 14 days of readings. It also compares last week's forecast with what you used.

### Weather (optional, off by default)

**Settings → Weather for the forecast:** enter your town, press **Find**, choose the place, tick **Use it in the forecast** and save. It takes a couple of weeks to learn how your use follows the weather. Data comes from [Open-Meteo](https://open-meteo.com/), which is free for non-commercial use.

### Bill check

Enter a bill's first and last day, its amount and (optionally) kWh. The plugin shows how close its own figure came, using your current plan.

### Ways to save

Tips from your own readings, such as running an appliance in cheaper hours, or your "always on" power. ✕ hides a tip.

## 11. Solar

Turn on **Settings → Features → Solar**, then open **Settings → Solar**.

| Setting | What to enter |
|---|---|
| Buy-back rate | What you're paid per kWh sent back |
| Solar clamp | The second clamp on the same meter, on the inverter's output, if you have one |
| Main clamp fitted backwards | Tick if use shows as sent back |

| | Main clamp only | With a solar clamp |
|---|---|---|
| Power sent back, credit and net cost | Yes | Yes |
| What the panels made, how much you used | No | Yes |
| Best hours to run things | From power sent back | Yes |
| Appliances recognised while sending power back | No | Yes |
| Solar in the flow diagram and graph | Sent back only | Yes |
| Tomorrow's solar (needs weather on) | No | Yes, after 7 days |
| "What solar could save you" (needs Costs and weather) | No | Yes |

A solar clamp is strongly recommended if you want appliance figures during the day.

<img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/pr-images/flow/solar-today.png" alt="Today with solar" width="600">

**Cheap Power Now with solar:** it turns on after about 500 W has been going back for 2 minutes, and off after you've drawn more than 200 W from the grid for 5 minutes.

## 12. Clean power

Shows when the power on your grid makes the least CO₂, so you can run things then. It's off by default and needs a free key.

<img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/pr-images/clean/cleaner-hours.png" alt="Cleaner hours today" width="600">

### Set it up

1. Make a free account with [Electricity Maps](https://app.electricitymaps.com/).
2. In its settings, turn on access for home automation (it's called **Home Assistant** there) and choose your region.
3. Copy the key.
4. On the plugin page, turn on **Settings → Features → Clean power**, then open **Settings → Clean power**.
5. Type your country, press **Find**, and choose the region shown beside your key.
6. Paste the key. Tick **Clean Power Now** if you want the Apple Home tile, then **Save**.

<img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/pr-images/clean/clean-power-settings.png" alt="Clean power settings" width="600">

### What you get

| Where | What |
|---|---|
| Today | Today's cleaner hours, CO₂ per kWh now, and whether to run things or wait |
| Energy | The CO₂ from your grid power, and your biggest appliances |
| Solar | The CO₂ your panels kept off (needs a solar clamp) |
| Week ahead | Estimated CO₂ for the week (needs Costs) |
| Ways to save | Tips to move an appliance to cleaner hours, and what that does to the cost (needs Costs) |
| Apple Home | The **Clean Power Now** tile |

### Good to know

- **It needs three days first.** A free key gives only the hour you're in, so the plugin learns your grid's usual day. Faded bars are its own estimate.
- **Some grids hardly change** through the day. It then says there's no better time to wait for.
- **Cleaner isn't always cheaper.** The tips tell you when the two differ.
- **The key is for personal, non-commercial use,** and covers one region.
- **Your key stays private.** It isn't shown again on the page or put in the plugin's own backups. A full Homebridge backup does include it, so keep those private. **Forget it** removes it.

## 13. Web page

The same page in any browser on your home network. Turn on **Advanced**, then **Settings → Web page**.

1. Tick **Web page on**.
2. Set a PIN of at least 6 characters. The page only opens once a PIN is set.
3. Open `https://<homebridge-address>:8591`.

- It uses its own certificate, so each browser warns once.
- **View only** is on by default, and recommended for family.
- A sign-in lasts 30 days. Five wrong PINs make that device wait 10 minutes.
- It is for your home network only. Don't forward the port to the internet.
- Set `webPort` in the plugin config to change the port (0 turns the page off).

## 14. Your data

**Where it is:** on your Homebridge computer, in the `home-energy` folder of Homebridge's storage.

**What leaves your home:** nothing, unless you turn on one of these. Your readings are never sent.
- **Weather:** the town you search for, and its position to about 10 km, go to Open-Meteo.
- **Clean power:** your region and your key go to Electricity Maps.

**Saving:** readings are saved every few minutes, and changes you make within half a minute. Copies up to a day old are kept in case a file is damaged.

**Gaps:** after a restart or Wi-Fi drop, the missed energy is filled in from the meter's own count. Gen2 and later meters also let it be placed in the right hours.

**Backups:** Settings → Data → **Download a backup** or **Import a backup file**. The newest 10 are kept. A backup doesn't include the web PIN or the Electricity Maps key. A full Homebridge backup holds all of the plugin's saved data, so it includes the key: keep it private.

**Recordings (Advanced):** **Record 24 hours** captures readings for checking recognition. **Check recognition** scores how often switches went to the right appliance, using your plugs as the answer key.

## 15. Getting better accuracy

1. **Put plugs or clamps on the big heating machines first:** dishwasher, washing machine and dryer. This helps most, and not only for them: their heaters are easily taken for a kettle or an iron.
2. **Teach appliances** rather than waiting for them to be found.
3. **Teach the other big ones too.** An unnamed oven or dryer can be mistaken for something else.
4. Use **Refine its guesses** for the first week or two.
5. Forget and re-teach an appliance that keeps reading wrong.

**Harder cases**
- **Heat pumps and air conditioners** change power constantly and are often missed or misread.
- **Dishwashers** tend to read low.
- **Similar wattages** (for example a coffee maker and a cooktop) can be swapped.
- **Microwaves** switch on and off as they cook, and tend to read low.
- **Very small loads** below the smallest step aren't seen.

**What to expect.** In a 13-week test built from recordings of real appliances, energy shown as a share of what each really used (100% is perfect):

| Appliance | Meter only | With the fridge, dishwasher, washing machine and dryer on plugs |
|---|---|---|
| Those four | 43% to 83% | 99% to 100% |
| Kettle | 162% | 100% |
| Toaster | 118% | 96% |
| Cooktop | 83% | 87% |
| TV | 85% | 86% |
| Freezer | 96% | 77% |
| Coffee maker | 207% | 172% |
| Microwave | 21% | 15% |

The whole-house total isn't affected. The recordings are from Germany and were used without a real Shelly, so your home will differ.

## 16. Troubleshooting

| Problem | Try |
|---|---|
| Page says the plugin isn't running | Press **Set up the plugin**, then restart Homebridge |
| Meter not connected | Check the address, that it has no password, and that it's on the same network |
| Nothing appears in Apple Home | Turn **Matter** on for the plugin's bridge, restart, add the bridge in the Home app |
| Page says Matter didn't start | Another program is often using its port. Look for the Matter error in the Homebridge log, then restart |
| Outlets say No Response | The Shelly can't be read: check it's on and at the same address |
| No tap, running tiles or alerts | Turn **HomeKit** on for the bridge, and add it in the Home app with its HomeKit code too; for alerts turn on **Alerts** |
| The tap shows no time | It hasn't learned that cycle yet, or the appliance's runs are too different |
| Outlet shows no watts | Needs iOS 27; then **Edit → Refresh in Apple Home** |
| No Home Meter | Needs Homebridge 2.5, Matter on, and **Publish the whole-home meter** ticked |
| Use shows as "sent back" | Tick **It's fitted backwards** under Settings → Solar |
| An appliance reads too high | **Refine its guesses**, or forget and teach it again |
| An appliance reads too low | Teach it again while little else is on, or measure it with a plug |
| Recorded cycle not recognised | Forget it, name the fridge first, then record again |
| "Teaching has timed out" or "Not enough yet" | Start again, and switch at least twice with 10 seconds or more between |
| It doesn't say what an appliance is doing | Name it for what it is and choose its icon. The detail needs its own plug |
| No cleaner hours | They need three days. Check **Settings → Clean power** for a message |
| Clean power: the key isn't for that region | Choose the region shown beside your key at Electricity Maps |
| No week-ahead forecast | Turn on **Costs**; it needs 14 days of readings |

For help, check the Homebridge log first, then open an issue on GitHub. Remove addresses and other private details before posting logs or screenshots.

## 17. Questions and answers

**Does it control my appliances?** No. It only reads.

**Do I need smart plugs?** No, but they make the appliances they're on exact.

**Does it work without internet?** Yes. Only the optional weather and clean power need it.

**Why is "Other appliances" so large?** It holds everything not yet named: lights, standby, chargers and small items. It shrinks as you teach more.

**Do Apple Home automations still work if I rename an appliance?** Renaming keeps the tile. **Forget** removes it, along with automations that use it.

**Does it work in any country?** Yes. It reads the mains voltage from the Shelly and adjusts its guesses for 100–127 V or 220–240 V homes. The test recordings are all from a 230 V country, so guesses in 100–127 V homes are less proven.

**Is it in my language?** The page is in English. Appliance names work in ten languages: see [Names in your language](#names-in-your-language).

**Does Apple Home show my past usage?** Not from before you added the plugin ([section 8](#your-energy-in-apple-home)). The plugin's own page shows the history.

**What happens if Homebridge is off?** Nothing is lost from the meter's count. The gap is filled in when it starts again.
