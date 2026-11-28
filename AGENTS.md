# Project Rules — Ace Brawl

## HARD RULE: NEVER install anything on `C:`

All tools, runtimes, dependencies and caches **must remain inside
`D:\Giochi\AceBrawl`**. Do not use `winget`, system installers or global npm
installs. Do not rely on `%APPDATA%`, `%LOCALAPPDATA%` or `C:\Program Files`.

### Portable toolchain (already provisioned)

- Node: `.toolchain/node-v24.22.3-win-x64/node.exe`
- npm: `.toolchain/node-v24.22.3-win-x64/npm.cmd`
- The root `.npmrc` redirects npm cache/config into `.toolchain/`. It is
  local-only and is deliberately **not** committed or deployed.

Prepend the portable Node folder to `PATH` for each shell session:

```powershell
$env:PATH = "D:\Giochi\AceBrawl\.toolchain\node-v24.22.3-win-x64;" + $env:PATH
```

## Current state

- **Live game:** https://acebrawl.github.io/
- **Repo:** https://github.com/acebrawl/acebrawl.github.io
- **Multiplayer:** peer-to-peer via Trystero/WebRTC. The room creator runs
  `MatchAuthority` in-browser; there is no server workspace and no Render
  deployment.
- **Rooms:** short, pronounceable codes map to full Trystero room IDs through a
  public lobby room. The UI has a "Browse Rooms" window and a manual code join.
- **Hosting:** static GitHub Pages site published by
  `.github/workflows/deploy.yml` on every push to `main`.

## Build and verification

```powershell
npm run build   # typecheck + production client build
npm run dev     # local Vite dev server on http://localhost:5173
```

Verify with `npm run build` before pushing. `ace_brawl_development_plan.md`
records the original phased build; all four phases are complete.

## Code constraints

- No heavy rigid-body physics engines; custom arcade vector/quaternion math only.
- Strict separation between simulation logic and Three.js rendering.
- No `new THREE.Vector3/Quaternion/Matrix4` inside `update()`/`animate()` hot loops —
  use pre-allocated module-level scratch objects.
- Clamp `dt = Math.min(rawDt, 0.05)` and use frame-rate-independent smoothing
  `1 - Math.exp(-lambda * dt)`.
