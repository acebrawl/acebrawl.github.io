# Ace Brawl

A stylized sky-pirate dogfighting browser game built with vanilla Three.js,
TypeScript, Vite and an authoritative WebSocket server.

## Hard rule

**Nothing is installed on `C:`.** Node, npm, dependencies and caches all live
inside this project folder. See `AGENTS.md`. Use the portable toolchain:

```powershell
$env:PATH = "D:\Giochi\AceBrawl\.toolchain\node-v24.22.3-win-x64;" + $env:PATH
```

## Run

Open two terminals in `D:\Giochi\AceBrawl`:

```powershell
# Terminal 1 — authoritative 20Hz game server (ws://localhost:3001)
npm run dev:server

# Terminal 2 — Vite client (http://localhost:5173)
npm run dev:client
```

Open `http://localhost:5173` in two browser tabs, enter a pilot name and press
**FLY** in each. Build verification: `npm run build`.

## Controls

| Input | Action |
| --- | --- |
| Mouse | Aim / steer (plane banks toward the cursor) |
| W / S | Throttle up / airbrake |
| A / D | Manual roll |
| Space / Shift | Afterburner (drains regenerating boost meter) |
| Left click | Fire autocannons |

## Structure

- `shared/` — network protocol, entity states and all tuning constants.
- `client/src/core/` — renderer, input and procedural Web Audio.
- `client/src/entities/` — arcade flight model, remote interpolation, drones,
  pooled tracers with swept collision.
- `client/src/graphics/` — procedural plane/world generation and VFX.
- `client/src/ui/` — reticles, lead pip, HUD, threats and match overlays.
- `server/src/` — authoritative room, hit validation and match lifecycle.

Simulation logic never instantiates Three.js math objects inside the render
loop, and all movement uses clamped delta time with exponential smoothing.
