# Pulse Box XR — Current Requirements

This document captures the current functional and technical requirements for **Pulse Box XR**, a beat-synced boxing exercise web application for **Meta Quest 3** and **PC browsers** (with Nintendo Switch Joy-Con or keyboard/mouse).

---

## 1. Target Platforms & Input Modes

| Mode | Runtime / API | Primary Controls |
| --- | --- | --- |
| **Meta Quest 3 Mixed Reality** | WebXR `immersive-ar` (`local-floor`, `bounded-floor`, optional `hand-tracking`) | Touch Plus controllers (with hand-tracking fallback), head tracking for squats/slips, `Y`/`B` height calibration |
| **Meta Quest 3 Full VR** | WebXR `immersive-vr` | Same as MR inside a 3D combat studio arena |
| **PC Switch Joy-Con (Motion)** | WebHID (`60Hz` 6-axis IMU + HD Rumble) in Chrome/Edge/Brave/Opera | Air punches (Jab/Cross, Hook, Uppercut), dual-hand squat dip, analog stick / `ZL`/`ZR`/`L`/`R`, `+`/`-` calibration |
| **PC Switch Joy-Con (Fallback)** | HTML5 Gamepad API (Firefox/Safari/Steam Input/BetterJoy) | Buttons, triggers, and analog stick motions |
| **PC Desktop / Touch** | Keyboard, Mouse, On-Screen Action Bar, AI Auto-Coach | `F`/`J` straights, `D`/`K` hooks, `C`/`M` uppercuts, `Space`/`S`/`↓` squat, `Q`/`E` slip, `R` calibrate |

### XR Menu Pointer Requirement
- During active boxing (`countdown`, `playing`, `coaching`), XR controllers render as **3D boxing gloves**.
- During non-boxing XR states (`lobby`, `summary`, `paused`), gloves automatically hide and controllers switch to **4.5 m laser pointers** with emitter tips, hit-clamped beams, glowing reticle dots, and hover highlights on the 3D spatial HUD buttons:
  - **Lobby:** Game mode tabs (`RUNWAY`, `MITT DRILLS`, `FANTASY RIFT`, `COACH DRILL`), routine selector row, `START WORKOUT`, `MR / VR ARENA`, `CALIBRATE HEIGHT`, and `EXIT XR`.
  - **Paused:** `RESUME`, `RESTART`, `END ROUND` / `END DRILL`, `BACK TO LOBBY`, plus `MR / VR ARENA` and `CALIBRATE HEIGHT`.
  - **Summary:** `REPLAY` / `REPLAY DRILL`, `NEXT WORKOUT`, `BACK TO LOBBY`, plus `MR / VR ARENA` and `CALIBRATE HEIGHT`.
- **Pause Controls:** `P` / `Esc` (desktop), `X`/`A` (Quest Touch Plus), `Plus`/`Start` (Switch Joy-Con in both WebHID and Gamepad modes), or a **raised, upright, steady left-hand thumb-index pinch above eye level held for 1.5 s** (Quest bare-hand tracking).

---

## 2. Core Rhythm Boxing Gameplay

### Strike Types & Target Pads
- **Hand Color Coding:** Left = Sky Cyan (`#0ea5e9`), Right = Solar Vermilion (`#f97316`), Power Finishers = Gold.
- **Punch Types:**
  - `straight` (Jab / Cross) — forward velocity check.
  - `hook` — lateral inward arc check.
  - `uppercut` — upward scoop check.
- **4-Lane, 2-Tier Spatial Grid:**
  - Lanes: Outer Left (`-0.46 m`), Inner Left (`-0.17 m`), Inner Right (`+0.17 m`), Outer Right (`+0.46 m`).
  - Tiers: `head` (`H - 0.17 m`) and `body` (`H - 0.44 m`) relative to calibrated standing height `H`.
- **Collision & Scoring:**
  - Swept segment-to-sphere collision using a 45 ms rolling velocity buffer to prevent fast punches from tunneling between frames.
  - Judgments: `PERFECT`, `GREAT`, `GOOD`, `WEAK`, `BAD_ANGLE`, `WRONG_HAND`, `MISS`.
  - Combo streak multipliers: `1x`, `2x` (8+), `4x` (20+), `8x` (36+).

### Head-Tracked Defensive Barriers
- **Duck (`↓`):** Triggered when head drops ≥ `0.23 m` below calibrated height `H`.
- **Slip Left (`←`) / Slip Right (`→`):** Triggered when head shifts ≥ `0.16 m` laterally from calibrated center.
- Barriers turn emerald green in real time when cleared and flash red on collision with haptic feedback.

### Workout Routines & Choreography
- **Timed Routines:**
  - *Bodycombat HIIT* — 126 BPM, 95s, Moderate
  - *Fundamentals 101* — 114 BPM, 75s, Warmup
  - *Championship Burn* — 136 BPM, 110s, High HIIT
- **Endless Mode:**
  - *Endless Pad Coach* — 128 BPM, adaptive phrase generation that ramps intensity at streak ≥ 14.
- **Duration Fill Rule:** Timed routines automatically loop their combo library phrases until ~6 beats before `durationSeconds` so targets continue arriving through the end of the round.

---

## 3. Fitness Boxing Features

1. **Stance Flip (`Orthodox` / `Southpaw` / `Auto-Flip`):**
   - Mirrors target hands, lanes (`3 - lane`), slip wall directions, and callout text (`LEFT` ↔ `RIGHT`).
   - `Auto-Flip` switches stance mid-round (at 50% duration for timed rounds, or every 45 s in Endless) with an audio/voice cue.
2. **Action Assist & Sit Fit Mode:**
   - Independent toggles for **Squats**, **Slips**, and **Body** shots (disabled body shots promote targets to `head` height).
   - **Sit Fit** preset disables squats and slips for seated or low-impact workouts.
3. **Spoken Coach Feedback (Digitized `edge-tts` MP3 + Browser Web Speech API):**
   - Unlocked on user launch click (`Voice: On/Off` toggle in topbar; also follows `Sound: On/Muted`).
   - **Meta Quest 3 / WebXR:** Always uses pre-rendered neural MP3 voice clips (`public/audio/voice/*.mp3`, generated via `edge-tts`) played through the shared WebAudio `AudioContext` so voice cues are audible even where Quest Browser mutes `speechSynthesis`.
   - **PC Browsers:** Defaults to **Digitized** (sampled MP3) and lets users switch between **Digitized** and **Browser API** (`window.speechSynthesis`) via the Lobby `VOICE` pills or Pause modal toggle (persisted in `localStorage`).
   - **Workout Mode:** Speaks short, throttled live feedback and wall cues rather than lagging combo names — e.g. `"Duck!"`, `"Slip left!"`, `"Watch the wall!"`, `"Hit harder!"`, `"Wrong hand!"`, `"Hook wider!"`, `"Hands up!"`, `"Nice streak!"`, plus countdown, stance switch, 10-second warning, and round completion.
4. **Daily Streak Calendar & Missions (`localStorage`):**
   - Tracks 7-day workout stamps, consecutive day streak, lifetime totals (rounds, punches, squats, kcal), and 3 daily missions (*Land 120 punches*, *Clear 8 dodges*, *Burn 15 kcal*).
   - Displayed in both the Lobby and Post-Workout Summary modal, plus active stance/streak in the XR 3D Spatial HUD header.

---

## 4. Stylised 3D Coach & Graded Coaching Mode

- **Stylised 3D Coach Avatar:**
  - Articulated procedural 3D trainer with mirror-coded gloves (viewer-left Cyan, viewer-right Orange) and beat-synced idle bounce.
  - **During Rhythm Workouts:** Positioned to the right of the runway (`x = 1.42 m`, `z = -2.85 m`) so oncoming pads remain unobstructed while mirroring each spawned punch/dodge.
- **Self-Paced Coaching Drill (`Coach Drill →`):**
  - Coach glides to center ring (`x = 0`, `z = -2.18 m`) and steps through up to 8 progressive moves (Jab, Cross, Left/Right Hook, Left/Right Uppercut, Squat Duck, Slip), respecting Southpaw mirroring and Action Assist / Sit Fit settings.
  - **3-Step Loop per Move:**
    1. `WATCH COACH`: Slow, exaggerated 3D demonstration with spoken form cue.
    2. `YOUR TURN`: Waits indefinitely for the player to perform the move (tracks peak 120 ms swing velocity for punches or head clearance for dodges).
    3. `GRADE`: Grades form and speed as **S / A / B** (or prompts retry on wrong hand) with a specific coaching tip, followed by a full drill evaluation summary.
- **Interactive Coach Mitt Drills (`Live Mitt Drills` tab):**
  - Coach steps to close sparring range (`z = centerZ - 1.34 * scale m`, scaled by player height) wearing procedural 3D focus mitts with hit-recoil springs and shrinking timing rings.
  - **Four Routines:** *Pad Work 101* (visual, 90s), *Pro Mitt Combos* (snap-paced with speed ramp, 105s), *Blind Callout IQ* (neutral leather mitts + spoken boxing numbers `1`–`6`, 95s), and *Coach Burnout* (rapid-fire alternating mitts & duck weaves, 75s).
  - **Player-Paced Combo & Counter-Swing Loop:** Swept segment-to-sphere collision against live mitt world positions with anti-double-hit rearm locks, initial-overlap locks, passive-guard speed deadzones, approach/closing-velocity filtering, and stricter wrong-hand core-radius/speed/grace gating, stance-relative numbering (Orthodox/Southpaw mirrored), Action Assist / Sit Fit filtering, and telegraphed horizontal duck bars / slip lane beams that upgrade the next punch to a **Gold Counter Mitt** (2× points) when cleared.
- **Fantasy Rift Combat (`Fantasy Rift` tab):**
  - Replaces the Coach Avatar with wave-spawned procedural fantasy foes emerging from the rift portal inside the `rift` arena theme (indigo-obsidian tiles, violet pillars, magenta/violet horizon glow; lobby theme is saved and restored automatically on exit).
  - **Four Encounters:** *Goblin Rift Raid* (95s, 118 BPM), *Citadel Gauntlet* (115s, 126 BPM), *Arcane Wyrm Boss* (120s, 132 BPM, fixed 3-phase raid boss), and *Endless Rift Survival* (endless, 128 BPM, boss every 4 waves).
  - **Four Procedural Archetypes:** *Shadow Imp* (lane darting), *Obsidian Golem* (2 breakable armor plates → 3.6s Stagger Frenzy with gold `ANY` weak-point core), *Runic Shield Knight* (movable hex shield that clangs blocked punches + dodge guard-break → Gold Counter Rune), and *Arcane Wyrm* (3-phase boss with flapping wings, animated jaw, fireball volleys, close hooks/uppers, and 4s Heart Core Stagger Frenzy).
  - **Combat Mechanics:** Swept collision on weak-points, anti-double-hit rearm locks, parryable arcane fireballs that reverse back into the enemy for heavy damage, and a **Stamina Shield** (`100%`, `+12%` dodge/parry, `-20%` hit, triggering **Second Wind** at `0%` that restores `40%` after 3 landed hits).

---

## 5. Non-Functional & Deployment Requirements

- **Zero External Runtime Dependencies:** All music grooves (including `'rift'` war-drums and D-minor bassline), focus-mitt and rift combat SFX (armor break, shield clang, fireball parry, enemy K.O.), and ring bells are synthesized in-browser via WebAudio; spoken coach cues use 87 bundled neural MP3 clips (`public/audio/voice/`, ~1.6 MB total) generated offline via `edge-tts`, with optional PC switching to the browser Web Speech API.
- **Responsive Desktop & XR UI:** Topbar fits on a single line at `1280×712`; lobby displays 3 mode tabs, 4 arena theme pills, and a compact 2×2 routine grid with zero vertical scrollbar on `.lobby-card` and `localStorage` persistence for options and progress.
- **HTTPS Hosting:** WebXR and WebHID require a secure context (`https://` or `localhost`). Deployed automatically to GitHub Pages on push to `main`.
