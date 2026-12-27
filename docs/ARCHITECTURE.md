# Pulse Box XR — Source Code Overview

## 1. Tech Stack & Build

- **Runtime:** TypeScript (`~7.0.2`), Vite (`^8.4.3`), Three.js (`^0.187.0`), Tone.js (`^15.1.22`)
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
    Main --> Mitt["mittDrill.ts (MittDrillManager)"]
    Main --> Rift["riftCombat.ts (RiftCombatManager)"]
    Rift --> RiftEnt["riftEntities.ts (Procedural Enemies & VFX)"]
    Main --> Drill["coachingDrill.ts (Graded Drill Engine)"]
    Main --> Audio["audio.ts (WorkoutAudioEngine)"]
    Audio --> Music["musicEngine.ts (ToneMusicEngine)"]
    Main --> Voice["coachVoice.ts (CoachVoice)"]
    Main --> HUD3D["spatialHud.ts (SpatialHud)"]
    Main --> Progress["progress.ts (Streak, Missions & Options)"]
```

---

## 3. Repository & Module Map

### Entry & Styling
- **[index.html](file:///home/antigravity/pulse-box-xr/index.html)** — Application shell: 3D canvas container, simulated desktop MR backdrop, single-line top telemetry bar (`#hud-topbar`), compact top-center `#mitt-combo-strip` and `#rift-hud`, lobby drawer (`#lobby-panel`) with **Runway / Mitt Drills / Fantasy Rift** tabs, 4 arena theme pills (`Midnight`, `Rooftop`, `Gold`, `Rift`), and 2×2 routine grid, Joy-Con Motion Studio modal (`#joycon-modal`), live Coaching Drill card (`#coaching-hud`), Coach Summary modal (`#coach-summary-modal`), Workout Summary modal (`#summary-modal`), and desktop/touch strike pad footer.
- **[src/style.css](file:///home/antigravity/pulse-box-xr/src/style.css)** — Responsive dark obsidian/slate theme with CSS variables, 3-column mode tabs, tightened 2×2 routine grid, live mitt combo pills/timer bar, `#rift-hud` enemy HP/armor/shield/KO bar, stance/assist pills, 7-day streak stamps, mission chips, grade badges (`S`/`A`/`B`/`C`), and mobile breakpoints.

### Core Orchestration & Types
- **[src/main.ts](file:///home/antigravity/pulse-box-xr/src/main.ts)** — `PulseBoxXrApp`: initializes Three.js scene/renderer, binds DOM & Joy-Con & XR callbacks, manages `GamePhase` (`lobby`, `countdown`, `playing`, `coaching`, `paused`, `summary`), drives the main `requestAnimationFrame` / XR animation loop (including two-phase Live Mitt Drill sync and single-phase Fantasy Rift Combat updates with auto-theme save/restore), runs AI Auto-Coach across all three modes, dispatches throttled voice feedback, and updates 3D pointer raycasting.
- **[src/types.ts](file:///home/antigravity/pulse-box-xr/src/types.ts)** — Shared TypeScript interfaces and union types (`HandSide`, `PunchType`, `ObstacleType`, `EnvironmentMode`, `ArenaTheme` incl. `'rift'`, `GamePhase`, `StanceMode`, `WorkoutMode` incl. `'rift-combat'`, `MittStyle`, `MittDrillConfig`, `RiftEncounterStyle`, `RiftEnemyType`, `RiftCombatConfig`, `WorkoutOptions`, `HitJudgment`, `RoutineStep`, `WorkoutRoutine`, `GloveState`, `HeadPose`, `PunchResult`, `SessionStats`).

### XR, Input & Environment
- **[src/xrRig.ts](file:///home/antigravity/pulse-box-xr/src/xrRig.ts)** (~979 lines) — `QuestBoxingRig`:
  - WebXR session management (`immersive-ar` / `immersive-vr`), Touch Plus grip & hand-tracking fallback, and `Y`/`B` height calibration.
  - Procedural 3D boxing gloves with velocity-reactive knuckle glow and 45 ms rolling velocity window.
  - Auto-swapping XR laser pointers (`setPointerMode`, `getControllerRays`, `updatePointerVisual`) for menu interaction between rounds.
  - Desktop mouse/keyboard punch trajectories and Joy-Con pose/tilt integration.
- **[src/joycon.ts](file:///home/antigravity/pulse-box-xr/src/joycon.ts)** (~788 lines) — `JoyConManager`:
  - WebHID protocol driver for Nintendo Switch Joy-Con (L) & (R): 60 Hz IMU reports (`0x30`), accelerometer/gyro calibration, dynamic G-force swing detection, stroke classification (`straight` / `hook` / `uppercut`), dual-hand squat dip detection, and HD Rumble (`0x10`) feedback.
  - Sensitivity presets (`light`, `standard`, `heavy`), Smart Angle Assist toggle, and HTML5 Gamepad API fallback.
- **[src/arena.ts](file:///home/antigravity/pulse-box-xr/src/arena.ts)** — `CombatArena`:
  - Defines spatial constants (`STRIKE_ZONE_Z = -0.58`, `SPAWN_Z = -13.5`, `LANE_X`).
  - Supports `midnight`, `rooftop`, `championship`, and `rift` (indigo-obsidian, violet tiles/pillars, magenta/violet horizon glow) themes plus transparent Quest 3 Color Passthrough MR.

### Gameplay, Choreography & 3D HUD
- **[src/targets.ts](file:///home/antigravity/pulse-box-xr/src/targets.ts)** (~1003 lines) — `TargetAndObstacleManager`:
  - Spawns directional pads (bullseye mitts, angled hook shields, upward-angled uppercut pads, gold power pads) and squat/slip walls.
  - Performs swept segment-to-sphere collision, directional velocity dot-product validation, judgment scoring, and reusable shatter/sparkle particle effects (`triggerHitEffects`, `spawnFloatingLabel`).
- **[src/routines.ts](file:///home/antigravity/pulse-box-xr/src/routines.ts)** — `COMBO_LIBRARY`, `WORKOUT_ROUTINES`, `getRoutineMode`, `assembleSequence`, `generateEndlessPhrase`, and `transformStepForWorkout`:
  - Defines 4 Rhythm Runway routines, 4 Live Mitt Drill routines (`Pad Work 101`, `Pro Mitt Combos`, `Blind Callout IQ`, `Coach Burnout`), and 4 Fantasy Rift Combat encounters (`Goblin Rift Raid`, `Citadel Gauntlet`, `Arcane Wyrm Boss`, `Endless Rift Survival`).
  - Loops combo phrases to fill each runway routine's `durationSeconds`.
  - Applies Southpaw mirroring (`hand`, `3 - lane`, slip walls, callout text) and Action Assist / Sit Fit filtering at spawn time.
- **[src/spatialHud.ts](file:///home/antigravity/pulse-box-xr/src/spatialHud.ts)** (~330 lines) — `SpatialHud`:
  - World-space 3D canvas scoreboard showing score, streak/multiplier, timer, calories, stance, `SIT FIT` tag, streak days, and head stance.
  - Interactive 3D XR menu buttons with `raycastButtons()` and `setHoveredButtons()` hover feedback.

### Stylised 3D Coach, Fantasy Rift, Audio & Progression
- **[src/coachAvatar.ts](file:///home/antigravity/pulse-box-xr/src/coachAvatar.ts)** — `BoxingCoachAvatar`:
  - Procedural articulated 3D coach with inverse-kinematic elbow/knee placement, glowing visor/emblem, mirror-coded gloves, and attachable 3D focus mitts with spring hit recoil and telegraphed counter-swing visuals (duck noodle bar & slip lane beam).
  - Supports `side` (rhythm accompaniment), `center` (Coaching Drill), and `mitts` (close-range Live Mitt Drills) placements plus animated demos for all punches and dodges (hidden during Fantasy Rift Combat).
- **[src/mittDrill.ts](file:///home/antigravity/pulse-box-xr/src/mittDrill.ts)** — `MittDrillManager`:
  - Live player-paced pad-work engine with 12 stance-relative combos (`1`–`6`), Blind Callout IQ neutral mode, speed ramping, two-phase world-position collision sync, anti-double-hit rearm locks, and counter-swing apex grace windows that upgrade the next punch to a Gold Counter Mitt.
- **[src/riftEntities.ts](file:///home/antigravity/pulse-box-xr/src/riftEntities.ts)** — Procedural Three.js builders for Fantasy Rift Combat: `imp`, `golem` (breakable flank armor plates), `knight` (movable hexagonal shield), and `wyrm` (flapping wings, animated jaw, heart core), weak-point visuals (incl. gold `ANY` stagger core), parryable fireball projectiles, telegraphed duck/slip attack beams, and `disposeObject3D()`.
- **[src/riftCombat.ts](file:///home/antigravity/pulse-box-xr/src/riftCombat.ts)** — `RiftCombatManager`:
  - Wave/boss encounter state machine out of `SPAWN_Z = -13.5`, swept segment-to-sphere hit & fireball parry detection, anti-double-hit rearm locks, armor breaks, shield clangs, Stagger Frenzy cores, 3-phase Arcane Wyrm boss logic, and Stamina Shield with Second Wind recovery.
- **[src/coachingDrill.ts](file:///home/antigravity/pulse-box-xr/src/coachingDrill.ts)** (~231 lines) — `buildCoachDrillSequence`, `classifyPunchDirection`, `gradeCoachPunch`, `stepToCoachMove`:
  - Generates stance- and assist-aware drill steps and grades player punches (`S` / `A` / `B` / `C`) by hand, direction vector, and speed.
- **[src/audio.ts](file:///home/antigravity/pulse-box-xr/src/audio.ts)** — `WorkoutAudioEngine`:
  - Audio facade combining the switchable **`Tone Synth`** (`ToneMusicEngine`) and legacy **`Classic`** raw WebAudio groove (`hiit`, softer `gym`, and `'rift'` war-drum / D-minor bassline grooves) with automatic runtime fallback to `Classic` if Tone.js ever fails.
  - Synthesizes low-latency velocity-scaled leather mitt impact SFX, mitt pop snaps, counter-swing whooshes, dodge chimes, metallic ring bells, plus `playArmorBreak()`, `playShieldClang()`, `playFireballParry()`, `playEnemyKo()`, and `getAudioContext()` (shared with `CoachVoice` and `ToneMusicEngine`).
- **[src/musicEngine.ts](file:///home/antigravity/pulse-box-xr/src/musicEngine.ts)** — `ToneMusicEngine`:
  - Adaptive Tone.js procedural background music engine lazily initialized on the shared `AudioContext`, using a single sample-accurate `"16n"` `Tone.Loop` on `Tone.getTransport()`.
  - Provides routine-specific 5-stem arrangements (kick, snare, hi-hat/metal accents, bass, chords, arpeggio lead) across all 12 routines, sidechain pumping, `gym` swing, dynamic combo/multiplier intensity layering, countdown risers, summary chords, Rift boss phase / Stagger Frenzy hooks, and `CoachVoice` ducking.
- **[src/coachVoice.ts](file:///home/antigravity/pulse-box-xr/src/coachVoice.ts)** — `CoachVoice` & `isQuestBrowser()`:
  - Dual-engine spoken cue player: defaults to pre-rendered neural MP3 clips (`public/audio/voice/<id>.mp3`) decoded and played via WebAudio with group preloading (`core`, `mitt`, `rift`, `coach`), multi-clip fallback, and stale-playback sequence guards; supports optional PC switching to Web Speech API (`speechSynthesis`), while automatically forcing sampled playback on Meta Quest Browser and during active WebXR sessions. Emits `onSpeakingChange` callbacks for music ducking.
- **[src/voiceCatalog.json](file:///home/antigravity/pulse-box-xr/src/voiceCatalog.json)** & **[scripts/generate_voice_clips.py](file:///home/antigravity/pulse-box-xr/scripts/generate_voice_clips.py)** — Single source of truth for all 87 spoken coach phrases (`id`, `group`, `text`, optional `ttsText`) and the `edge-tts` batch generator script (`npm run generate:voices`) producing `public/audio/voice/*.mp3`.
- **[src/progress.ts](file:///home/antigravity/pulse-box-xr/src/progress.ts)** — `localStorage` persistence for `WorkoutOptions` (incl. `'rift'` arena theme, `voiceEngine`, and `musicEngine`), 7-day calendar stamps, consecutive day streak, daily missions, and lifetime workout stats.
