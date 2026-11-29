<div align="center">

# 🛩️ Ace Brawl

**A colorful, fast-paced cartoon dogfighting game you can play with friends right in your browser.**

No download. No server. Just open a link and fly.

[**▶ PLAY NOW — acebrawl.github.io**](https://acebrawl.github.io/)

</div>

---

## What is it?

Ace Brawl is a stylized sky-pirate arcade flight game. Fly a low-poly fighter
through floating islands, clouds and a lighthouse, chase other pilots, lead your
shots and blow them out of the sky. Matches are quick, chaotic and built for a
couple of friends.

- **Two game modes** — Free For All (every pilot for themselves) and Team
  Deathmatch (Blue vs Red squadrons with team scores and team spawns).
- **Mouse steering** — move the cursor and your plane banks toward it; A/D adds
  manual roll that the camera follows.
- **Afterburner** — hold boost for a speed kick, air-speed streaks and a camera
  FOV punch. Boost is deliberately balanced with slow regeneration.
- **Pilot progression** — one encrypted local pilot account with XP, levels,
  callsign, and a match-end progression report. Kills (including bots) award XP,
  but only when the match finishes — quitting early banks nothing.
- **Smart HUD** — frameless corners, portrait + health ring + level badge, team
  score/timer, kill feed, compact radar, speed readout, hit markers, damage
  arrows and a hold-Tab leaderboard with K/D and levels.
- **AI drones** — eight named `[BOT]` pilots fly figure-eights around the islands
  and appear in the kill feed, radar and your XP tally.
- **Feedback that reads** — sharp-turn contrails, low-health smoke, plane-break
  debris on death, respawn screen, spawn shield and subtle firing shake.
- **Cel-shaded world** — toon-gradient islands and aircraft with ink outlines,
  hard shadows between objects, turquoise island coastlines, volumetric clouds
  and a deep blue cubemap sky with a drawn sun.
- **5-minute matches** — podium with team result, top pilots and your XP progress.

## Play with a friend

1. Both of you open **[acebrawl.github.io](https://acebrawl.github.io/)**.
2. Pick **FREE FOR ALL** or **TEAM DEATHMATCH**, then choose **CREATE ROOM**.
3. You'll get a short, easy-to-say code like `TIGER` or `INDIGO`.
4. Your friend can either:
   - pick your room from **BROWSE ROOMS** (the mode is shown on each listing), or
   - type the code into **JOIN BY CODE** and press **JOIN**.
5. **COPY LINK** sends a ready-made invite.

If a code doesn't belong to an open room, the game stays in the menu and shows a
clear error — it will never silently drop you into a solo match.

> **Good to know:** whoever creates the room is the host. The host's browser runs
> the match, so they need to stay in the game — if they leave, everyone returns
> to the lobby. For two tabs in the *same* browser, add `?ephemeral=1` to the
> second tab's URL.

## Controls

| Input | Action |
| --- | --- |
| **Mouse** | Steer / aim. The plane banks into the turn. |
| **W / S** | Throttle up / airbrake. |
| **A / D** | Manual roll (returns to auto-bank when released). |
| **Space** or **Shift** | Afterburner — uses a regenerating boost meter. |
| **Left click** | Fire the autocannons (light camera shake). |
| **Right mouse (hold)** | Zoom in for precision aiming. |
| **Tab (hold)** | Full match leaderboard — names, levels, K, D and K/D. |
| **Esc** | Open the in-match menu (Settings / Quit Match). The match keeps running. |

Cursor behaviour: hidden while flying, visible in menus and the match menu.

## Staying alive

- The **yellow diamond** is the lead indicator — where you should shoot a moving target.
- The **orange circle** shows where your guns point; the small four-petal reticle is your cursor aim. The thin orange ring marks the aircraft nose.
- Red arrows at the screen edge point to off-screen enemies; a red vignette plus arrow shows where damage came from.
- The radar shows only aircraft and bots: **blue** for squadron mates, **red** for enemies.
- Leaving the arena shows a gold arrow pointing back to the playable area. Stay
  out for more than five seconds and you are killed. Crashing into an island,
  another plane or a bot is also fatal and counts as a death.
- After respawning you get a brief **SPAWN SHIELD** — shown on screen — during
  which you can't be damaged.

## Progression

Click the profile card in the menu to open **PILOT ACCOUNT**. One callsign is
stored per browser in an encrypted local vault. Player kills award **100 XP**,
bot kills **60 XP**, and level thresholds increase as you advance. XP is staged
during a match and only committed when the match ends, so quitting early loses
it. The account panel lets you rename your pilot, reset progress, or delete the
account. Other players see your callsign and level in the room and leaderboard.

## Audio credits

The engine uses a CC0 retro engine loop from
[Freesound](https://freesound.org/), bundled locally. All other sound effects
are generated procedurally with the Web Audio API. Engine volume follows flight
state; no audio plays in the menu or while dead.

## For developers

Vite + TypeScript + Three.js client. Multiplayer uses
[Trystero](https://github.com/dmotz/trystero) over WebRTC: one player hosts the
room and runs the authoritative 20Hz match logic in their browser. There is no
backend server or database.

- **Repo:** https://github.com/acebrawl/acebrawl.github.io
- **Live site:** https://acebrawl.github.io/
- **Local development:** `npm run dev`, then open `http://localhost:5173`
- **Build check:** `npm run build`

Pushes to `main` automatically build and publish the site to GitHub Pages via
`.github/workflows/deploy.yml`.

Source layout: `client/src/core` (engine, input, audio, pilot vault),
`client/src/entities` (flight, aircraft, drones, tracers), `client/src/graphics`
(world, planes, effects, depth-aware cloud pass, cel shadow patch),
`client/src/network` (Trystero rooms, host authority) and `client/src/ui` (menus
and HUD). The six skybox faces live in `client/public/sky/`. Shared rules and
constants live in `shared/`.
A detailed history of the redesign is in [`CHANGELOG.md`](CHANGELOG.md).

### Local toolchain rule

**Nothing is installed on `C:`.** Node, npm and caches stay inside this project
folder. See [`AGENTS.md`](AGENTS.md) for the details.

---

*Built for fun — fly safe, shoot straight.*
