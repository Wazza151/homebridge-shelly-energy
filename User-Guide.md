# Shelly Home Energy: user guide

A guide for new users of `@homebridge-plugins/homebridge-shelly-energy`.

> Written for **v1.2.0 (pending release, pull request #11)**. Some features here are not in earlier versions. Screenshots use made-up data.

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
12. [Web page](#12-web-page)
13. [Your data](#13-your-data)
14. [Getting better accuracy](#14-getting-better-accuracy)
15. [Troubleshooting](#15-troubleshooting)
16. [Questions and answers](#16-questions-and-answers)

---

## 1. What it does

A Shelly energy meter on your main supply measures what the whole house is using. The plugin watches that one number. When it steps up or down, the plugin works out which appliance switched, then keeps each appliance's runs, energy and cost.

- Each appliance appears in Apple Home as an outlet with watts and energy.
- Whatever it can't place shows as **Other appliances**, so the parts add up to the whole.
- It **only reads**. It never switches anything on or off.
- There is no account and no cloud.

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
| Running tiles and alerts | **HomeKit** on for this plugin's bridge too |

Have the meter fitted by a qualified electrician. Give it a fixed IP address in your router so it doesn't move.

## 3. Install and first set-up

1. In the Homebridge UI, open **Plugins**, search for **Shelly Energy** and install `@homebridge-plugins/homebridge-shelly-energy`.
2. Open the plugin's page. Press **Set up the plugin** (or **Save**) so it is added to `config.json`.
3. **Restart Homebridge.**
4. On the Plugins tab, open the plugin's **⋮** menu → **Bridge Settings**. Turn on its child bridge and **Matter** (and **HomeKit** if you want running tiles or alerts). Save.
5. **Restart Homebridge** again.
6. In the Home app choose **+ → Add Accessory** and use the pairing code shown for the bridge in Homebridge.
7. Back on the plugin's page: **Settings → Whole-house meter**.
   - **Address:** the meter's IP address or `.local` name, for example `192.168.1.50`.
   - **Which reading:** the clamp on your main incoming supply, or all clamps added together.
   - **Smallest step:** leave at 40 W to begin with. Lower finds more, but picks up more noise.
8. Press **Save**. The line at the top of the page should show the meter connected.

On Gen2 and later meters, a new install also shows past days the meter still holds (up to 60, depending on the model) as **Other appliances**.

## 4. Finding your way around

The page has three sections.

| Section | What's in it |
|---|---|
| **Today** | Things needing attention, getting started list, today's figures, live power, energy history, week ahead, ways to save |
| **Appliances** | Add a device, Learn an appliance, Refine its guesses, things found but not set up, your appliances |
| **Settings** | Feature switches, then Home, Costs, Devices and System |

<img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/pr-images/flow/today.png" alt="Today section" width="600">

**Today** includes:
- **Needs attention** and **Next steps:** tap a line to go to it, or ✕ to dismiss it.
- **Figures:** cost and kWh today, this month so far, "always on" power and what's unexplained now.
- **Power today:** a live dial and graph, with yesterday for comparison.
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

An appliance taught by a whole cycle is recognised after it finishes. It has no live watts and no outlet in Apple Home, but it can have a "Finished" alert.

<img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/pr-images/flow/learn.png" alt="Learn an appliance" width="600">

### Name a repeating step

The plugin lists power steps it keeps seeing, for example "1200 W, seen 16×". Press **Name it** if you know what it is, **Yes** to accept a suggestion, or ✕ to dismiss the suggestion. A suggestion is only a guess.

### Name heaters by what they are

Include **kettle**, **toaster**, **microwave**, **oven**, **dryer** or **jug** in the name. The plugin then matches their size more closely. A kettle or toaster "run" over 20 minutes, or a microwave over 45, is treated as a mistake and returned to Other appliances. Similarly, names like **Heat pump**, **Air con** or **EV charger** are treated as loads that vary.

### Refine its guesses

Shows recent switches and who the plugin gave them to. Press **Right** or **Wrong**. Your answers help it tell similar appliances apart.

### Edit an appliance

Press **Edit** on any appliance.

| Setting | What it does |
|---|---|
| Name, icon, room | How it shows here and in Apple Home |
| Matter outlet | Show it in Apple Home with watts and energy, or not |
| Outlet shows On | While running, through short pauses, or always (fridge, freezer) |
| Running tile (HomeKit) | An extra tile that shows when it runs: faucet, switch, light, fan and others |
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

| Item | What it is | Needs |
|---|---|---|
| One outlet per appliance | On while running, with watts and energy | Matter |
| Other appliances outlet | Everything not explained | Matter |
| Home Meter | The whole house in the Energy view; with Solar, also energy sent back | Matter, Homebridge 2.5, iOS 27 |
| Running tiles | A visual "it's running" tile | HomeKit |
| "Finished" sensor | On for 5 minutes after a run | HomeKit, Alerts on |
| "Running long" sensor | On at twice the usual run and at least 30 minutes over | HomeKit, Alerts on |
| Cheap Power Now | On in your cheapest hours, or with spare solar | HomeKit |
| Over Budget | On while the bill is heading over budget | HomeKit |

**Notifications:** turn on a sensor under **Settings → Notifications**, then in the Home app open that sensor's settings and switch its notifications on.

A "Finished" alert waits five quiet minutes, so an oven or heater clicking on and off doesn't notify you repeatedly. Kettle, toaster and microwave alerts are immediate.

**Automations:** Cheap Power Now can start your own automations, for example a plug or a scene. The plugin itself switches nothing.

## 9. Feature switches

**Settings → Features.** A new install starts with all four off. Turning one off hides it and keeps its settings.

| Switch | Adds |
|---|---|
| **Costs** | Week ahead, weather, bill check, ways to save |
| **Alerts** | "Finished" and "running too long" tiles |
| **Advanced** | Web page, recordings, recognition check |
| **Solar** | Power sent back, buy-back credit, self-use |

<img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/pr-images/flow/settings.png" alt="Settings section" width="600">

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

## 12. Web page

The same page in any browser on your home network. Turn on **Advanced**, then **Settings → Web page**.

1. Tick **Web page on**.
2. Set a PIN of at least 6 characters. The page only opens once a PIN is set.
3. Open `https://<homebridge-address>:8591`.

- It uses its own certificate, so each browser warns once.
- **View only** is on by default, and recommended for family.
- A sign-in lasts 30 days. Five wrong PINs make that device wait 10 minutes.
- It is for your home network only. Don't forward the port to the internet.
- Set `webPort` in the plugin config to change the port (0 turns the page off).

## 13. Your data

**Where it is:** on your Homebridge computer, in the `home-energy` folder of Homebridge's storage.

**What leaves your home:** nothing, unless you turn weather on. Then the town you search for, and its position to about 10 km, go to Open-Meteo.

**Saving:** readings are saved every few minutes, and changes you make within half a minute. Copies up to a day old are kept in case a file is damaged.

**Gaps:** after a restart or Wi-Fi drop, the missed energy is filled in from the meter's own count. Gen2 and later meters also let it be placed in the right hours.

**Backups:** Settings → Data → **Download a backup** or **Import a backup file**. The newest 10 are kept. A backup doesn't include the web PIN.

**Recordings (Advanced):** **Record 24 hours** captures readings for checking recognition. **Check recognition** scores how often switches went to the right appliance, using your plugs as the answer key.

## 14. Getting better accuracy

1. **Measure the big and awkward ones with a plug or their own clamp:** heat pump, dishwasher, fridge. This helps most.
2. **Teach appliances** rather than waiting for them to be found.
3. **Teach the other big ones too.** An unnamed oven or dryer can be mistaken for something else.
4. Use **Refine its guesses** for the first week or two.
5. Forget and re-teach an appliance that keeps reading wrong.

**Harder cases**
- **Heat pumps and air conditioners** change power constantly and are often missed or misread.
- **Dishwashers** tend to read low.
- **Similar wattages** (for example oven and dryer) can be swapped.
- **Very small loads** below the smallest step aren't seen.

In simulations with a made-up household, whole-house totals matched exactly, while appliance figures were often close and sometimes well out. Real homes will differ.

## 15. Troubleshooting

| Problem | Try |
|---|---|
| Page says the plugin isn't running | Press **Set up the plugin**, restart Homebridge, turn on the child bridge |
| Meter not connected | Check the address, that it has no password, and that it's on the same network |
| Nothing appears in Apple Home | Turn **Matter** on for the plugin's bridge, restart, add the bridge in the Home app |
| No running tiles or alerts | Turn **HomeKit** on for the bridge; for alerts turn on **Alerts** |
| Outlet shows no watts | Needs iOS 27; then **Edit → Refresh in Apple Home** |
| No Home Meter | Needs Homebridge 2.5, Matter on, and **Publish the whole-home meter** ticked |
| Use shows as "sent back" | Tick **It's fitted backwards** under Settings → Solar |
| An appliance reads too high | **Refine its guesses**, or forget and teach it again |
| An appliance reads too low | Teach it again while little else is on, or measure it with a plug |
| Recorded cycle not recognised | Forget it, name the fridge first, then record again |
| "Teaching has timed out" or "Not enough yet" | Start again, and switch at least twice with 10 seconds or more between |
| No week-ahead forecast | Turn on **Costs**; it needs 14 days of readings |

For help, check the Homebridge log first, then open an issue on GitHub. Remove addresses and other private details before posting logs or screenshots.

## 16. Questions and answers

**Does it control my appliances?** No. It only reads.

**Do I need smart plugs?** No, but they make the appliances they're on exact.

**Does it work without internet?** Yes. Only the optional weather needs it.

**Why is "Other appliances" so large?** It holds everything not yet named: lights, standby, chargers and small items. It shrinks as you teach more.

**Do Apple Home automations still work if I rename an appliance?** Renaming keeps the tile. **Forget** removes it, along with automations that use it.

**Does Apple Home show my past usage?** No. The plugin's own page shows the history.

**What happens if Homebridge is off?** Nothing is lost from the meter's count. The gap is filled in when it starts again.
