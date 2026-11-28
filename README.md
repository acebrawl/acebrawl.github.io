<div align="center">

# 🛩️ Ace Brawl

**A colorful, fast-paced dogfighting game you can play with friends right in your browser.**

No download. No account. No server. Just open a link and fly.

[**▶ PLAY NOW — acebrawl.github.io**](https://acebrawl.github.io/)

</div>

---

## What is it?

Ace Brawl is a stylized sky-pirate arcade flight game. You fly a low-poly
fighter through floating islands and clouds, chase other pilots, lead your shots
and shoot them out of the sky. Matches are quick, chaotic and made to be fun
with a couple of friends.

- **Mouse steering** — move the cursor and your plane banks toward it.
- **Afterburner** — hold boost for a speed kick, wider trails and a camera FOV punch.
- **Two reticles** — one shows where you're steering, one shows where your guns point. A yellow diamond marks where to aim.
- **5-minute free-for-all** — scoreboard, killfeed, explosions and an end-of-match podium.
- **AI drones** — practice targets fly figure-eights around the islands when you want to sharpen your aim.

## Play with a friend

1. Both of you open **[acebrawl.github.io](https://acebrawl.github.io/)**.
2. Type a pilot name and choose **CREATE ROOM**.
3. You'll get a short, easy-to-say code like `TIGER` or `INDIGO`.
4. Your friend can either:
   - pick your room from **BROWSE ROOMS**, or
   - type the code into **JOIN BY CODE** and press **JOIN**.
5. You can also press **COPY LINK** to send a ready-made invite.

The room code is unique while your room is open, and the lobby updates
automatically as rooms appear and disappear.

> **Good to know:** whoever creates the room is the host. The host's browser
> runs the match, so they need to stay in the game — if they leave, everyone
> returns to the lobby. On a different device or browser, nothing special is
> needed. If you want to test with two tabs in the *same* browser, add
> `?ephemeral=1` to the second tab's URL.

## Controls

| Input | Action |
| --- | --- |
| **Mouse** | Steer / aim. Your plane banks into the turn. |
| **W / S** | Throttle up / airbrake. |
| **A / D** | Roll left / right. |
| **Space** or **Shift** | Afterburner (uses a regenerating boost meter). |
| **Left click** | Fire the autocannons. |
| **Esc** | Close an open lobby window. |

## Tips

- Watch the **yellow diamond** — it's the lead indicator showing where to shoot a moving target.
- The **orange circle** is where your guns actually point; the **white circle** is where you're steering. Line them up with the diamond for hits.
- Short bursts work better than holding the trigger — the guns heat nothing, but spread makes long strings less accurate.
- Boost is fastest in level flight. Use it to close distance or escape a bad turn.
- Red arrows at the screen edge point to enemies outside your view.

## For developers

The game is a Vite + TypeScript + Three.js client. Multiplayer uses
[Trystero](https://github.com/dmotz/trystero) over WebRTC: one player hosts the
room and runs the authoritative match logic in their browser. There is no
backend server and no database.

- **Repo:** https://github.com/acebrawl/acebrawl.github.io
- **Live site:** https://acebrawl.github.io/
- **Local development:** `npm run dev`, then open `http://localhost:5173`
- **Build check:** `npm run build`

Pushes to `main` automatically build and publish the site to GitHub Pages via
`.github/workflows/deploy.yml`. Hosting is free and has no cold starts.

Source layout: `client/src/core` (engine, input, audio), `client/src/entities`
(flight, aircraft, drones, tracers), `client/src/graphics` (world, planes,
effects), `client/src/network` (Trystero rooms, host authority) and
`client/src/ui` (menus and HUD). Shared rules and constants live in `shared/`.

### Local toolchain rule

**Nothing is installed on `C:`.** Node, npm and caches stay inside this project
folder. See [`AGENTS.md`](AGENTS.md) for the details.

---

*Built for fun — fly safe, shoot straight.*
