# Pulse Box XR — Source Code Overview

## 1. Tech Stack & Build

- **Runtime:** TypeScript (`~7.0.2`), Vite (`^8.4.3`), Three.js (`^0.187.0`)
- **APIs:** WebXR Device API (`immersive-vr`, `immersive-ar`), WebHID API, HTML5 Gamepad API, WebAudio API, Web Speech API (`speechSynthesis`), `localStorage`
- **Scripts ([package.json](file:///home/antigravity/pulse-box-xr/package.json)):**
  - `npm run dev` — local Vite dev server (`http://localhost:5173`)
  - `npm run dev:quest-lan` — HTTPS dev server via `@vitejs/plugin-basic-ssl` for Quest 3 LAN testing
  - `npm run build` — `tsc && vite build` (outputs to `dist/`)
- **CI/CD ([.github/workflows/deploy-pages.yml](file:///home/antigravity/pulse-box-xr/.github/workflows/deploy-pages.yml)):** Builds and deploys `dist/` to GitHub Pages on every push to `main`.

---

## 2. High-Level Architecture

```mermaid
flowchart TD
    Main["main.ts (PulseBoxXrApp)"] --> Rig["xrRig.ts (QuestBoxingRig)"]
    Main --> JC["joycon.ts (JoyConManager)"]
    Main --> Arena["arena.ts (CombatArena)"]
    Main --> Targets["targets.ts (TargetAndObstacleManager)"]
    Main --> Routines["routines.ts (Choreography & Filters)"]
    Main --> Coach3D["coachAvatar.ts (BoxingCoachAvatar)"]
    Main --> Drill["coachingDrill.ts (Graded Drill Engine)"]
    Main --> Audio["audio.ts (WorkoutAudioEngine)"]
    Main --> Voice["coachVoice.ts (CoachVoice)"]
    Main --> HUD3D["spatialHud.ts (SpatialHud)"]
    Main --> Progress["progress.ts (Streak, Missions & Options)"]
```

---

## 3. Repository & Module Map

### Entry & Styling
- **[index.html](file:///home/antigravity/pulse-box-xr/index.html)** (~445 lines) — Application shell: 3D canvas container, simulated desktop MR backdrop, single-line top telemetry bar (`#hud-topbar`), 2×2 lobby drawer (`#lobby-panel`), Joy-Con Motion Studio modal (`#joycon-modal`), live Coaching Drill card (`#coaching-hud`), Coach Summary modal (`#coach-summary-modal`), Workout Summary modal (`#summary-modal`), and desktop/touch strike pad footer.
- **[src/style.css](file:///home/antigravity/pulse-box-xr/src/style.css)** (~1363 lines) — Responsive dark obsidian/slate theme with CSS variables, 2×2 routine grid, stance/assist pills, 7-day streak stamps, mission chips, grade badges (`S`/`A`/`B`/`C`), and mobile breakpoints.

### Core Orchestration & Types
- **[src/main.ts](file:///home/antigravity/pulse-box-xr/src/main.ts)** (~1609 lines) — `PulseBoxXrApp`: initializes Three.js scene/renderer, binds DOM & Joy-Con & XR callbacks, manages `GamePhase` (`lobby`, `countdown`, `playing`, `coaching`, `paused`, `summary`), drives the main `requestAnimationFrame` / XR animation loop, runs AI Auto-Coach, dispatches throttled voice feedback, and updates 3D pointer raycasting.
- **[src/types.ts](file:///home/antigravity/pulse-box-xr/src/types.ts)** (~132 lines) — Shared TypeScript interfaces and union types (`HandSide`, `PunchType`, `ObstacleType`, `EnvironmentMode`, `GamePhase`, `StanceMode`, `WorkoutOptions`, `HitJudgment`, `RoutineStep`, `WorkoutRoutine`, `GloveState`, `HeadPose`, `PunchResult`, `SessionStats`).

### XR, Input & Environment
- **[src/xrRig.ts](file:///home/antigravity/pulse-box-xr/src/xrRig.ts)** (~979 lines) — `QuestBoxingRig`:
  - WebXR session management (`immersive-ar` / `immersive-vr`), Touch Plus grip & hand-tracking fallback, and `Y`/`B` height calibration.
  - Procedural 3D boxing gloves with velocity-reactive knuckle glow and 45 ms rolling velocity window.
  - Auto-swapping XR laser pointers (`setPointerMode`, `getControllerRays`, `updatePointerVisual`) for menu interaction between rounds.
  - Desktop mouse/keyboard punch trajectories and Joy-Con pose/tilt integration.
- **[src/joycon.ts](file:///home/antigravity/pulse-box-xr/src/joycon.ts)** (~788 lines) — `JoyConManager`:
  - WebHID protocol driver for Nintendo Switch Joy-Con (L) & (R): 60 Hz IMU reports (`0x30`), accelerometer/gyro calibration, dynamic G-force swing detection, stroke classification (`straight` / `hook` / `uppercut`), dual-hand squat dip detection, and HD Rumble (`0x10`) feedback.
  - Sensitivity presets (`light`, `standard`, `heavy`), Smart Angle Assist toggle, and HTML5 Gamepad API fallback.
- **[src/arena.ts](file:///home/antigravity/pulse-box-xr/src/arena.ts)** (~329 lines) — `CombatArena`:
  - Defines spatial constants (`STRIKE_ZONE_Z = -0.58`, `SPAWN_Z = -13.5`, `LANE_X`).
  - Switches cleanly between full 3D VR Combat Studio (neon pillars, floor grid, beat-reactive rails) and transparent Quest 3 Color Passthrough MR.

### Gameplay, Choreography & 3D HUD
- **[src/targets.ts](file:///home/antigravity/pulse-box-xr/src/targets.ts)** (~1003 lines) — `TargetAndObstacleManager`:
  - Spawns directional pads (bullseye mitts, angled hook shields, upward-angled uppercut pads, gold power pads) and squat/slip walls.
  - Performs swept segment-to-sphere collision, directional velocity dot-product validation, judgment scoring, and shatter/sparkle particle effects.
- **[src/routines.ts](file:///home/antigravity/pulse-box-xr/src/routines.ts)** (~452 lines) — `COMBO_LIBRARY`, `WORKOUT_ROUTINES`, `assembleSequence`, `generateEndlessPhrase`, and `transformStepForWorkout`:
  - Loops combo phrases to fill each routine's `durationSeconds`.
  - Applies Southpaw mirroring (`hand`, `3 - lane`, slip walls, callout text) and Action Assist / Sit Fit filtering at spawn time.
- **[src/spatialHud.ts](file:///home/antigravity/pulse-box-xr/src/spatialHud.ts)** (~330 lines) — `SpatialHud`:
  - World-space 3D canvas scoreboard showing score, streak/multiplier, timer, calories, stance, `SIT FIT` tag, streak days, and head stance.
  - Interactive 3D XR menu buttons with `raycastButtons()` and `setHoveredButtons()` hover feedback.

### Stylised 3D Coach, Audio & Progression
- **[src/coachAvatar.ts](file:///home/antigravity/pulse-box-xr/src/coachAvatar.ts)** (~474 lines) — `BoxingCoachAvatar`:
  - Procedural articulated 3D coach with inverse-kinematic elbow/knee placement, glowing visor/emblem, and mirror-coded gloves.
  - Supports `side` (rhythm accompaniment) and `center` (Coaching Drill) placements plus animated demos for all punches and dodges.
- **[src/coachingDrill.ts](file:///home/antigravity/pulse-box-xr/src/coachingDrill.ts)** (~231 lines) — `buildCoachDrillSequence`, `classifyPunchDirection`, `gradeCoachPunch`, `stepToCoachMove`:
  - Generates stance- and assist-aware drill steps and grades player punches (`S` / `A` / `B` / `C`) by hand, direction vector, and speed.
- **[src/audio.ts](file:///home/antigravity/pulse-box-xr/src/audio.ts)** (~307 lines) — `WorkoutAudioEngine`:
  - Beat-synced WebAudio synthesizer (kick, snare, hi-hat, bassline), velocity-scaled leather mitt impact SFX, dodge chimes, and metallic ring bells.
- **[src/coachVoice.ts](file:///home/antigravity/pulse-box-xr/src/coachVoice.ts)** (~188 lines) — `CoachVoice`:
  - Web Speech API wrapper with `voiceschanged` caching, user-gesture `unlock()`, `resume()`, and post-`cancel()` dispatch delay for Chromium compatibility.
- **[src/progress.ts](file:///home/antigravity/pulse-box-xr/src/progress.ts)** (~259 lines) — `localStorage` persistence for `WorkoutOptions`, 7-day calendar stamps, consecutive day streak, daily missions, and lifetime workout stats.
