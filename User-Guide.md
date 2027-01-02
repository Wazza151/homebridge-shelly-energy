## User Guide

A guide for new users of this plugin, written by [@Wazza151](https://github.com/Wazza151), who created it.

> This guide is for `v1.2.0` and above. Earlier versions don't have all of these features. The screenshots use made-up data.

**New here?** Read [1](#1-what-it-does) to [4](#4-your-first-two-weeks) in order. Everything after that is there for when you need it. Lines with a small arrow open to show more.

| Start here | Everyday use | Optional extras | Look it up |
|---|---|---|---|
| [1. What it does](#1-what-it-does) | [5. Finding your way around](#5-finding-your-way-around) | [10. Costs](#10-costs) | [14. Your data](#14-your-data) |
| [2. Before you start](#2-before-you-start) | [6. Appliances](#6-appliances) | [11. Solar](#11-solar) | [15. Getting better accuracy](#15-getting-better-accuracy) |
| [3. Set it up](#3-set-it-up) | [7. Plugs and Matter devices](#7-plugs-and-matter-devices) | [12. Clean power](#12-clean-power) | [16. Troubleshooting](#16-troubleshooting) |
| [4. Your first two weeks](#4-your-first-two-weeks) | [8. In Apple Home](#8-in-apple-home) | [13. Web page](#13-web-page) | [17. Questions and answers](#17-questions-and-answers) |
| | [9. Feature switches](#9-feature-switches) | | |

---

## 1. What it does

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/what-it-does.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/what-it-does.png" alt="The plugin reads your meter, plugs and optional online extras, works out what's on, what it's doing, the time left, energy and cost, and shows it in Apple Home and on its own page" width="800"></picture>

A Shelly energy meter measures what your whole house is using. The plugin watches that one number. When it steps up or down, the plugin works out which appliance switched on or off, then keeps track of its energy and cost.

- **It only reads.** It never switches anything on or off.
- **No account or cloud.** Weather, sunshine for the solar question, and clean power are optional extras that use the internet.
- **It all adds up.** Whatever it can't place shows as **Other appliances**.

**Be realistic about one meter.** The whole-house total comes straight from the meter. The split between appliances is an estimate. Appliances with their own Shelly or Matter plug are measured, not guessed.

<details>
<summary><b>Words you'll meet</b></summary>

| Word | What it means |
|---|---|
| Clamp | The ring on your meter that goes round a cable and measures its power |
| Bridge | One thing that brings several devices into Apple Home. Homebridge is one, this plugin has one of its own, and so do some makers' hubs |
| Matter and HomeKit | The two ways into Apple Home. Matter carries energy; HomeKit carries taps, tiles and alerts |
| Outlet, tile | How an appliance looks in Apple Home |
| Step | A jump in your home's power when something switches on or off |
| Cycle | One whole run of a machine, such as a wash |
| Always on | What your home uses even when nothing seems to be running |
| Buy-back rate | What you're paid for solar power you send to the grid |

</details>

## 2. Before you start

**You need these four:**

- [ ] A **Shelly energy meter**, fitted by a qualified electrician: EM, Pro EM, 3EM or Gen1 EM, **without a device password**
- [ ] **Homebridge 2.4 or later**, on Node.js 22, 24 or 26
- [ ] The meter and Homebridge on the **same home network**
- [ ] The **meter's address**. The Shelly app shows it in the device's settings, and your router lists it too. It looks like `192.168.1.50`

**Tip:** ask your router to always give the meter the same address, so it doesn't move.

**For everything in Apple Home,** you also need:

| To see | You need |
|---|---|
| Live watts | iOS 27 or later |
| The whole house (Home Meter) | iOS 27 or later, and Homebridge 2.5 or later |
| Each appliance listed in the Energy view | iOS 27.3 or later, on your home hub too |

**North America:** the supply is two 120 V halves. Put a clamp on each and choose **All clamps added together** under **Which reading**. With one clamp, half the home is missed. If a clamp's watts show with a minus, have it turned round.

## 3. Set it up

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/setup-steps.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/setup-steps.png" alt="Five steps: install, set up, add to Apple Home, enter your meter, done" width="800"></picture>

**1. Install.** In the Homebridge UI, open **Plugins**, search for **Shelly Energy** and install `@homebridge-plugins/homebridge-shelly-energy`.

**2. Set up.** Open the plugin's page and press **Set up the plugin**. Then **restart Homebridge**.

**3. Add it to Apple Home, twice.** It has two codes, and you need both:

   1. In Homebridge, open **Plugins** and press the small **QR code symbol** on the plugin's tile. The **HomeKit** code is shown first. Scroll down for the **Matter** code.
   2. In the Home app, press **+ → Add Accessory** and scan the **Matter** code. This one brings the energy.
   3. Do the same again with the **HomeKit** code. This one brings the time left and the alerts.

   If the Home app says it isn't a certified accessory, choose **Add Anyway**. That's normal for Homebridge.

**4. Enter your meter.** On the plugin's page, open **Settings → Whole-house meter**:

   - **Address:** your meter's address.
   - **Which reading:** the clamp on your main incoming supply, or all clamps added together.
   - **Smallest step:** leave it at 40 W.

   Press the **Save** on that card. The one at the bottom of the Homebridge window stays grey, and isn't needed.

**5. Check it.** The **Shelly** light at the top of the page turns green. You're connected.

Something not right? See [Troubleshooting](#16-troubleshooting).

<details>
<summary><b>More about setting up</b></summary>

- **The plugin gets a bridge of its own,** with Matter and HomeKit both on already.
- **Turning Matter or HomeKit off or on later:** Plugins → the plugin's **⋮** menu → **Child Bridge Config**. An install from before version 1.2 keeps the settings it had.
- **Smallest step:** lower finds more, but picks up more noise.
- **Past days:** on Gen2 and later meters, a new install also shows past days the meter still holds (up to 60, depending on the model) as **Other appliances**.
- **Instead of an address** you can type the meter's `.local` name.

</details>

## 4. Your first two weeks

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/first-two-weeks.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/first-two-weeks.png" alt="Day 1: connect the meter, add plugs, type in your prices, teach the kettle and oven. Days 2 to 5: name the fridge, record a wash and a dishwasher cycle. After that: name what you recognise and check its guesses" width="800"></picture>

**Day 1**

1. Connect the meter ([section 3](#3-set-it-up)).
2. Add any Shellys, Matter plugs or Matter bridges you already own ([section 7](#7-plugs-and-matter-devices)).
3. Type in your power prices ([section 10](#10-costs)).
4. Teach the things you can switch yourself: kettle, toaster, microwave, oven, heaters ([section 6](#6-appliances)).

**Days 2 to 5**

5. Name the fridge when it appears under **Found, not set up yet**.
6. Record one whole cycle of the washing machine, and one of the dishwasher.

**After that**

7. Name other repeating steps you recognise.
8. Now and then, use **Refine its guesses**.

With **Costs** switched on, ways to save start after 3 days and the week ahead after 14.

**Don't worry if "Other appliances" is large at first.** It shrinks as you teach more. The **Getting started** list on the Today section keeps track for you. Once you have figures it's one line: tap **Show** to open it.

## 5. Finding your way around

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/page-map.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/page-map.png" alt="Three lights along the top, then three sections: Today, Appliances and Settings" width="800"></picture>

**Three green lights** along the top mean everything is connected. **ⓘ More about this** opens a longer note wherever you see it.

<details>
<summary><b>What the lights mean</b></summary>

| Light | Green | Amber | Red |
|---|---|---|---|
| **Shelly** | Readings are coming in | Connecting | It isn't answering |
| **Matter** | On for this plugin's bridge | | Off, or it didn't start |
| **Apple Home** | Apple Home has added this plugin's bridge | Only the HomeKit side is added, or it can't tell yet | Not added yet |

Hold the pointer over **Apple Home** to see why. The same light is on **Settings → Whole-home meter in Apple Home**. It comes from Homebridge's own record of which apps have added the bridge, and follows it within about 10 seconds. It can't tell whether your home hub is switched off.

</details>

### Today: the house right now

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/at-a-glance.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/at-a-glance.png" alt="At a glance: cost today, this month so far, and a live picture of the house" width="600"></picture>

- **The figures** along the top: cost and kWh today, this month so far, "always on" power, and what's unexplained now.
- **The house:** the dots move the way the power is going. A thicker line means more power. What's running is beside it.
- **Needs attention** and **Next steps:** tap a line to go to it, or ✕ to dismiss it.

<details>
<summary><b>More about the house picture</b></summary>

- The purple line may be another colour for you: it follows your Homebridge theme.
- Green is from your panels, amber is power sent back, and your theme's colour is power you buy.
- A sentence says what's happening, such as "The sun is covering about 32%". Today's peak is under it.
- With Clean power on, a leaf on the pole means the grid is in one of its cleaner hours. Tap the line beside the house to see them.
- With Solar on, it also gives the best time to run things, and tomorrow's solar once the weather is on.
- With solar but no clamp on it, the picture can't tell what your panels make.
- A battery isn't shown, because the plugin can't read one yet.
- With Solar on, the figures also show what your panels made today, or what went back to the grid if there's no clamp on the inverter.

</details>

### Energy: where it went

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/energy.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/energy.png" alt="The Energy card: a week beside the week before, each day, what changed, and the hours" width="600"></picture>

| Tab | What it shows |
|---|---|
| **Overview** | A day, week, month, 6 months or year beside the one before, and which appliances went up (amber) or down (green) |
| **Appliances** | Where it went: by appliance, by room, or as a flow |
| **Cleaner hours** | When your grid is cleanest. Needs Clean power on ([section 12](#12-clean-power)) |
| **Week ahead** | The next seven days. Needs Costs on |
| **Ways to save** | Tips with a likely saving. Needs Costs on |

**By hour**, under the Overview: darker squares mean more use or cost. It has a row for each day. For 6 months and a year, it's a row for each month's average day.

## 6. Appliances

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/appliances.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/appliances.png" alt="Appliances section" width="600"></picture>

### Add an appliance

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/teach.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/teach.png" alt="Three ways: switch it on and off three times, record one whole cycle, or let the plugin find it" width="800"></picture>

**Switch it on and off** (kettle, toaster, oven, heater)

1. Press **Learn an appliance** and give it a name, icon and room. The icon appears as you type.
2. Choose **Switch it on and off**.
3. Switch it on, wait about 15 seconds, switch it off, and wait again. Do this 3 times.
4. Press **Done**.

**Record one whole cycle** (washing machine, dishwasher)

1. Press **Learn an appliance**, name it, and choose **Record one whole cycle**.
2. Start the machine and let it finish.
3. Press **Done**. One cycle is enough.

**Let it find it** (fridge, freezer)

Look under **Found, not set up yet**. It lists power steps it keeps seeing, such as "1200 W, seen 16×". Press **Name it** if you know what it is, **Yes** to accept its suggestion, or ✕ to dismiss it. A suggestion is only a guess.

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/learn.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/learn.png" alt="Learn an appliance: the icon appears as the name is typed" width="600"></picture>

**Two tips**

- While teaching, try not to switch anything else big. **Name the fridge first** if you can, so its starts aren't recorded as part of a wash.
- **Call things what they are:** "Kettle", not "Bosch". The plugin uses the name to recognise it better.

<details>
<summary><b>Good to know about names and cycles</b></summary>

- **An appliance taught by a whole cycle** is recognised after it finishes. It has no live watts and no outlet in Apple Home, but it can have a "Finished" alert.
- **Heaters:** include **kettle**, **toaster**, **microwave**, **oven**, **dryer** or **jug** in the name. The plugin then matches their size more closely. A kettle or toaster "run" over 20 minutes, or a microwave over 45, is treated as a mistake and returned to Other appliances. Similarly, names like **Heat pump**, **Air con** or **EV charger** are treated as loads that vary.

</details>

### What it's doing

Beside its watts, a running appliance shows what it's doing.

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/appliances-doing.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/appliances-doing.png" alt="Appliances showing what they are doing" width="600"></picture>

**The detail needs its own plug,** or a spare clamp on its circuit. One recognised from the whole house shows less, often one word such as Heating or Running.

<details>
<summary><b>What each appliance can show</b></summary>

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
- **Spinning and defrosting are learned** from its first few runs.

**Time left** shows once the plugin knows the cycle. A long pause, such as a dishwasher drying, no longer ends the run early. If your dishwasher dries quietly and then pumps out, it learns that ending after about three runs. No time is shown for appliances that don't run programmes, or whose runs are all different.

</details>

### Names in your language

Name an appliance in your own language and the plugin still knows what it is. It knows **English, German, French, Spanish, Italian, Dutch, Portuguese, Swedish, Norwegian and Danish**.

<details>
<summary><b>Examples, and what to do if it only says "Running"</b></summary>

| You type | It's treated as | It can show |
|---|---|---|
| Geschirrspüler | Dishwasher | Heating, Washing, Drying, and a tap with the time left |
| Lavadora | Washing machine | Heating, Washing, Spinning, and a tap with the time left |
| Koelkast | Fridge | Cooling, Defrosting, Resting |
| Kühlschranklicht | A light, not a fridge | On |

- **There's no setting for it.** All ten languages work at once, so you can mix them.
- **Nothing is sent online.** The word list is part of the plugin.
- **The icon follows the name.** With Icon on **Automatic**, the picture appears as you type: "ket" is enough for a kettle. Choose one yourself and it stays as chosen.
- **It only says "Running"?** It may not know that word. Choose the matching icon, such as the washing machine, and it works the same. This is also the way for any other language.
- **The page itself is in English,** including words such as Washing and Drying.
- **The name stays** as you typed it.

</details>

### Refine its guesses

Shows recent switches and who the plugin gave them to. Press **Right** or **Wrong**. Your answers help it tell similar appliances apart.

### Edit an appliance

Press **Edit** on any appliance to change its name, icon or room, add a tile or an alert, or link a plug.

<details>
<summary><b>Every setting</b></summary>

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

</details>

## 7. Plugs and Matter devices

A plug gives exact figures for its appliance. It also makes the others easier to recognise. Washing machines, dishwashers and dryers gain the most.

### Add a Shelly

1. Go to **Appliances → + Add a device**.
2. Press **Find Shellys on this network** (it takes about 10 seconds), or type its address.
3. Under **Found, not set up yet**, press **Track**, or **Hide** if it isn't an appliance.

<details>
<summary><b>Which Shellys work</b></summary>

- Wi-Fi Shellys that measure power or switch (Gen1 to Gen4, including HomeKit firmware): plugs, relays, dimmers, shutter controllers and EM meters.
- Shellys with a password can't be read.
- A device that only reports on or off has its watts learned from the meter: switch it a few times while little else is running.

</details>

### Add a Matter plug or bridge

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/matter.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/matter.png" alt="The plugin reads watts, on or off and sensors from your Matter plugs and bridges, adds up the energy, and shares each appliance, the rest and the whole house with Apple Home" width="800"></picture>

Any make of Matter plug can be read, as long as it's already set up in Apple Home. It stays there and keeps working as before. The plugin joins as a second reader, and never switches it.

1. In the Home app, open the settings of the plug, or of the **bridge itself**. Press **Turn On Pairing Mode** and copy the code. It lasts 15 minutes.
2. On the plugin's page, go to **Appliances → + Add a device**. Under **Add a Matter device**, type a name, paste the code and press **Add**. It can take a minute.
3. Under **Found, not set up yet**, press **Track** for each thing you want to follow, and **Hide** for the rest.

**Adding a bridge or hub:** one code brings in everything behind it, and each device is listed by its own name. A device you add to the bridge later turns up by itself.

### What energy is shared

**From your device to the plugin**

| The device shares | What the plugin does |
|---|---|
| Watts | Uses them as they are, and adds up the energy itself. These are exact figures |
| Only on or off | Learns its watts from your whole-house meter. Switch it a few times while little else is running |
| Temperature and other sensors | Lists them. They have no energy to count |

**A bridge decides what it passes on.** A plug may show watts in its maker's app, while its bridge shares only on or off. The plugin can only read what the bridge shares.

**From the plugin to Apple Home**

| It shares | With |
|---|---|
| Each appliance | Watts now, and energy used |
| Other appliances | Watts now, and energy used |
| Home Meter | Watts now, and energy bought. With Solar on, also the energy sent back |

This goes over the plugin's own Matter bridge, the one you added in [section 3](#3-set-it-up). Costs, CO₂, the cleaner hours graph and past days stay on the plugin's page.

**Don't count a plug twice.** If a plug already shows its energy in Apple Home, leave its **Matter outlet** at **No** under **Edit**. That's how it starts.

<details>
<summary><b>Good to know about Matter</b></summary>

- **HomeKit-only plugs can't be added this way.** They don't have a Matter code. If Turn On Pairing Mode isn't there, look for a way to share or pair with another Matter app in the maker's app.
- **Thread devices** need your HomePod or Apple TV switched on, and the Homebridge computer on the same network.
- **It shows in the Home app as "Shelly Appliances"** under the device's Connected Services. That's this plugin.
- **Some plugs report only about once a minute.** The plugin asks again when one has been quiet for 20 seconds.
- **To stop reading a device,** remove it on the plugin's page. If that fails, remove **Shelly Appliances** under its Connected Services. It stays in Apple Home either way.
- **The plugin's keys for your devices** are kept on the Homebridge computer, where only Homebridge can open them.

</details>

## 8. In Apple Home

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/energy-flow.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/energy-flow.png" alt="How energy goes from your meter, plugs and solar clamp, through the plugin, into Apple Home's Energy view, tiles, alerts and sensors" width="800"></picture>

| In the Energy view | What it means |
|---|---|
| Home Meter | The whole house, straight from your Shelly meter: watts now and energy used. With Solar on, also the energy sent back to the grid |
| Each appliance | Its watts now and energy used. Exact if it has its own plug, otherwise the plugin's estimate |
| Other appliances | Everything the plugin hasn't matched to an appliance |

**Missing something?** Check which iOS you need in [Before you start](#2-before-you-start).

<details>
<summary><b>Good to know about the Energy view</b></summary>

- **Before iOS 27.3,** the Energy view counts your appliances in the home's total but doesn't list them one by one.
- **Apple Home's history starts the day you add the plugin.** Earlier days your meter still holds are on the plugin's own page.
- **Costs, CO₂ and the cleaner hours graph** are on the plugin's page only.
- **A plug you track starts without an outlet,** because it may already be in Apple Home. If it isn't there, open **Edit** and set **Matter outlet** to Yes. If it is, leave it at No so it isn't there twice.
- **An appliance taught by a whole cycle** isn't in the Energy view, as it has no live watts. Its use is part of Other appliances there until it has its own plug.
- **It comes over Matter,** so add the plugin's bridge with its **Matter** code ([section 3](#3-set-it-up)).

</details>

### Time left

Name a washing machine or dishwasher and it gets a **tap** in Apple Home that counts down the run. Untick it if you don't want it. For ones you already have, press the offer under **Next steps**.

The tap can't start or stop the machine. It only says "running" until the plugin has seen the cycle about twice.

### Alerts

1. On the plugin's page, turn on **Settings → Features → Alerts**.
2. Under **Settings → Notifications**, choose the alerts you want.
3. In the Home app, open that sensor's settings and switch its notifications on.

| Alert | When it comes |
|---|---|
| **Finished** | After a run. It waits five quiet minutes, so an oven clicking on and off doesn't notify you again and again. Kettles, toasters and microwaves are immediate |
| **Running long** | At twice the usual run, and at least 30 minutes over |
| **Left on** | When it's been on past the minutes you set, such as 45 for an iron |
| **Not running** | When a fridge or freezer on its own plug has been quiet far too long |
| **Too Much On** | When the whole house has stayed above your limit in kW for 30 seconds |

**These are reminders, not safety devices.** They can't switch anything off or stand in for a breaker.

<details>
<summary><b>More about left on, not running and too much on</b></summary>

**Left on:** short pauses, like an iron's thermostat clicking, count as the same use. It's most reliable for an appliance on its own plug.

**Fridge or freezer not running:** only for one measured by its own plug.
- It watches for a week first, to learn how long the fridge rests. It then warns after three times its longest rest, and never sooner than 3 hours.
- If the plug can't be read, it can't tell, so the tile shows as not active instead of guessing.
- It doesn't measure the temperature.

**Too much on:**
- A kettle starting doesn't set it off, because it waits 30 seconds. It turns off once the house has been well under the limit for as long.
- Homebridge's log says what was using the most.
- With solar but no clamp on the inverter, it only sees what you buy, not the solar you use on top.

</details>

### Use it in automations

**Cheap Power Now** is on in your cheapest hours, or with spare solar. **Clean Power Now** is on in the grid's cleaner hours. Both can start your own automations, for example a plug or a scene. The plugin itself switches nothing.

<details>
<summary><b>Everything it adds to Apple Home</b></summary>

| Item | What it is | Needs |
|---|---|---|
| One outlet per appliance | On while running, with watts and energy | Matter |
| Other appliances outlet | Everything not explained | Matter |
| Home Meter | The whole house in the Energy view; with Solar, also energy sent back | Matter, Homebridge 2.5, iOS 27 |
| Tap with the time left | A faucet tile that counts down the run, up to 4 hours. Added by itself for a washing machine or dishwasher | HomeKit |
| Running tiles | A visual "it's running" tile for any appliance | HomeKit |
| "Finished" sensor | On for 5 minutes after a run | HomeKit, Alerts on |
| "Running long" sensor | On at twice the usual run and at least 30 minutes over | HomeKit, Alerts on |
| "Left on" sensor | On when an appliance has been on past the minutes you set | HomeKit, Alerts on |
| "Not running" sensor | On when a fridge or freezer on its own plug has been quiet far too long | HomeKit, Alerts on |
| Cheap Power Now | On in your cheapest hours, or with spare solar | HomeKit |
| Clean Power Now | On in the grid's cleaner hours | HomeKit, Clean power on |
| Over Budget | On while the bill is heading over budget | HomeKit |

</details>

<details>
<summary><b>Tips, and what happens if the Shelly can't be read</b></summary>

**If the Shelly can't be read,** outlets show no watts after about 15 seconds and **No Response** after about 90, rather than old readings. They come back when it answers.

- If a new appliance hasn't appeared after 5 minutes, restart your home hub.
- An outlet can look like a light and keep its watts: open its settings in the Home app, then **Show As** → **Light**.
- Uninstalling the plugin with the option to remove its data also unpairs its bridge, and you lose its rooms and automations.

</details>

## 9. Feature switches

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/feature-switches.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/feature-switches.png" alt="The five switches and what each adds: Advanced, Alerts, Clean power, Costs and Solar" width="800"></picture>

Go to **Settings → Features**. A new install starts with all five off, so turn on only what you want. Turning one off hides it and keeps its settings.

<details>
<summary><b>The same as a table</b></summary>

| Switch | Adds |
|---|---|
| **Advanced** | Web page, recordings, recognition check |
| **Alerts** | "Finished", "running too long", "left on", "not running" and "too much on" tiles |
| **Clean power** | The grid's cleaner hours, the CO₂ your power makes |
| **Costs** | Week ahead, weather, comparing plans, whether solar would pay, bill and usage check, ways to save |
| **Solar** | Power sent back, buy-back credit, self-use |

</details>

## 10. Costs

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/strip-costs.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/strip-costs.png" alt="What you get: costs, forecasts and ways to save. Turn it on: Settings, Features, Costs. You need: the prices on your power bill" width="800"></picture>

### Your power prices

Have a bill beside you, and open **Settings → Electricity plan**.

- **Energy company:** optional. It can be added to the Home Meter's name.
- **Plan:** *One rate all day*, or *Day and night rates*. With day and night you can add other rates, such as a peak or weekend rate.
- **Daily fixed charge, tax, currency symbol:** copy these from your bill. Say whether your prices already include tax.
- **Starts on day:** the day your bill period begins.
- **Budget:** optional, per bill.

You can do this with Costs off: the plugin then shows what your power costs. Turning Costs on adds the rest of this section.

### Ways to save

A tab of the **Energy** card.

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/ways-to-save.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/ways-to-save.png" alt="Tips with the likely saving for each" width="600"></picture>

Tips from your own readings, such as running an appliance in cheaper hours, two big appliances often on together in dear hours, or your "always on" power. ✕ hides a tip.

<details>
<summary><b>Did it work?</b></summary>

After acting on a tip, press **I've done this**. The plugin then sets the days after against the days before.
- It needs two weeks of readings on each side, and uses up to four.
- It says **No clear change yet** when the difference is within the usual ups and downs.
- With the weather turned on, a colder or warmer spell is allowed for. Otherwise it says it isn't.

</details>

### Week ahead

A tab of the **Energy** card: a forecast of kWh and cost for the next seven days, once it has 14 days of readings. Under it, **How close was the last forecast?** sets the seven days just gone beside what had been forecast for them.

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/week-ahead.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/week-ahead.png" alt="Week ahead, with last week's forecast beside what was used" width="600"></picture>

### Would another plan be cheaper?

**Settings → Would another plan be cheaper?** Type in another company's prices and press **Compare**. It prices your own last 30 days on both plans, and your last 12 months once there are about 11 months of readings.

<details>
<summary><b>How it works this out</b></summary>

- Nothing is looked up online, and your own plan isn't changed.
- Days without readings are left out of both, and it says how many were used.
- Exit fees, joining credits and price rises aren't counted.
- If you switch, press **I've switched: make this my plan**. Your old plan is kept there, so you can go back.

</details>

### Would solar or a battery pay off?

For a home without panels. Open **Settings → Would solar or a battery pay off?** It sets the last year's real sunshine for your town beside what your home used in each hour, at your own prices.

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/solar-how.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/solar-how.png" alt="How solar works, with the home's own figures" width="600"></picture>

1. Type your town, press **Find** and choose the place.
2. Choose which way your roof faces and its slope, if you know them. Otherwise leave **Best for your town**.
3. Say how power sent back counts, and your buy-back rate.
4. If you have a quote, type its size in kW, its price without the battery, and any rebate. Do the same for a battery if you're thinking of one.
   - **One price for panels and battery?** Type it in **One price for both** and leave the other two prices empty. All prices include tax.
   - **Panels on more than one roof?** Press **Add another roof with panels**, up to three, and type the kW on each. The size is added up for you. To get kW, multiply the panels by their watts and divide by 1,000: 22 panels of 475 W are 10.45 kW.
5. Press **Work it out**.

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/solar-quote.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/solar-quote.png" alt="A quote with one price for panels and battery, over three roofs, and its answer" width="600"></picture>

**You'll see:**

- how much 3, 5 and 8 kW of panels would make, how much of that you'd use, and what you'd save a year
- how many years your quote would take to pay for itself: the panels, the battery on its own, and both together
- an average day, hour by hour: power from your panels, from the battery, still bought, and sent back. Switch between the whole year, the sunniest month and the dullest.

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/solar-answer.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/solar-answer.png" alt="How long a quote takes to pay for itself, three sizes of panels, and an average day hour by hour" width="600"></picture>

This is a guide, not financial advice.

<details>
<summary><b>Good to know about the solar figures</b></summary>

- It needs 7 days of readings. With less than about 11 months it's marked **Rough**, because your use changes with the seasons.
- The other panel sizes in the table are shared over your roofs the same way as your quote.
- The answers are ranges, because nobody can know exactly. Shade, price rises, loans, upkeep, limits on sending power back and panels ageing aren't counted. Neither is charging a battery with cheap night power.
- It works anywhere in the world. For shade and local prices, it links to a calculator for your country.
- The sunshine comes from Open-Meteo, a free outside service, and always covers the last 12 months. If it stops, the card and the Homebridge log say so, and the rest of the plugin carries on.
- If it says **Check the clock**, the computer Homebridge runs on is set to another time zone.
- It uses the prices in your electricity plan. It doesn't look up live prices.

</details>

<details>
<summary><b>Do I need the weather setting as well?</b></summary>

No. This card and **Weather for the forecast** both use Open-Meteo, but each is turned on and off by itself:

| | Weather for the forecast | Would solar or a battery pay off? |
| --- | --- | --- |
| How to turn it on | Tick **Use it in the forecast** and save | Press **Work it out** |
| How to turn it off | Untick it and save | Press **Turn this off** |
| What it gets | Recent and coming daily temperatures | The last 12 months of sunshine |
| What it's for | The week ahead and "Did it work?" | The solar and battery figures |

If you've already chosen a town for the weather, it's filled in here for you, and you can change it. Nothing is sent to Open-Meteo until you press **Find**, or turn one of them on.

</details>

### Weather in the forecast

**Settings → Weather for the forecast:** enter your town, press **Find**, choose the place, tick **Use it in the forecast** and save. It takes a couple of weeks to learn how your use follows the weather. Data comes from [Open-Meteo](https://open-meteo.com/), which is free for non-commercial use. This is separate from **Would solar or a battery pay off?**, which has its own town and its own off switch.

### Bill check

Enter a bill's first and last day, its amount and (optionally) kWh. The plugin shows how close its own figure came, using your current plan.

**Usage file.** You can also compare day by day with your power company's own figures. Most companies let you download your usage.

1. Under **Settings → Bill check**, press **Choose a usage file**.
2. Check what it found. For a file it doesn't know, choose which column is the date and which is the kWh.
3. Press **Compare with the plugin**.

<details>
<summary><b>Which files work, and what it keeps</b></summary>

- It reads New Zealand's standard file (EIEP 13A), Green Button, and most CSVs with a date and kWh on each row. Half-hourly is best: it can then say at what time of day the two disagree.
- Excel files and zips need saving as CSV, or unzipping, first.
- Only the kWh for each day and hour is kept. The file isn't, nor any name, address or account number in it.
- Days with more than half an hour of readings missing are left out.
- When you then enter a bill, its kWh fills in from the file.

</details>

<details>
<summary><b>What it cost against last time</b></summary>

With a plan set, the **Energy** card also says how much more or less a period cost than the one before it. Both are worked out at today's prices, with daily charges. It shows only when both have the same number of days of readings (6 months and a year may differ by a few).

</details>

## 11. Solar

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/strip-solar.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/strip-solar.png" alt="What you get: what you send back and its credit. Turn it on: Settings, Features, Solar. You need: your buy-back rate; a solar clamp helps" width="800"></picture>

For a home that already has panels. No panels? See [Would solar or a battery pay off?](#would-solar-or-a-battery-pay-off)

Turn on **Settings → Features → Solar**, then open **Settings → Solar**.

| Setting | What to enter |
|---|---|
| Buy-back rate | What you're paid per kWh sent back |
| Solar clamp | The second clamp on the same meter, on the inverter's output, if you have one |
| Main clamp fitted backwards | Tick if use shows as sent back |

**A solar clamp is worth having.** It goes on the inverter's output. Without one, the plugin sees only what you send back, not what your panels make, and it can't recognise appliances while you're sending power back.

<details>
<summary><b>With and without a solar clamp</b></summary>

| | Main clamp only | With a solar clamp |
|---|---|---|
| Power sent back, credit and net cost | Yes | Yes |
| What the panels made, how much you used | No | Yes |
| Best hours to run things | From power sent back | Yes |
| Appliances recognised while sending power back | No | Yes |
| Solar in the flow diagram and house picture | Sent back only | Yes |
| Tomorrow's solar (needs weather on) | No | Yes, after 7 days |
| "What solar could save you" (needs Costs and weather) | No | Yes |

</details>

**Where to see it:** solar made today is in At a glance, and the best time to run things is beside the house. Power sent back and bought is on the **Overview** tab of the **Energy** card.

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/with-solar.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/with-solar.png" alt="At a glance with solar" width="600"></picture>

**Cheap Power Now with solar:** it turns on after about 500 W has been going back for 2 minutes, and off after you've drawn more than 200 W from the grid for 5 minutes.

## 12. Clean power

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/strip-clean.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/strip-clean.png" alt="What you get: your grid's cleaner hours and CO2. Turn it on: Settings, Features, Clean power. You need: a free Electricity Maps key" width="800"></picture>

Shows when the power on your grid makes the least CO₂, so you can run things then. It's off by default and needs a free key.

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/cleaner-hours.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/cleaner-hours.png" alt="Cleaner hours today" width="600"></picture>

### Set it up

1. Make a free account with [Electricity Maps](https://app.electricitymaps.com/).
2. In its settings, turn on access for home automation (it's called **Home Assistant** there) and choose your region.
3. Copy the key.
4. On the plugin page, turn on **Settings → Features → Clean power**, then open **Settings → Clean power**.
5. Type your country, press **Find**, and choose the region shown beside your key.
6. Paste the key. Tick **Clean Power Now** if you want the Apple Home tile, then **Save**.

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/clean-power-settings.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/clean-power-settings.png" alt="Clean power settings" width="600"></picture>

<details>
<summary><b>Where it shows</b></summary>

| Where | What |
|---|---|
| Today | Today's cleaner hours, CO₂ per kWh now, and whether to run things or wait |
| Energy | The CO₂ from your grid power, and your biggest appliances |
| Solar | The CO₂ your panels kept off (needs a solar clamp) |
| Week ahead | Estimated CO₂ for the week (needs Costs) |
| Ways to save | Tips to move an appliance to cleaner hours, and what that does to the cost (needs Costs) |
| Apple Home | The **Clean Power Now** tile |

</details>

**It needs three days first.** A free key gives only the hour you're in, so the plugin learns your grid's usual day. Faded bars are its own estimate.

<details>
<summary><b>Good to know about clean power</b></summary>

- **Some grids hardly change** through the day. It then says there's no better time to wait for.
- **Cleaner isn't always cheaper.** The tips tell you when the two differ.
- **The key is for personal, non-commercial use,** and covers one region.
- **Your key stays private.** It isn't shown again on the page or put in the plugin's own backups. A full Homebridge backup does include it, so keep those private. **Forget it** removes it.

</details>

## 13. Web page

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/strip-web.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/strip-web.png" alt="What you get: the page on any screen at home. Turn it on: Settings, Features, Advanced. You need: a PIN of 6 or more characters" width="800"></picture>

The same page in any browser on your home network. Turn on **Advanced**, then **Settings → Web page**.

1. Tick **Web page on**.
2. Set a PIN of at least 6 characters. The page only opens once a PIN is set.
3. Open `https://<homebridge-address>:8591`.

- It uses its own certificate, so each browser warns once.
- **View only** is on by default, and recommended for family.
- A sign-in lasts 30 days. Five wrong PINs make that device wait 10 minutes.
- It is for your home network only. Don't forward the port to the internet.

### On a wall screen: iPad or Apple HomeView

1. Under **Settings → Web page**, set **Show** to **Today and Energy only**. Every browser that's signed in then shows only today's figures, the house and Energy, and can't change anything.
2. Tick **Keep the screen on** if the device is plugged in.
3. On the device, open the address in Safari, accept the certificate and type your PIN.

<img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/wall-ipad.png" alt="Today and Energy side by side on an iPad" width="700">

- It sizes itself: side by side on an iPad turned sideways, and the figures and house on one screen on a HomeView.
- It updates by itself every few seconds.
- You'll need to type the PIN again every 30 days.
- **Keep the screen on** depends on the device. On an iPad you can also use **Settings → Display & Brightness → Auto-Lock → Never**. A HomeView may go back to its own home screen.

**Changing the port:** set `webPort` in the plugin config to change the port (0 turns the page off).

## 14. Your data

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/strip-data.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/strip-data.png" alt="Your data is on your own Homebridge computer. Nothing leaves home unless you turn on an extra. Download a backup under Settings, Data" width="800"></picture>

**Where it is:** on your Homebridge computer, in the `home-energy` folder of Homebridge's storage.

**What leaves your home:** nothing, unless you turn on one of these. Your readings are never sent.
- **Weather:** the town you search for, and its position to about 10 km, go to Open-Meteo.
- **Would solar or a battery pay off?** The town you search for, its position to about 10 km, and your roof's slope and direction go to Open-Meteo. Your readings don't.
- **Clean power:** your region and your key go to Electricity Maps.

**Backups:** Settings → Data → **Download a backup** or **Import a backup file**. The newest 10 are kept. A backup doesn't include the web PIN or the Electricity Maps key. A full Homebridge backup holds all of the plugin's saved data, so it includes the key: keep it private.

<details>
<summary><b>Saving, gaps and recordings</b></summary>

**Saving:** readings are saved every few minutes, and changes you make within half a minute. Copies up to a day old are kept in case a file is damaged.

**Gaps:** after a restart or Wi-Fi drop, the missed energy is filled in from the meter's own count. Gen2 and later meters also let it be placed in the right hours.

**Recordings (Advanced):** **Record 24 hours** or **Record 7 days** captures readings for checking recognition. A recording carries on after Homebridge restarts, with the gap marked; a power cut loses at most the last 5 minutes. A week takes about 9 MB. **Check recognition** scores how often switches went to the right appliance, using your plugs as the answer key.

</details>

### Your readings as a spreadsheet

**Settings → Data → Spreadsheet** saves a CSV file for Excel, Numbers or Google Sheets, **by day** or **by hour**. It has a column for each appliance, one for everything else, and the cost of the energy at the prices in your electricity plan now. Anything that wasn't read is left empty. If nothing downloads from the Homebridge UI, use the plugin's [web page](#13-web-page).

Anyone you give the file to can see when people are at home and when they're away.

## 15. Getting better accuracy

1. **Put plugs or clamps on the big heating machines first:** dishwasher, washing machine and dryer. This helps most, and not only for them: their heaters are easily taken for a kettle or an iron.
2. **Teach appliances** rather than waiting for them to be found.
3. **Teach the other big ones too.** An unnamed oven or dryer can be mistaken for something else.
4. Use **Refine its guesses** for the first week or two.
5. Forget and re-teach an appliance that keeps reading wrong.

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/dark/how-sure.png"><img src="https://raw.githubusercontent.com/Wazza151/homebridge-shelly-energy/user-guide/images/how-sure.png" alt="Exact: has its own plug. Confident: about 3 in 4. Rough figure: about 6 in 10. Not sure yet: about 1 in 3" width="800"></picture>

Some appliances stay at **Not sure yet** without a plug, such as a kettle the same size as a dishwasher's heater. That's normal.

<details>
<summary><b>What each one means</b></summary>

**How sure it is.** Open an appliance's **Edit** panel to see one of these. The shares are from our tests, for energy within 30% of the truth.

| It says | What it means | In our tests |
|---|---|---|
| **Exact** | Measured by its own plug or device | Exact |
| **Confident** | Recognised from the house meter, for at least a week, with nothing else like it | About 3 in 4 |
| **Rough figure** | A machine known by its whole cycle, such as a dishwasher | About 6 in 10 |
| **Not sure yet** | Too new, too like another appliance, or its runs are hard to follow. It says why | About 1 in 3 |

</details>

<details>
<summary><b>Appliances that are harder to recognise</b></summary>

- **Heat pumps and air conditioners** change power constantly and are often missed or misread.
- **Dishwashers** tend to read low.
- **Similar wattages** (for example a coffee maker and a cooktop) can be swapped.
- **Microwaves** switch on and off as they cook, and tend to read low.
- **Very small loads** below the smallest step aren't seen.

</details>

<details>
<summary><b>What to expect: our test figures</b></summary>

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

</details>

## 16. Troubleshooting

### Getting connected

| Problem | Try |
|---|---|
| Page says the plugin isn't running | Press **Set up the plugin**, then restart Homebridge |
| Meter not connected | Check the address, that it has no password, and that it's on the same network |
| Nothing appears in Apple Home | Turn **Matter** on for the plugin's bridge, restart, add the bridge in the Home app |
| Page says Matter didn't start | Another program is often using its port. Look for the Matter error in the Homebridge log, then restart |

### In Apple Home

| Problem | Try |
|---|---|
| Outlets say No Response | The Shelly can't be read: check it's on and at the same address |
| No tap, running tiles or alerts | Turn **HomeKit** on for the bridge, and add it in the Home app with its HomeKit code too; for alerts turn on **Alerts** |
| The tap shows no time | It hasn't learned that cycle yet, or the appliance's runs are too different |
| Outlet shows no watts | Needs iOS 27; then **Edit → Refresh in Apple Home** |
| No Home Meter | Needs Homebridge 2.5, Matter on, and **Publish the whole-home meter** ticked |

### Appliances

| Problem | Try |
|---|---|
| An appliance reads too high | **Refine its guesses**, or forget and teach it again |
| An appliance reads too low | Teach it again while little else is on, or measure it with a plug |
| Recorded cycle not recognised | Forget it, name the fridge first, then record again |
| "Teaching has timed out" or "Not enough yet" | Start again, and switch at least twice with 10 seconds or more between |
| It doesn't say what an appliance is doing | Name it for what it is and choose its icon. The detail needs its own plug |

### Costs, solar and clean power

| Problem | Try |
|---|---|
| Use shows as "sent back" | Tick **It's fitted backwards** under Settings → Solar |
| No cleaner hours | They need three days. Check **Settings → Clean power** for a message |
| Clean power: the key isn't for that region | Choose the region shown beside your key at Electricity Maps |
| No week-ahead forecast | Turn on **Costs**; it needs 14 days of readings |

**Still stuck?** Check the Homebridge log first, then open an [issue on GitHub](https://github.com/homebridge-plugins/homebridge-shelly-energy/issues). Remove addresses and other private details before posting logs or screenshots.

## 17. Questions and answers

**Does it control my appliances?** No. It only reads.

**Do I need smart plugs?** No, but they make the appliances they're on exact.

**Does it work without internet?** Yes. Only the optional weather and clean power need it.

**Why is "Other appliances" so large?** It holds everything not yet named: lights, standby, chargers and small items. It shrinks as you teach more.

**Do Apple Home automations still work if I rename an appliance?** Renaming keeps the tile. **Forget** removes it, along with automations that use it.

**Does it work in any country?** Yes. It reads the mains voltage from the Shelly and adjusts its guesses for 100–127 V or 220–240 V homes. The test recordings are all from a 230 V country, so guesses in 100–127 V homes are less proven.

**Is it in my language?** The page is in English. Appliance names work in ten languages: see [Names in your language](#names-in-your-language).

**Does Apple Home show my past usage?** Not from before you added the plugin ([section 8](#8-in-apple-home)). The plugin's own page shows the history.

**What happens if Homebridge is off?** Nothing is lost from the meter's count. The gap is filled in when it starts again.
