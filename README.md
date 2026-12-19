# PULSE BOX XR — Meta Quest 3 Boxing Fitness

Beat-synced WebXR boxing exercise game engineered for **Meta Quest 3** (VR & Color Passthrough Mixed Reality), modeled after **FitXR** and **Les Mills Bodycombat**.

**Live WebXR App (HTTPS — Meta Quest 3 Browser Ready):** https://yudhiwidyatama.github.io/pulse-box-xr/

## Features

- **Meta Quest 3 Mixed Reality (`immersive-ar`) & Full VR (`immersive-vr`)**:
  - Toggle between full-color **Quest 3 Passthrough** (transparent AR canvas with floor stance guides and runway rails anchored in your room) and a 3D **Championship VR Combat Studio**.
- **Directional Punch Physics & Swept Collision**:
  - **Left Glove (Sky Cyan)** & **Right Glove (Solar Vermilion)** sculpted 3D boxing gloves attached to Meta Quest Touch Plus controllers (with WebXR Hand Tracking fallback).
  - **Jab / Cross** (front-facing bullseye focus mitts), **Hooks** (angled lateral shields requiring inward arc velocity), **Uppercuts** (downward-tilted pads requiring upward drive velocity), and gold **Power Finisher** pads.
  - Swept segment-to-sphere collision prevents high-velocity Quest 3 punches from tunneling between frames, paired with rolling 45 ms velocity power scoring and proportional Touch Plus haptics.
- **Head-Tracked Squats & Side-Slips**:
  - Automatic standing height calibration on XR session entry (recalibrate anytime with Quest `Y` / `B` button or `R` key).
  - **Squat Low (`↓`)**, **Slip Left (`←`)**, and **Slip Right (`→`)** barriers turn emerald green live when your head clears the obstacle zone.
- **Workouts, Procedural WebAudio & 3D Spatial HUD**:
  - Four routines: **Bodycombat HIIT** (126 BPM), **Fundamentals 101** (114 BPM), **Championship Burn** (136 BPM), and **Endless Pad Coach** (128 BPM adaptive).
  - Zero-dependency WebAudio BPM synthesizer and velocity-scaled leather focus-mitt punch SFX.
  - World-space 3D scoreboard and ray-clickable between-round XR controls.
- **Interactive Browser 3D Mode + Auto-Coach**:
  - Playable on desktop/laptop via keyboard, mouse, or touch controls, plus an **Auto-Coach** toggle to preview full beat-synced combinations.

## Quick Start

```bash
npm install
npm run dev
```

### Playing on Meta Quest 3

- **Over Wi-Fi LAN (HTTPS required by WebXR on non-localhost IPs):**
  ```bash
  npm run dev:quest-lan
  ```
  Open `https://<YOUR-LAN-IP>:5173` in **Meta Quest Browser**, accept the local dev certificate prompt, and tap **Quest 3 Mixed Reality** or **Quest 3 Full VR**.
- **Over USB with `adb reverse`:**
  ```bash
  adb reverse tcp:5173 tcp:5173
  npm run dev
  ```
  Open `http://localhost:5173` in **Meta Quest Browser**.
- **Hosted HTTPS:** Build static assets with `npm run build` and deploy `dist/` to any HTTPS static host (Cloud Run, Firebase Hosting, GitHub Pages, Vercel, Netlify).

## Desktop Controls

| Action | Left Glove | Right Glove | Defense / Utility |
| --- | --- | --- | --- |
| **Straight (Jab / Cross)** | `F` | `J` | — |
| **Hook** | `D` | `K` | — |
| **Uppercut** | `C` / `V` | `M` / `N` | — |
| **Squat / Duck** | — | — | Hold `Space` / `S` / `↓` |
| **Slip Left / Right** | — | — | Hold `Q` (Left) / `E` (Right) |
| **Calibrate Height** | — | — | `R` (or Quest `Y` / `B`) |
