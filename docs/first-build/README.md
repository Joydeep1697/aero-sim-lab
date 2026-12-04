# First real build: a 48 V e-bike battery pack

> ⚠ **Safety.** Lithium-ion packs can catch fire, burn and explode. A short circuit releases hundreds of amps. Build only on a non-flammable bench with a bucket of dry sand and a fire blanket nearby. Never leave a charging pack alone. Have someone experienced check your first pack before you ride it.

This is the path from a VEDA design to a pack on the bench. **With drawings for every step:** [the illustrated build guide](https://joydeep1697.github.io/aero-sim-lab/first-build/) (`web/first-build/index.html`). The numbers below come from VEDA (concept estimates). The build itself turns them into measured numbers.

## 1. The design (in VEDA)

Open the Battery Lab and pick the preset **First build: 48 V e-bike**. Or ask VEDA in one sentence:

> Design a 48 V e-bike battery for Delhi: 50 km range, under $400.

| | VEDA concept estimate |
|---|---|
| Layout | 13S4P, Samsung SDI INR21700-50E (NMC, 21700) |
| Voltage | 46.8 V nominal, 54.6 V full, about 33 V empty |
| Capacity | 19.6 Ah, 0.92 kWh |
| Mass | about 5.2 kg in an aluminium box |
| Range | about 52 km at 15 Wh/km (an e-bike with little pedalling) |
| Power | 1 kW motor; the 30 A BMS limits the pack to about 1.4 kW |
| Enclosure | IP65 (dust-tight, jets of water; not for flooded streets) |
| Parts | about $351 (₹30,900) in Hardware mode, including 4 temperature sensors and a thermal warning (buzzer and lamp) |

Stress tests in the Delhi climate (48 °C, dust storms, monsoon): heat, cold, hill climb, sandstorm, crash and single-cell runaway pass; **flooded street is a warning** (IP65 is not waterproof). That warning stays until you change the seal or keep the bike out of deep water.

Why these choices:
- **13S** is the usual "48 V" e-bike class and works with common 48 V controllers.
- **4P of 50E**: 4 × 9.8 A = 39 A continuous, far more than a 1 kW motor needs, so the cells stay cool.
- **Fire barriers** between groups: without them VEDA's runaway test is only a warning.
- **0.2C charge** (a 3–4 A charger): gentle, long life, no heat problem.

## 2. Hardware mode and the build pack

Turn on **Hardware** (top bar). Every generic part becomes a real one with a price and a source. Then tap **Build pack**. You get:

| File | What it is for |
|---|---|
| spec-sheet.html | Print to PDF. Numbers, checks, stress tests, parts, wiring, standards, DFMEA, credibility |
| bom.csv | What to buy, with USD and INR prices and the source of every value |
| wiring.svg | Groups, BMS balance leads, fuse, connector |
| assembly-guide.txt | Step by step, from buying cells to the first charge |
| test-plan.txt | The bench tests and VEDA's predictions to compare |
| standards-precheck.csv | UN 38.3, AIS-156, IS 16046 (BIS), UL 2271 / EN 50604-1, IEC 60529, MIL-STD-810H: what is likely, at risk, missing |
| traceability.csv | Every requirement, how it is verified and where the evidence is |
| dfmea.csv | Design FMEA (AIAG & VDA columns) |
| credibility.txt | How far to trust the model (NASA-STD-7009A factors) |
| cad.py | CadQuery script: run it to get a STEP file of the pack and box |
| design.json | For the high-fidelity solvers (PyBaMM, OpenFOAM) |

## 3. Buy

- **Cells:** buy only from an authorised distributor or a seller who shows the maker's test documents. Fake and re-wrapped cells are common. A genuine 50E weighs about 69 g. Buy about 10% spare (58 cells).
- **BMS:** Daly 13S 30 A (or similar) with a temperature sensor and an app.
- **Tools:** spot welder, multimeter, internal-resistance meter, a capacity charger or bench supply, fish paper, Kapton tape, pure nickel strip (0.2 × 8 mm), heat-shrink.

## 4. Build

Follow `assembly-guide.txt` from the build pack (a copy for Delhi is in [build-pack/](build-pack/)). In short:
1. Weigh and measure every cell; reject outliers.
2. Make 13 groups of 4 with equal capacity.
3. Insulate the positive ends, then spot-weld (never solder on cells).
4. Check the voltage after every series link.
5. Fit the fuse on B+, then the balance leads in order, and the BMS last.
6. Wrap, box, first charge at 1 A while you watch.

## 5. Test and close the loop

1. Capacity test at 0.2C (about 4 A), logging `time_s, cell_temp_C, pack_voltage_V, pack_current_A, ambient_C` as CSV.
2. In VEDA: Battery Lab → **Measured data (sim-to-real)** → import the CSV.
3. VEDA shows predicted against measured and fits correction factors. This is the demo moment: *"VEDA predicted X °C; the thermometer read Y °C."*

## 6. Standards: what applies when

| Use | What you need |
|---|---|
| Your own bicycle | Local road rules. In India an e-bike up to 250 W and 25 km/h is usually exempt from registration; check the current rules. |
| Shipping the pack (courier, air, sea) | A **UN 38.3** test report from a test lab (T1–T8). Cell-level tests come from the cell maker. |
| Selling it in India for L-category EVs | **AIS-156 Amendment 3** type approval at a test agency such as ARAI or ICAT (thermal propagation, sensors, fuse, warnings). |
| Selling in Europe / North America | **EN 50604-1** / **UL 2271** testing. |

VEDA's **Standards pre-check** is a screen, not a certificate. It marks each clause as likely, at risk, will fail, missing, or "needs a lab test". Only an accredited lab certifies.

For this pack it says: fuse, BMS, temperature sensors, thermal warning and propagation look fine; immersion is **at risk** at IP65; vibration, altitude, thermal cycling and the BIS question **need a lab**; the cells' UN 38.3 summary and BIS number come **from the cell maker**.

## 7. After the first pack

- Import the measured CSV and recalibrate.
- Fix what the pre-check flagged: choose IP67 (about $16 more: gasket, vent, glands) if it must survive floods.
- See [industry-readiness.md](../industry-readiness.md) for the full path and the lab and reviewer templates.
- Then scale up: a 60–72 V scooter pack, liquid cooling, LFP for delivery fleets.
