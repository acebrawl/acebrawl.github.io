# Ace Brawl

A stylized sky-pirate dogfighting browser game built with vanilla Three.js,
TypeScript and Vite. **Multiplayer is peer-to-peer via Trystero/WebRTC — there
is no game server.** One player hosts a room; the host runs the authoritative
match logic, validates hits and broadcasts state.

Live: **https://jacopocolangelo.github.io/ace-brawl/**

## Hard rule

**Nothing is installed on `C:`.** Node, npm, dependencies and caches all live
inside this project folder. See `AGENTS.md`. Use the portable toolchain:

```powershell
$env:PATH = "D:\Giochi\AceBrawl\.toolchain\node-v24.22.3-win-x64;" + $env:PATH
```

## Play

1. Open the live URL (or `http://localhost:5173` in development).
2. Enter a pilot name and press **CREATE ROOM**. You get a short, pronounceable
   code like `INDIGO` — easy to read aloud.
3. Friends can either pick your room from the **OPEN ROOMS** list on their title
   screen, or type the code into **ROOM CODE** and press **JOIN**. You can also
   copy an invite link from the room badge.

Anyone with the code can join. The host must stay in the match; if the host
leaves, everyone returns to the lobby and the listing disappears. Codes are
unique among currently open rooms.

To test with two tabs **on the same browser**, open the second one with
`?ephemeral=1` appended to the URL (otherwise both tabs share one Trystero
identity and cannot connect). Real players on different browsers/devices need
nothing special.

## Run locally

```powershell
npm run dev
```

Then open `http://localhost:5173` in two tabs. Create a room in one, copy the
full code from the room badge, and join from the other. On localhost the game
uses ephemeral peer identities so two tabs count as two players.

Build verification: `npm run build`.

## Deploying

Pushes to `main` run `.github/workflows/deploy.yml`, which builds with
`npm ci --include=dev && npm run build` and publishes `client/dist` to GitHub
Pages. Static hosting only — no server, no database, no monthly fee.

## Structure

- `shared/` — protocol types, tuning constants and hit-validation logic.
- `client/src/core/` — renderer, input and procedural Web Audio.
- `client/src/entities/` — arcade flight, drones, pooled tracers, remote planes.
- `client/src/graphics/` — procedural plane/world generation and VFX.
- `client/src/network/` — Trystero transport and browser-side host authority.
- `client/src/ui/` — reticles, lead pip, HUD, threats and match overlays.

Simulation logic never instantiates Three.js math objects inside the render
loop, and all movement uses clamped delta time with exponential smoothing.
