# Ace Brawl

A stylized sky-pirate dogfighting browser game built with vanilla Three.js,
TypeScript, Vite and an authoritative WebSocket server.

## Hard rule

**Nothing is installed on `C:`.** Node, npm, dependencies and caches all live
inside this project folder. See `AGENTS.md`. Use the portable toolchain:

```powershell
$env:PATH = "D:\Giochi\AceBrawl\.toolchain\node-v24.22.3-win-x64;" + $env:PATH
```

## Deploy for free (Render)

The game is **single-origin**: the Node server serves the built client and the
WebSocket at `/ws` on the same port, so one free web service is enough.

1. Create a GitHub repo from this folder (the repo is already initialised and
   committed; `.toolchain/`, `node_modules/` and `dist/` are ignored).
2. Sign up at <https://render.com> (free, no card needed) and choose **New → Web Service**.
3. Connect the GitHub repo. `render.yaml` is included, so Render should fill in:
   - Build: `npm ci && npm run build`
   - Start: `npm run start`
   - Health check: `/health`
   - Plan: `free`
4. Deploy and share the `https://…onrender.com` URL.

Free-tier notes: the service sleeps after 15 minutes of no traffic and takes
about a minute to wake up; you get 750 free instance-hours per month. Tell your
testers the first load may take a moment. See <https://render.com/docs/free>.

### Quick test without deploying

For a same-night test, expose the single port with a free tunnel while both
local servers are running:

```powershell
cloudflared tunnel --url http://localhost:3001
```

Send whichever `https://*.trycloudflare.com` URL it prints to your tester. The
tunnel URL changes when you restart it, and this only works while your PC stays
on. (You can also expose port 5173 instead; the dev proxy handles `/ws`.)

## Run

Open two terminals in `D:\Giochi\AceBrawl`:

```powershell
# Terminal 1 — authoritative 20Hz game server (ws://localhost:3001)
npm run dev:server

# Terminal 2 — Vite client (http://localhost:5173)
npm run dev:client
```

Open `http://localhost:5173` in two browser tabs, enter a pilot name and press
**FLY** in each. The Vite dev proxy forwards `/ws` to the server on port 3001.

For the production single-port version: `npm run build` then `npm run start`,
and open `http://localhost:3001`. Build verification: `npm run build`.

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
