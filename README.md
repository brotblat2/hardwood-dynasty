# Hardwood Dynasty

Hardwood Dynasty is a browser basketball game with five-on-five, practice, configurable Blacktop, multi-season franchise management, a player career, and a separate private-room server.

## On the floor

Live games run a fixed 60 Hz simulation with five contact checks per frame during shot flight. The release meter follows the shooter. Catching in rhythm, defensive pressure, balance and fatigue affect the timing window. The lime underline on the scoreboard shows possession. A blue name under a teammate indicates your pass target.

- Hold **Space** and release in the green. Tap for an assisted shot. Drive with **Shift** to finish above the rim when the lane and player allow it. Use **V** for a pump fake.
- Press **K** with a direction for a move. Go sideways to cross, back to step back, or forward for a hesitation. Chain moves using the three energy pips. Hold **L** to post up.
- Tap **B** (gamepad **Y** / Triangle) to send the highlighted teammate on a cut. A dashed route marks the destination. Let go of the direction stick and tap Pass or Lob to lead the cutter. Tap Pass as the ball arrives for a quick swing to the next teammate.
- Call a screen with **G**, press again for an early slip, choose roll or fade with **F**, and use **R** to cycle tactics. Use **Tab** and a number for icon passing. **U**, **I** and **O** throw bounce, lob and flashy passes.
- Sprint toward the rim just after the crossover bounce to accelerate out of the move. Sprint and jump at an offensive rebound near the basket to try a putback. A grounded defender can wait out a pump fake. A jumping defender can fly past the shooter.
- The small arrow at your feet points to your defensive assignment. On defense, **L** assists lateral containment, **H** raises hands, **X** reaches and **Space** jumps. Hold **L** during a shot to box out. **E** switches defenders.
- **Practice** lets you choose any shooter and returns the ball after each attempt. Pause with **Escape** to review your shot chart or watch up to seven seconds of instant replay. Open the clip selector to revisit up to five highlights from your game. Choose **Tracking** to follow the ball, **Rim cam** for a finish at the basket, or **Close-up** to watch the ball handler and shooting motion. Replays are local to the current session.

## Play

Open the [game](https://hardwood-dynasty-chi.vercel.app/). Use **Play Now** to choose teams and period length. In **Rosters**, open a player's card to compare attributes and inspect their grade.

- **Desktop** — Move with WASD or arrows and sprint with Shift. Left-click the court or press Space to shoot. Tap for an assisted release or hold to time it. Right-click a teammate to pass directly, or press E or J for a pass in your movement direction. On defense, left-click to block and right-click to switch.
- **Phone** — Touch the lower-left movement area and drag from where your thumb lands. Push past the ring to sprint. Tap Shoot or hold and release. Tap Pass for a quick pass, swipe from Pass toward a teammate, or tap a teammate directly. Cut, Pick, Fake and Lob are directly above the main actions. Tap Pick again to slip. More opens advanced moves.
- **Dribbling** — Swipe the Cross button on a touch screen for a directional move. A standard gamepad is also supported.
- **Settings** changes controls, camera, and graphics. **Courtside** and **Player lock** offer closer views.

Franchise, MyPlayer, downloaded rosters, settings, and suspended exhibition games are saved in the current browser. Export roster packs in **Rosters**. A franchise keeps its own roster as trades and seasons progress.

## Run locally

```sh
npm ci
npm run dev
```

Node 24 is required. To enable private multiplayer, run the following in a second terminal.

```sh
npm run server
```

Open **Online** in each browser, create a room in one browser, and join with its code in the other. The frontend uses the local service on port 8787 in development. Production clients require a secure WebSocket address in **Settings** or in `VITE_MULTIPLAYER_URL` at build time. The [server guide](apps/multiplayer-server/README.md) covers container deployment and persistent room saves.

## Verify

```sh
npm run typecheck
npm test
npm run build
```

[Architecture, contributors, and release status](docs/architecture.md)

## NBA data

The roster includes 30 teams and 529 players. ESPN supplies player bios and reported contracts. BoxScore Lab season totals through November 23, 2026 are used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The game converts the season totals into its own ratings. The player card explains how each stat contributes. Strength, potential, and abilities without tracking data are estimated. [BoxScore Lab downloads](https://www.boxscorelab.com/downloads/)