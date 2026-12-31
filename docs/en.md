# BC Bus Departures

The **next bus departures** in real time and the **status of the rapid
lines** near your home, in Gladys, for the bus systems of British Columbia
outside Metro Vancouver: Victoria, Kelowna, Nanaimo, Kamloops, the Fraser
Valley, the Okanagan, the Kootenays, Whistler, Squamish, Prince George and
the others (35 in all).

**Data source: BC Transit.** Unofficial integration: it is not affiliated
with, nor endorsed by, BC Transit. BC Transit and its logo are trade-marks or
official marks of BC Transit; the integration, its devices and its widgets
carry neither (the BC Transit Open Data Terms of Use forbid the use of its
domain name, trade-marks and official marks).

It was tested against the live feeds of the open data server, never in a real
home: tell us on the Gladys forum how it behaves for you.

For Metro Vancouver (TransLink), install the TransLink integration instead.

## Get started in 3 steps

No technical knowledge is needed, and no account: there is **nothing to
create, no key**.

1. **Check the address of your house in Gladys**: _Settings → Houses_. The
   house must have a position on the map. The integration uses it to find the
   stops near you. The position stays in your Gladys.
2. **Install the integration** from the integration catalog, and accept the
   access to the house location. Open its configuration page and press
   **Save**, without filling anything in.
3. Open the **Discover** tab of the integration. The 3 stops closest to your
   home are offered there, with their name and the direction of their routes,
   e.g. "Victoria – UVic Exch Bay D (4 → Downtown)", as well as the
   **BC – Rapid lines** device when your system has a rapid line. Press
   **Add** on each one you want.

That's it. You now get the **next departures** at each stop.

You do not have to choose your system: the integration knows it from the
stops. The **Systems** field of the configuration only narrows the stops
near your home, the stop search and the rapid lines to the systems you tick
(useful between two systems, near Duncan or in the Fraser Valley).

The message at the top of the configuration page tells you what to do next.
For example: "Ready: 3 stops and the lines to add. Open the Discover tab…".

Device names start with the name of their system (**Victoria –**,
**Kelowna –**…), so they are easy to find in the device list of Gladys. You
can rename them freely in Gladys.

### Showing the departures on the dashboard

1. Open the dashboard, then press **Edit**.
2. Add a widget and choose **Bus departures**.
3. Choose the stop, then save.

The **Rapid line status** widget is added the same way.

Departures tracked in real time are green. Scheduled times carry a **~** and
are grey: "~12 min" means "scheduled in 12 minutes".

## Where the departures come from

- **Buses**: the real-time predictions of the open data server (GTFS-Realtime,
  HTTPS, open, no key), one feed per system, read once a minute for all your
  stops of that system at once. The server rebuilds them about every 15
  seconds; the integration does not read them more often than every 27
  seconds. A stop only waits on the feeds of its own systems.
- **A system without real time right now**: when the feed of a system holds
  no bus at all (a small system at night, or a feed withdrawn), the
  integration does not say "no departure". For the 21 systems Transitous
  loads (Victoria, Nanaimo, Kamloops, the Fraser Valley…), the timetable
  stands in for the next 12 hours, every time marked **~** (when the next
  bus is later than that, the departures are unknown); for the others (Kelowna, Kitimat-
  Stikine, Quesnel, Williams Lake, Revelstoke, Merritt, Mount Waddington,
  Salt Spring Island, Smithers, West Coast, Pemberton Valley, Clearwater,
  100 Mile House, Ashcroft), the departures are unknown.
- **Directions and stop descriptions**: Transitous, a free community
  service, asked about once a day per stop (a restart of the integration
  asks again), for the systems it loads; elsewhere the destinations come from
  the stop list shipped with the integration.
- **Rapid line status**: the service alerts of each system in use, read every
  2 minutes.

When the server answers with an error, is overloaded (HTTP 429, 5xx) or does
not answer, the integration leaves that feed alone for a minute, then 2, 4… up
to 6 hours, or longer if the server asks for it (`Retry-After`, capped at 6
hours). Each system pauses on its own: Kelowna failing does not stop Victoria.
This pause survives a restart of the integration. One failed read changes
nothing on the devices; after about 3 minutes (3 failed reads in a row at
least), they show 999 and an empty route (stops), `Unknown` (rapid lines) and
“No data right now” in the summary, and the status line of the integration
says when the next try is, until the next good read. The widgets and the scene
actions say it too. A line disrupted or restored meanwhile starts its scenes,
once, at the first good read. Beyond 5 minutes, "Departure approaching" does
not announce late the thresholds crossed meanwhile.

The BC Transit licence on its data is revocable: if a feed disappears (the
server answers 404 or 410), the devices of that system show the departures
unknown after about 3 minutes, not old values. Such a feed (or one answering
an HTML page) is asked once per refresh interval, whatever the number of stops
of the system.

## Watching other stops (work, school…)

For a stop far from home:

1. At the bottom of the configuration page, press **Find a stop**. Type a
   street, an exchange or the stop number, e.g. "Douglas Fort" or "Orchard
   Park".
2. The answer lists the stops with their number, their system and the
   direction of their routes, e.g.
   `100032 — Victoria – Douglas St at Fort St (95 → Downtown, …)`.
3. Copy the number (`100032`) in **Stops**, save, then add the stop in the
   **Discover** tab.

The number is the 6-digit one written on the stop sign. Each bay of an
exchange has its own number (Legislature Exch is `100002`, its Bay A
`102211`). When systems are ticked in **Systems**, the search looks in those
systems only; a full stop number is found in any system.

### Going further

The **Stops** field accepts several numbers separated by commas, a route
filter after `@` and a name after `:`.

| Entry                   | Meaning                                    |
| ----------------------- | ------------------------------------------ |
| `100032`                | every route calling at stop 100032         |
| `100032@95`             | route 95 only                              |
| `100032@95\|70`         | routes 95 and 70                           |
| `100032@95:Bus to work` | route 95, displayed as "Bus to work"       |
| `103079@97`             | the 97, at Orchard Park Exchange (Kelowna) |
| `100000`                | UVic Exch Bay D (University of Victoria)   |

Routes are named as signed: `95`, `27X`, `1A`. A leading zero may be typed or
not.

## What each device holds

**Stop:**

- **Next departure**, **Departure 2**…: the minutes to wait. 999 means no
  departure is coming, or no data right now.
- **Next departure route**…: the route ("95", "27X").
- **Next departures**: a summary, e.g. `95 3 min · 70 11 min`.

**BC – Rapid lines:** for each rapid line of the systems in use (Victoria
95, Kelowna 97, Nanaimo 1), a **status** (`Normal`, `Disrupted`, `Notice` or
`Unknown`) and the **message** of the alert. The device only shows the lines
of your systems: the ones ticked in **Systems**, or else the systems of your
stops. An alert about the whole line with no service, reduced service or
major delays is a disruption; any other announcement is a notice. Most
alerts name a stop (a stop closed or moved): such an alert about a stop of
the line is shown as a **notice** of the line, not as a disruption.
`Unknown`: the alerts feed of that system is more than 10 minutes old, or has
not been read for a while.

## Scenes

**Triggers:**

- **Departure approaching**: a departure gets under 1, 2, 3, 5, 10 or 15
  minutes. Example: "when the 95 is 5 minutes away, turn the hall light on".
- **Line status changed**: a rapid line is disrupted, gets back to normal,
  or receives a notice. Example: "if the Victoria 95 gets a notice, send me a
  message".

**Actions:**

- **Read the next departures**: e.g. a message every morning "Your 95 comes in
  {{minutes}} minutes". When the stop is no longer served, or the timetable
  service does not know it, the action still succeeds: the **Departure board**
  (`summary`) reads "Stop no longer served" or "Timetable unavailable", and
  the numbers (`minutes`, `following_minutes`, `count`) are **empty**. `count`
  is 0 only when no departure is coming. When the data server does not answer,
  the action fails and gives no value. In both cases the condition "`count` =
  0" is false.
- **Read a line status**: returns the status, the alert message and `normal`
  (true or false).

## Troubleshooting

| Message or symptom                                                       | What to do                                                                                                                                                       |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "set the address of your house"                                          | _Settings → Houses_: place the house on the map, then save the configuration of the integration again.                                                           |
| "Gladys did not share the location of your house"                        | Reinstall the integration and accept the location access, or type stop numbers.                                                                                  |
| Nothing in the Discover tab                                              | Read the message of the configuration page: it says what is missing.                                                                                             |
| No stop near home, the house being in British Columbia                   | Untick the **Systems** that are not yours (or untick all of them).                                                                                               |
| "Stop … is not in the stop list"                                         | Check the 6-digit number on the sign. A brand new stop comes with the next version of the integration.                                                           |
| "The open data server did not answer well lately: next try in …"         | Nothing to do: the integration tries again by itself at that time; the devices show 999 / `Unknown`.                                                             |
| "…: no service or an empty real-time feed right now, departures unknown" | The system publishes no bus right now (night), its feed was withdrawn, or its header is over 10 minutes old: wait for the next read. The status stays connected. |
| A stop stays at 999                                                      | No departure coming (at night), or a route filter matching no route of the stop.                                                                                 |
| "Stop no longer served"                                                  | The operator removed, moved or suspended this stop. Choose another one with "Find a stop"; the device works again by itself if the stop is served again.         |
| No **BC – Rapid lines** device                                           | Your systems have no rapid line (only Victoria, Kelowna and Nanaimo have one).                                                                                   |

## Privacy, data and licences

- The house location is only used to look the nearby stops up, in the stop
  list shipped with the integration: it is sent nowhere.
- **Data source: BC Transit.** The static GTFS (the stop list, updated with
  every version), the real time and the alerts, under the
  [BC Transit Open Data Terms of Use](https://www.bctransit.com/open-data/terms-of-use/):
  a limited, revocable licence to use, reproduce and redistribute the data,
  BC Transit named as the source. The data comes "as is" and "as available",
  without any guarantee from BC Transit. Feeds:
  [BC Transit Open Data](https://www.bctransit.com/open-data/).
- BC Transit and its logo are trade-marks or official marks of BC Transit;
  this integration is unofficial, not affiliated with nor endorsed by BC
  Transit.
- Directions, stop descriptions and timetables: [Transitous](https://transitous.org/sources/),
  a free community service, from the BC Transit data.
- Integration code: Apache 2.0 licence.
