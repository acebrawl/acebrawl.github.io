# Project Plan: Ace Brawl (Stylized Multiplayer Dogfighting Browser Game)

> **Progress log**
>
> - **UI / GAMEPLAY REDESIGN — COMPLETE.** Full cartoon-style menu and HUD
>   overhaul, real Lilita One / Barlow Condensed fonts, two game modes (FFA and
>   TDM), encrypted single-pilot XP/level vault, hold-Tab leaderboard, right-
>   mouse zoom, reworked flight/roll and boost balance, accurate cone island
>   collisions, collision/out-of-bounds deaths with plane-break debris and
>   respawn shield, enemy nameplates, contrails/speed lines/smoke, damage and
>   level-up feedback, radar cleanup and world fixes. See `CHANGELOG.md`.
>
> - **FINAL POLISH — COMPLETE.** Repo transferred to `acebrawl/acebrawl.github.io`
>   so the game lives at the root URL `https://acebrawl.github.io/` with no
>   personal name or path. Short speakable room codes, a lobby browser window,
>   a redesigned menu and the lobby-join overlay fix were added and verified
>   live. `README.md` is now player-focused; `AGENTS.md` reflects final setup.
>
> - **P2P CONVERSION — COMPLETE.** Render/server removed; Trystero/WebRTC
>   room transport with browser-side host authority, lobby room codes, invite
>   links and static GitHub Pages deployment. Two-peer join, hit, death,
>   killfeed and respawn verified.
>
> - **Phase 4 — COMPLETE.** Title/orbit screen with nickname + FLY, 5-minute
>   FFA timer, Top-5 scoreboard, killfeed, 15s podium with score reset,
>   off-screen threat chevrons, and full procedural Web Audio. Browser-verified
>   title flow, threats, killfeed, podium and rematch.
>
> - **Phase 3 — COMPLETE.** Authoritative 20Hz server, JSON protocol, hybrid
>   hit validation, 100ms snapshot interpolation with extrapolation, remote
>   trails/tracers, death/respawn and graceful disconnect. Two-tab browser test
>   passed for join, damage, kill, respawn and leave.
>
> - **Phase 2 — COMPLETE.** 200-tracer pool with swept collision, alternating
>   wing cannons, lead pip + bullet magnetism, 8 figure-eight AI drones, hit
>   flash/sparks/hitmarker, explosion + shake, 3s respawn, procedural audio.
>   Browser-verified hits, kills, explosions and respawn.
>
> - **Phase 1 — COMPLETE.** Scaffold, portable toolchain, procedural world,
>   low-poly plane, mouse-aim arcade flight, boost/FOV kick, banking, wingtip
>   ribbons and HUD reticles. `npm run build` passed across the workspaces that
>   existed at the time; browser-verified flight, boost, banking and collision reset.
>
> **Environment note:** Node/npm are portable and live only in
> `D:\Giochi\AceBrawl\.toolchain\`. Never install anything on `C:` (see `AGENTS.md`).
>
> **Note:** the architecture and directory blueprint below describe the original
> planned build. The final implementation is P2P-only — see the progress log and
> `AGENTS.md` for the current structure.

> **Instructions for AI Agents (OpenCode):**
>
> * Execute this plan **sequentially, one phase at a time**. Do not skip ahead or implement multiplayer networking before the single-player flight model is verified.
>
> * Keep code modular, strongly typed (TypeScript), and strictly decoupled between simulation logic and Three.js rendering.
>
> * Use custom arcade vector/quaternion math for flight. **Do not install heavy rigid-body physics engines** (e.g., Rapier, Cannon, Ammo).

## 1. Architecture & Tech Stack

### Core Stack

* **Monorepo Structure:** Single repository with `client/` and `server/` workspaces sharing a `shared/` types & constants package.

* **Client:** Vite + TypeScript + **Three.js (`three@^0.187.0` & `@types/three@^0.187.0`)** (Vanilla Three.js preferred over R3F for tight, zero-overhead `requestAnimationFrame` simulation loops and deterministic object pooling).

* **Server:** Node.js + TypeScript + `ws` WebSocket server with an authoritative `20Hz` tick loop (lightweight, zero magic, and transparent state serialization).

* **Styling / UI:** Minimalist HTML/CSS HUD overlay (`pointer-events: none` on container) using crisp SVG reticles and CSS transitions.

### Three.js (`0.187.0`) Conventions for Agents

* Install explicitly via `npm install three@latest @types/three@latest` (targeting `0.187.x`).

* Use modern ES module subpath imports (`three/addons/...` rather than deprecated `three/examples/jsm/...`).

* Use `SRGBColorSpace` (`renderer.outputColorSpace = THREE.SRGBColorSpace`) and `ACESFilmicToneMapping` for vibrant stylized colors.

* Use `renderer.setAnimationLoop(...)` instead of raw `requestAnimationFrame`.

### Directory Blueprint

```
/
├── shared/
│   ├── types.ts          # Network packet interfaces, Entity states, Input payloads
│   └── constants.ts      # Shared tick rates, world bounds, weapon cooldowns, speeds
├── client/
│   ├── index.html
│   ├── src/
│   │   ├── main.ts               # Entry point & main game loop
│   │   ├── core/
│   │   │   ├── Engine.ts         # Three.js Scene, Renderer, Camera, Lighting/Fog
│   │   │   ├── InputManager.ts   # Mouse cursor projection, keyboard state (WASD, Shift, Space)
│   │   │   └── SoundSynth.ts     # Web Audio API procedural engine hum, pew-pew, & explosions
│   │   ├── entities/
│   │   │   ├── Aircraft.ts       # Arcade flight math, quaternion orientation, boost state
│   │   │   ├── RemoteAircraft.ts # Snapshot interpolation buffer for enemy players
│   │   │   └── ProjectilePool.ts # Object-pooled tracers/bullets with swept raycast collision
│   │   ├── graphics/
│   │   │   ├── PlaneMeshBuilder.ts # Procedural low-poly stylized plane generator
│   │   │   ├── WorldBuilder.ts     # Floating sky islands, cloud rings, ocean floor, skybox
│   │   │   └── VFXManager.ts       # Wingtip ribbon trails, muzzle flashes, explosion spheres
│   │   ├── network/
│   │   │   └── NetworkClient.ts  # WebSocket connection, state interpolation, hit reporting
│   │   └── ui/
│   │       └── HUDManager.ts     # Mouse-aim reticle, lead indicator, health bar, killfeed
└── server/
    ├── package.json
    └── src/
        ├── index.ts              # HTTP + WebSocket server setup
        ├── GameRoom.ts           # Authoritative 20Hz loop, spawn points, score tracking
        └── CollisionValidator.ts # Server-side sanity checks for hit claims & world bounds

```

## 2. Art Direction & Visual Guidelines

* **Theme:** *Stylized Sky Pirates / Dieselpunk* (vibrant azure skies, warm terracotta floating islands, crisp white clouds, bright primary-colored aircraft).

* **Materials:** Use `THREE.MeshStandardMaterial` with `flatShading: true` or `THREE.MeshToonMaterial` with a 3-step gradient map.

* **Lighting & Atmosphere:**

  * `THREE.HemisphereLight` (Sky `#87CEEB`, Ground `#E09F5A`, intensity `0.8`).

  * `THREE.DirectionalLight` (Warm sun `#FFF5E4`, casting crisp shadows on islands).

  * `THREE.FogExp2` matching horizon color to hide world boundaries seamlessly.

* **Game Feel ("Juice"):**

  * Dynamic Camera FOV: Smoothly lerp camera FOV from `60°` (cruising) to `78°` (boosting) and `52°` (braking).

  * Camera Lag & Roll: Camera smoothly chases behind the plane's local `+Z` (or `-Z`) offset and inherits \~35% of the plane's roll angle so banking feels weighty.

  * Wingtip Trails: Continuous triangle-strip ribbons fading out over 1.2 seconds; widen and brighten during boost.

## 3. Phased Execution Roadmap

### Phase 1: Project Scaffold & The "Toy" Flight Controller (Single-Player)

**Goal:** A single stylized plane flying through floating islands with responsive, exhilarating Mouse-Aim arcade controls.

1. **Scaffold:** Initialize `shared/`, `client/`, and `server/` with TypeScript and Vite. Install `three@latest` (`^0.187.0`) and `@types/three@latest` in `client/`.

2. **Environment (`WorldBuilder.ts`):**

   * Generate a procedural stylized sky dome, a stylized reflective water plane at `Y = -200`, and 15–20 floating low-poly islands (inverted cones with flat grassy tops, stone arches, and fluffy multi-sphere clouds) scattered across a `2000 x 800 x 2000` arena.

3. **Procedural Plane (`PlaneMeshBuilder.ts`):**

   * Build a distinct low-poly fighter (fuselage, tapered wings, tail fin, cockpit canopy, and spinning front propeller). Accept a primary hex color parameter.

4. **Arcade Flight Physics (`Aircraft.ts`):**

   * Implement **Freelancer / War Thunder style Mouse-Aim**:

     * Track virtual cursor position on screen (`[-1, 1]` normalized coordinates).

     * Project cursor into a 3D target direction vector in front of the camera.

     * Smoothly slerp/rotate the plane's forward vector toward the target vector, automatically banking (rolling) into turns proportional to yaw rate.

     * Manual overrides: `A / D` applies direct roll; `W / S` adjusts throttle (Boost vs. Airbrake); `Space` or `Shift` triggers Afterburner boost (consumes regenerating boost meter).

     * Apply subtle gravity (`-9.8 m/s²`) that pulls the nose down if speed drops below stall threshold, and pulls the plane down slightly during inverted flight.

**Phase 1 Exit Criteria:**

* Running `npm run dev` opens a 60 FPS 3D sky world where the plane flies smoothly, banks naturally toward the mouse cursor, boosts with FOV kick + wingtip trails, and collides/resets cleanly if hitting an island or the water.

### Phase 2: Combat, Aiming Assist & Target Drones

**Goal:** Make shooting feel crisp, readable, and rewarding against moving AI target drones before adding network complexity.

1. **Weapon System (`ProjectilePool.ts`):**

   * Pre-allocate a pool of 200 glowing elongated tracer meshes.

   * Left-click fires alternating wing-mounted autocannons at `12 rounds/sec` with slight spread and high muzzle velocity (`450 m/s`).

   * Use **swept segment-to-sphere intersection** (`prevPos` to `currPos`) every frame so fast bullets never tunnel through targets.

2. **Aiming Assist & Lead Indicator (`HUDManager.ts`):**

   * Render two UI reticles: the **Mouse Aim Circle** (where you are steering) and the **Plane Nose Crosshair** (where the guns are actually pointing).

   * For the nearest enemy within `600m` inside a `25°` forward cone, compute the ballistic intercept point (`targetPos + targetVel * timeToImpact`) and project it onto the 2D screen as a **Lead Pip**.

   * Implement subtle **Bullet Magnetism** (`2.5°` cone): if the nose crosshair is close to the lead pip, bias bullet velocity slightly toward the intercept point.

3. **Target Drones & VFX (`VFXManager.ts`):**

   * Spawn 8 AI drones flying figure-eight paths around the floating islands.

   * On hit: flash target material emissive white for `50ms`, spawn spark particles, play synthesized hit-tick audio, and show a crisp `X` hitmarker on the HUD.

   * On kill (`HP <= 0`): trigger multi-sphere expanding low-poly explosion, camera micro-shake, and respawn drone after 3 seconds.

**Phase 2 Exit Criteria:**

* Player can hunt, lead, shoot down, and explode moving AI drones with clear visual/audio feedback and zero frame drops.

### Phase 3: Multiplayer Networking & State Synchronization

**Goal:** Replace/augment AI drones with real players over WebSockets with smooth interpolation and lag-tolerant hit detection.

1. **Shared Protocol (`shared/types.ts`):**

   * Define compact binary or JSON messages: `JOIN`, `WELCOME`, `PLAYER_UPDATE` (pos, quat, vel, throttle, isFiring, hp), `HIT_CLAIM`, `PLAYER_DIED`, `WORLD_STATE`.

2. **Authoritative Server (`server/src/GameRoom.ts`):**

   * Run a `20Hz` (`50ms` interval) broadcast loop sending active player states.

   * Manage player join/leave, assign distinct vibrant plane colors, track kills/deaths, and handle respawn timers (`3s`).

   * **Hybrid Hit Validation:** Clients run local hit detection against interpolated remote planes for immediate hitmarkers, sending `HIT_CLAIM { targetId, timestamp }`. The server validates distance plausibility (`< 700m`), alive state, and rate-limits fire rate before deducting HP and broadcasting `PLAYER_DIED`.

3. **Client Entity Interpolation (`RemoteAircraft.ts`):**

   * Maintain a `100ms` snapshot buffer for each remote player.

   * Interpolate `position` (linear) and `quaternion` (`slerp`) between the two snapshots bracketing `renderTime = serverTime - 100ms` so enemy planes glide smoothly without jitter.

   * Extrapolate up to `150ms` max if a packet drops.

**Phase 3 Exit Criteria:**

* Opening two browser tabs connects both players to the same sky arena; both see each other's planes banking, trailing, firing tracers, taking damage, exploding, and respawning in real time.

### Phase 4: Match Loop, Spatial Awareness & Polish

**Goal:** Turn the sandbox into a complete, playable competitive browser game.

1. **Off-Screen Threat Indicators (`HUDManager.ts`):**

   * If an enemy plane is outside the camera frustum, clamp a red directional chevron to the edge of a central screen ring (`radius: 35% viewport height`) pointing toward the enemy, scaled by proximity.

2. **Match Flow & UI:**

   * Minimalist translucent title overlay over the live background camera orbiting the sky islands: **Ace Brawl** logo, **Nickname Input + "FLY" Button**.

   * **5-Minute Free-For-All Deathmatch** loop: top-center match timer, live mini-scoreboard (Top 5 pilots), and a top-right killfeed (`PilotA ✈ PilotB`).

   * End-of-round podium overlay (`15s` countdown) showing MVP stats before resetting scores and respawning everyone.

3. **Procedural Web Audio (`SoundSynth.ts`):**

   * Continuous low-pass filtered sawtooth/noise oscillator modulated by airspeed/throttle for engine hum (zero external `.mp3` dependencies required).

   * Synthesized cannon thumps, hit ticks, and low-frequency boom explosions.

**Phase 4 Exit Criteria:**

* Complete playable loop from landing screen -> dogfighting -> death/respawn -> match end -> rematch, with zero external asset loading failures.

## 4. Coding Standards & Constraints for Agents

1. **Zero Allocations in Hot Loops:** Never instantiate `new THREE.Vector3()`, `new THREE.Quaternion()`, or `new THREE.Matrix4()` inside `update(dt)` or `animate()`. Pre-allocate module-level scratch vectors (`const _v1 = new THREE.Vector3()`).

2. **Delta-Time Independence:** All movement, rotation, cooldowns, and lerp factors must use clamped `dt = Math.min(rawDt, 0.05)` and frame-rate-independent exponential smoothing (`1 - Math.exp(-lambda * dt)`).

3. **Graceful Disconnects:** Ensure closing a browser tab immediately removes the player mesh, wingtip trail, and HUD indicator on all connected clients.

4. **Verification:** After completing each phase, run `npm run build` (TypeScript check) across `shared`, `client`, and `server` to guarantee zero type errors before proceeding.