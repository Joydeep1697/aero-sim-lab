# VEDA Design: 2-minute demo script

The video is recorded by `tools/record_veda_demo.py` (GitHub workflow `demo-video.yml`, or locally, see the end).
It films the live site and adds the captions below. Every number on screen comes from the site at recording time,
so a caption never claims a number the app does not show.

Category: **Best Business AI Agent**, Create AI Agents Championship (Dubai Chamber of Digital Economy).
The submission needs the prototype (the live site), a pitch deck (`web/pitch/`, PDF in `docs/pitch/veda-pitch.pdf`) and this demo video.

The story: VEDA designs a **UFO-style flying saucer** by itself (a disc VTOL: eight ducted fans inside a composite disc),
stress-tests it in Dubai, and is honest about what a disc cannot do. Times are approximate: with the voice-over on,
each caption is held as long as its speech.

| Time | Screen | Caption / voice-over |
|---|---|---|
| 0:00 | Title card | VEDA Design. An AI agent that designs machines, stress-tests them and hands over a build pack. |
| 0:07 | Drone Lab, goal typed into the VEDA console | One sentence in. Today, something bold: a UFO-style flying saucer for Dubai, 50 °C summers, 2 kg of cargo. |
| 0:15 | Agent timeline: Plan, Explore | VEDA turns the sentence into targets, then builds and tests thousands of disc designs, right in the browser. |
| 0:25 | Stress, Diagnose, Fix | The best five face the Dubai stress test: 50 °C heat, a sandstorm, the Shamal wind. VEDA explains each failure in plain words and fixes it. |
| 0:40 | Retest, Report | Winner: (read from the page). Voice: it retests every fix and picks a winner. |
| 0:47 | Saucer hologram, climate picker on Dubai | Real physics, not science fiction: eight ducted fans inside a composite disc. The ducts add about 20% thrust for the same power. |
| 0:57 | Stress-test list | Honest about limits: (the headwind result, read from the page). Voice: a disc swallows the oncoming air, so in a Shamal wind it is a slow craft. |
| 1:07 | Design checks | A flat disc is also hard to keep stable. VEDA flags it and asks for a tethered flight test first. The physics decides what passes. |
| 1:17 | "How sure is VEDA?" panel | Every key number gets a 90% band from hundreds of runs (plus any test that could go either way). |
| 1:26 | Build pack window | Real motors and batteries with prices, the ducts and disc shell, wiring, a test plan and a CAD script. |
| 1:38 | Battery Lab, High-fidelity panel | Concept numbers are checked with real solvers: PyBaMM for cell heat, CalculiX for frames, OpenFOAM for airflow. |
| 1:47 | Battery Lab, Dubai delivery pack | The same agent designs battery packs, motors, delivery scooters and aircraft. Offline, on a phone, free. |
| 1:55 | Closing card | Any machine, any climate. Honest numbers. Try it free, no sign-in. joydeep1697.github.io/aero-sim-lab |

## Rules the recording follows

- No AI provider names on screen. The assistant is only "VEDA".
- Every result says *concept estimate* or *verified*; the captions say the example test is simulated.
- Safety: the build pack carries the high-voltage and fire warning.
- Standards: the pre-check never says "certified"; only an accredited lab certifies.
- The climate picker has 24 places; the video uses Dubai because the championship is in Dubai.
- The saucer is plain physics (ducted fans, momentum theory), labelled a concept estimate. No anti-gravity, no exotic propulsion.
- Voice-over: `VEDA_VOICE=1` speaks every caption with a built-in Windows voice (Hazel, Zira or David), offline.

## Record it

On GitHub: Actions, "Record VEDA demo video", Run workflow. A push that changes the recorder also runs it; it waits for the site to deploy first. It commits `videos/veda-demo.mp4`.

Locally (needs Python, `pip install playwright`, Google Chrome and ffmpeg):

```powershell
python -m http.server 8765 --directory web   # in a second window
$env:VEDA_URL = 'http://localhost:8765/'; $env:VEDA_CHANNEL = 'chrome'; $env:VEDA_VOICE = '1'; python tools/record_veda_demo.py videos/veda-demo.mp4
```
