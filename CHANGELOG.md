# Changelog — Ace Brawl UI & gameplay presentation redesign

This log records the full redesign pass performed after the original P2P build
was complete. Gameplay rules, controls and network transport were preserved;
the work focused on presentation, feedback and a small number of gameplay
systems that were added on top of the existing authoritative model.

## Cel-shaded rendering pass

- Replaced the procedural sky dome with a six-face cubemap backdrop in
  `client/public/sky/`, colour-graded to a deep blue sky with white clouds and a
  drawn sun aligned with the lighting baked into the cubemap.
- Moved volumetric clouds to a depth-aware fullscreen pass (`CloudRenderer.ts`)
  with a short light march for self-shadowing, so low banks can mix with the
  islands without being clipped by the ocean.
- Reworked the water: Gerstner swell with painted cel bands, turquoise coastal
  shallows and foam rings around islands, sparse sun dashes, and horizon haze
  matched to the sky so the sea/sky edge dissolves.
- Switched islands and aircraft to gradient-mapped `MeshToonMaterial` with ink
  outlines and a narrow silhouette-only rim; aircraft cast shadows but do not
  self-receive. `CelShadows.ts` thresholds the filtered shadow lookup to a hard
  cel edge without dither.
- Re-enabled hard shadow casting between islands and aircraft while suppressing
  self-shadow acne on cones, grass caps and the half-torii arches.
- Copied the supplied `px/nx/py/ny/pz/nz` cubemap assets into the repo (the
  originals in `D:\Download` were left untouched).

## Presentation

### Main menu
- Rebuilt with **Lilita One** (logo/headings) and **Barlow Condensed** (labels,
  buttons, names, numbers), loaded as real Google Fonts.
- Large outlined `ACE BRAWL` logo upper-left, illustrated biplane backdrop, live
  3D island/ocean/cloud scene and a 3D lighthouse on the central island.
- Vertical chunky nav: **PLAY / GARAGE / SETTINGS / LEADERBOARDS / QUIT**, with
  PLAY highlighted orange/yellow.
- Clickable profile card (avatar, username, level orb, XP bar) opening the pilot
  account panel.
- Tagline replaced with a smaller, subtler **“Fly safe, shoot straight.”**
- Game mode selector (FFA / TDM), name input (spaces allowed), create/browse/join
  flows preserved; invalid room codes now show a clear red error and never start
  a match.
- Responsive layout down to narrow phone widths; text overflow guarded with
  ellipsis.

### In-game HUD
- Frameless, corner-anchored layout: portrait + circular health + level badge
  upper-left, score/timer top-centre, kill feed upper-right, radar lower-left,
  speed lower-right. Centre of the screen kept clear.
- Removed the always-on scoreboard and control hint — hold **Tab** for the full
  leaderboard (names, levels, K, D, K/D), with team colours in TDM.
- Radar simplified to aircraft/bot dots only: blue teammates, red enemies,
  yellow ring for out-of-bounds contacts, red state when you leave the arena.
- Reticles restyled: compact four-petal aim reticle with centre dot, thin orange
  nose ring, hollow gold lead diamond, small hit marker.
- Floating enemy nameplates for the engaged target and recently hit enemies;
  bots use random callsigns with a `[BOT]` prefix.
- Kill confirmation banner (`ENEMY DOWN`, `+100 XP` / `+60 XP`) and kill feed
  entries with a `YOU` tag.

## Gameplay & modes

- **Free For All** and **Team Deathmatch** added end-to-end: mode selection,
  lobby listing metadata, welcome payload, alternating team assignment,
  team-specific spawns, friendly-fire disabled in TDM, team scores and podium
  result banner.
- Flight tuning: tight speed band (120–170 m/s), reduced boost bonus (30) and
  much slower boost regeneration; afterburner no longer feels unfair.
- A/D manual roll fixed (target accumulates independently of the smoothed bank),
  camera roll inheritance raised so the view banks with the plane, and release
  eases back to normal auto-bank.
- Right-mouse zoom (38° FOV) with smooth return.
- Collision accuracy: islands are now analytic cones instead of overlapping
  spheres, removing phantom hits.
- Island/plane/bot collisions are fatal and counted as deaths; world-boundary
  exits warn with a course arrow and kill after five seconds.
- Brief post-respawn damage immunity (`SPAWN SHIELD`) shared over the network.

## Progression

- Single encrypted local pilot vault: callsign, level, XP, kills and bot kills.
- XP staged during a match and committed only when the match ends normally;
  quitting or host loss discards it.
- Level-up toast during play and level/XP progression panel on the podium.
- Account panel: rename, reset progress, delete account. Pilot level/callsign
  are shared with the room via player state.

## Feedback & effects

- Contrails only on sharp turns, with smooth fade in/out from the wingtips.
- Air-speed streaks only while afterburner is held.
- Low-health smoke, plane-break debris on death, explosion + shake.
- Subtle sustained firing shake (rotational camera jitter, not plane vibration).
- Directional damage vignette/arrow, respawn screen with countdown, spawn shield
  badge, and level-up toast.

## World

- Water plane enlarged beyond the camera far plane so its square edge is hidden.
- Decorative lighthouse added to the island nearest the arena centre.

## Audio

- The engine uses one locally bundled **CC0 Freesound** loop; all other effects
  are the original procedural Web Audio synthesis. The engine fades out in
  menus, on death and after the match.

## Documentation & delivery

- README rewritten for players and developers, reflecting the current feature
  set and controls.
- `CHANGELOG.md` added for this redesign history.
- Development plan progress log updated.
- Production build verified with `npm run build` before commit.
