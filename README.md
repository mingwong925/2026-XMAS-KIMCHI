# KIMCHI 聖誕遊戲派對

[Play on Vercel](https://2026-xmas-kimchi.vercel.app/)

- **Can Dash · 喵速飛車** (`/?game=can-dash`): finish one forward lap. Score is
  `round(60000 / seconds) + 100 × fish`. The full results panel appears at the
  finish line while the kart coasts for two seconds in the dimmed background.
  Use WASD or arrow keys, Space to drift.
- **Pet Kimchi** (`/?game=pet-kimchi`): follow the arrows using WASD or arrow
  keys. Mistakes restart the sequence without resetting the clock. Only timeouts
  cost hearts.

Both games support touch controls. Personal bests are stored in the browser;
there is no online leaderboard.

The deployed menu includes Touch UI, 3D quality, FPS / Draws, local scores and
the event log. The game switcher is visible by default on desktop and mobile.
Use `?game=can-dash&perf=1` for the performance overlay. Browser diagnostics
(`__sandboxMinigames` and `__canDashDebug`) operate on local test runs only.

## Development

Use Node.js 22.12+ and `npm ci`, then `npm run dev`. `npm run build` type-checks
and builds the Vite site in `dist/`. Run `npm run preview` to test that build.
Vercel serves `dist/` from the repository root project. Keep game media under
`public/games/` and use root-relative `/games/` URLs.
