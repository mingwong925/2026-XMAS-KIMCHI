# KIMCHI 的零食任務

A browser-based kart game about collecting taiyaki snacks for KIMCHI in a stylized office. The kart is 0.273 scene units long, with matching collision bounds; each light caramel-colored taiyaki is 0.211 units long. The chase camera retracts and refocuses near walls.

The red-line office circuit has rounded bends, red-and-white curbs and a pennant arch at the start/finish line. Two Christmas trees stand on solid gift parcels spanning the central shortcut gaps. Their visible bases block the kart without adding invisible walls to the track. The original white box is placed beside the east glass wall before the game's collision grid is built. The game includes a 3-2-1 countdown, a light driving trail, and drift boosts with smoke and sparks.

## Run

From this folder, run:

```sh
python3 -m http.server 8000
```

Then open <http://localhost:8000>. The game downloads Three.js from jsDelivr and loads the office (`assets/office-track-edited.glb`), kart (`assets/car.glb`) and golden-brown taiyaki (`assets/taiyaki.glb`). The ten pickups share one model exported from `../fish.fbx`.

## Controls

On desktop and mobile, the on-screen drift button sits above the accelerator and brake at bottom left. The two steering arrows sit at bottom right.

On phones, use the fullscreen button in the race menu if supported. In iPhone Safari, use Share → Add to Home Screen and launch the game from that icon to play without the address bar.

- `W` / `Up`: accelerate
- `S` / `Down`: brake or reverse
- `A` / `D` or `Left` / `Right`: steer
- `Space`: drift
- `Esc`: pause

The supplied soundtrack loops from the start countdown, pauses with the game, and stops at the result screen. Toggle it with the music-note button (red: on, grey: off).

Phones and computers use the same acceleration and speed limits: about 11 km/h on the track before a drift boost. On phones the left controls are ▲ (accelerate), ▼ (brake/reverse) and drift. Holding drift also accelerates; use the right steering buttons with it to drift through a turn. Braking overrides both accelerator buttons. The HUD shows time and snacks collected, not speed. Keyboard players use manual throttle and Space to drift. White barriers follow the outside of each bend, with curb-red chevrons pointing in the direction of travel; the straights remain open.

Drifting builds outward slip (about a 29-degree slide at cruising speed) and twin tire-smoke trails. The chase camera follows part of the slide angle so the kart's sideways stance is visible; grip returns progressively on release. From the countdown onward the kart gently pulses in width without changing its collision box. Reduced-motion mode disables this engine animation.

Collect all 10 taiyaki for KIMCHI in any order to finish immediately. There are no laps or checkpoints. The time score is 60,000 divided by active play time in seconds, rounded to the nearest point (60 seconds earns 1,000 points). The best completion time is stored separately from old lap records. Furniture uses approximate scene-mesh bounds against a heading-aligned kart collision box. Flat chair footprints are tightened to fit the chairs, and thin wall, glass, and door meshes receive collision bounds as well.

The left glass-room doors keep their closed transforms from the Blender export. The brown office doors also use their visible leaf bounds, and movement is checked in short steps so a fast kart cannot skip thin panels between frames.

Glancing contact lets the kart slide along a barrier or wall. A blocked head-on movement stops the kart instead of bouncing it backwards. Steering near obstacles is limited to a clear angle so the driver can reverse out.
