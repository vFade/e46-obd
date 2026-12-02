# E46 OBD

A phone web app for reading a 2003 BMW E46 (3 Series) through a Bluetooth Low Energy OBD2 adapter, such as the original Carista. It needs no install, no account and no server, and your data stays on the phone.

**Open it:** https://vfade.github.io/e46-obd/

## What it does

- **Live:** gauges for RPM, speed, coolant and battery voltage, plus tiles you choose (intake air, MAF, throttle, load, timing and more), fuel trims for both banks, live O2 sensor traces, and every value your car reports.
- **Codes:** stored, pending and permanent fault codes with plain-English meanings, known E46 causes and the freeze frame. Includes clearing codes, readiness monitors with an emissions-test verdict, and vehicle info.
- **Health checks:** guided tests that give a plain answer.
  - **Thermostat:** logs the warm-up from a cold start and watches temperature at speed, so it can tell whether the thermostat is stuck open.
  - **Vacuum leak:** compares fuel trims at idle and at 2,500 rpm.
  - **O2 sensors:** checks that the front sensors switch and the rear sensors stay steady.
  - **Battery and charging.**
- **Log:** record a drive and export it as CSV. Check results are saved too.
- **Demo car:** a simulated E46 (healthy, stuck-open thermostat, or vacuum leak) so you can try everything without the car.

## Using it

**iPhone:** Safari and Chrome on iOS can't talk to Bluetooth devices. Install the free [Bluefy](https://apps.apple.com/app/id1492822055) browser, open the link above in it, and tap Connect.

**Android, Windows, macOS, ChromeOS:** open the link in Chrome or Edge.

1. Plug the adapter into the OBD port under the dashboard.
2. Turn the key to position 2 (dash lights on), or start the engine.
3. Close the Carista app. The adapter talks to one app at a time.
4. Tap **Connect** and pick the adapter. Waking the K-line takes a few seconds on a 2003 car.

If connecting fails, **More › Debug log** shows exactly what the adapter said.

## What it can't read

A 2003 E46 reports engine data over standard OBD2 (ISO 9141-2 on the K-line), and that is what this app reads. The other modules (ABS/DSC, airbag, instrument cluster, EWS immobiliser, climate) use BMW's DS2 protocol, which ELM327-style adapters can't speak. Those need a BMW tool such as INPA or ISTA with a K+DCAN cable.

The health-check thresholds are rules of thumb. Treat the results as guidance, not proof.

## How it works

- `js/ble.js` is the Web Bluetooth transport. BLE OBD adapters have no standard service, so the app asks for the common ones (FFF0, FFE0, BEEF, E7810A71-…, and more) and picks the read and write channels by their properties, as [LTSupportAutomotive](https://github.com/mickeyl/LTSupportAutomotive) does. A custom service UUID can be set in More.
- `js/elm327.js` sends one ELM327 command at a time, parses responses (including CAN multi-frame) and runs the connection sequence (`ATSPA3`: try ISO 9141-2 first).
- `js/obd.js` holds the SAE J1979 decoders for PIDs, fault codes, readiness and VIN.
- `js/poller.js` polls what the current screen needs. Fast values (RPM, speed) are read every cycle, slow ones every few seconds, because the K-line only manages about 5–10 requests a second.
- `js/checks.js` holds the health-check analysis as pure functions.
- `js/demo.js` is a simulated E46 behind a fake ELM327, used by demo mode and the tests.

## Development

No build step. Serve the folder over HTTP and open it:

```
python -m http.server 8046
```

Run the tests (Node 20+):

```
npm test
```

Web Bluetooth needs HTTPS (or `localhost`), which is why the app is hosted on GitHub Pages.

## Safety

Don't use the phone while driving. Set things up before you set off and keep the phone in a mount. Do parked checks outdoors with the handbrake on.

Not affiliated with BMW AG or Carista. MIT licence.
