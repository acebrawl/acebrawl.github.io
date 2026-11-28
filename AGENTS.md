# Project Rules — Ace Brawl

## HARD RULE: NEVER install anything on `C:`

All tools, runtimes, dependencies, caches, and generated files **must remain inside
`D:\Giochi\AceBrawl`**. Do not use `winget`, system installers, or global npm installs.
Do not rely on `%APPDATA%`, `%LOCALAPPDATA%`, or `C:\Program Files` for anything.

### Portable toolchain (already provisioned)

- Node: `.toolchain/node-v24.22.3-win-x64/node.exe`
- npm: `.toolchain/node-v24.22.3-win-x64/npm.cmd`
- npm `prefix`, `cache`, and config files are redirected by the root `.npmrc`
  into `.toolchain/`.

Always invoke npm/node through the paths above (or prepend the portable Node
folder to `PATH` for the current shell session):

```powershell
$env:PATH = "D:\Giochi\AceBrawl\.toolchain\node-v24.22.3-win-x64;" + $env:PATH
```

## Current architecture

Multiplayer is **peer-to-peer via Trystero** (`client/src/network/`). There is no
server workspace and no Render deployment. The room host runs `MatchAuthority`
in-browser; the client is deployed as static files to GitHub Pages.

## Build order

`ace_brawl_development_plan.md` records the original phased build. All four
phases are complete; the networking phase was later converted from the
authoritative WebSocket server to the P2P transport. Verify with
`npm run build` before pushing.

## Code constraints (from the plan)

- No heavy rigid-body physics engines; custom arcade vector/quaternion math only.
- Strict separation between simulation logic and Three.js rendering.
- No `new THREE.Vector3/Quaternion/Matrix4` inside `update`/`animate` hot loops —
  use pre-allocated module-level scratch objects.
- Clamp `dt = Math.min(rawDt, 0.05)` and use frame-rate-independent smoothing
  `1 - Math.exp(-lambda * dt)`.
