# PULSE BOX XR — Meta Quest 3 & Switch Joy-Con Boxing Fitness

Beat-synced WebXR & PC motion boxing exercise game engineered for **Meta Quest 3** (VR & Color Passthrough Mixed Reality) and **PC Browsers with Nintendo Switch Joy-Con (L/R) Controllers**, modeled after **FitXR**, **Les Mills Bodycombat**, and **Fitness Boxing**.

**Live WebXR & Joy-Con App (HTTPS):** https://yudhiwidyatama.github.io/pulse-box-xr/

## Documentation

- [Current Requirements](docs/REQUIREMENTS.md) — Supported platforms, input modes, Fitness Boxing features, Coach Drill, and scoring rules.
- [Source Code Overview](docs/ARCHITECTURE.md) — Module map, architecture diagram, and build/deployment pipeline.

## Features

- **Meta Quest 3 Mixed Reality (`immersive-ar`) & Full VR (`immersive-vr`)**:
  - Toggle between full-color **Quest 3 Passthrough** (transparent AR canvas with floor stance guides and runway rails anchored in your room) and a 3D **Championship VR Combat Studio**.
- **PC Browser Mode with Nintendo Switch Joy-Con (L + R) Motion & HD Rumble**:
  - **Direct 60Hz WebHID 6-Axis IMU Motion** (Chrome, Edge, Brave, Opera): Pair Bluetooth Joy-Con (L) & Joy-Con (R) directly in the browser for real physical air-punching (**G-force velocity scoring**, **Gyro/Accelerometer Jab, Hook & Uppercut detection**, live 3D glove pitch/roll mirroring, synchronized dual-hand squat dip detection, and **Joy-Con HD Rumble** impact pulses).
  - **Fitness Boxing Smart Angle Assist & Sensitivity Modes**: Choose *Light (1.1G)*, *Standard (1.4G)*, or *Heavy (1.9G)* swing thresholds, plus toggleable *Smart Angle Assist* vs *Strict IMU Form*.
  - **HTML5 Gamepad API Fallback**: Automatic button, trigger, and flick-stick support in Firefox/Safari or via Steam Input / BetterJoy / Switch Pro Controller.
- **Directional Punch Physics & Swept Collision**:
  - **Left Glove (Sky Cyan)** & **Right Glove (Solar Vermilion)** sculpted 3D boxing gloves.
  - **Jab / Cross** (front-facing bullseye focus mitts), **Hooks** (angled lateral shields), **Uppercuts** (downward-tilted pads), and gold **Power Finisher** pads.
  - Swept segment-to-sphere collision prevents high-velocity punches from tunneling between frames.
- **Head-Tracked / Joy-Con Squats & Side-Slips**:
  - Automatic standing height calibration on Quest 3 (`Y` / `B` button) or Joy-Con (`+` / `-` button).
  - **Squat Low (`↓`)**, **Slip Left (`←`)**, and **Slip Right (`→`)** barriers turn emerald green live when cleared.
- **Workouts, Procedural WebAudio & 3D Spatial HUD**:
  - Four routines: **Bodycombat HIIT** (126 BPM), **Fundamentals 101** (114 BPM), **Championship Burn** (136 BPM), and **Endless Pad Coach** (128 BPM adaptive).
  - Zero-dependency WebAudio BPM synthesizer and velocity-scaled leather focus-mitt punch SFX.
  - Pre-rendered **edge-tts** neural MP3 coach voice clips (`public/audio/voice/`) for reliable audio on **Meta Quest 3 Browser** (where Web Speech API is muted), plus a **PC-only switcher** between *Digitized* and *Browser API* speech.

## Quick Start

```bash
npm install
npm run dev
```

To regenerate the coach voice MP3 clips after editing `src/voiceCatalog.json` (requires `edge-tts` installed in your Python environment):

```bash
python3 -m venv /tmp/edge-tts-venv && /tmp/edge-tts-venv/bin/pip install edge-tts
/tmp/edge-tts-venv/bin/python scripts/generate_voice_clips.py --force
# Or, when edge-tts is already on the active Python environment:
npm run generate:voices
```

### Playing on PC with Nintendo Switch Joy-Cons

1. Pair **Joy-Con (L)** and **Joy-Con (R)** with your computer's OS Bluetooth settings (hold the small Sync button on each Joy-Con rail until the green LEDs flash).
2. Open the live HTTPS URL (or `http://localhost:5173`) in **Chrome, Edge, Brave, or Opera**.
3. Click **Switch Joy-Con (PC)** → click **Pair Joy-Con (L)** and **Pair Joy-Con (R)**, test your punches with the live G-force swing meters, put on your wrist straps, and click **Start Joy-Con Workout**!
   - **Punch**: Swing Left or Right Joy-Con in the air on the beat (forward for Jab/Cross, wide horizontal arc for Hooks, upward scoop for Uppercuts).
   - **Squat & Slip**: Dip both hands down together in a squat, tilt **Analog Stick ← / ↓ / →**, or hold **ZL / ZR** (Squat) and **L / R** (Slip).

### Playing on Meta Quest 3

- **Live Hosted HTTPS (Easiest):** Open `https://yudhiwidyatama.github.io/pulse-box-xr/` in **Meta Quest Browser** and tap **Quest 3 Mixed Reality** or **Quest 3 Full VR**.
- **Over Local Wi-Fi LAN:** Run `npm run dev:quest-lan` and open `https://<YOUR-LAN-IP>:5173` in Meta Quest Browser.

## Desktop Keyboard & Mouse Controls

| Action | Left Glove | Right Glove | Defense / Utility |
| --- | --- | --- | --- |
| **Straight (Jab / Cross)** | `F` | `J` | — |
| **Hook** | `D` | `K` | — |
| **Uppercut** | `C` / `V` | `M` / `N` | — |
| **Squat / Duck** | — | — | Hold `Space` / `S` / `↓` |
| **Slip Left / Right** | — | — | Hold `Q` (Left) / `E` (Right) |
| **Calibrate Height** | — | — | `R` (or Quest `Y` / `B`) |
