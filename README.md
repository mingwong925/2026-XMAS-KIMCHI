# KIMCHI 聖誕遊戲派對

[Play on Vercel](https://2026-xmas-kimchi.vercel.app/)

- **Can Dash** (`/?game=can-dash`): finish one forward lap. Score is
  `round(60000 / seconds) + 100 × fish`. The score appears at the finish line
  while the kart coasts for two seconds. Use WASD or arrow keys, Space to drift.
- **Pet Kimchi** (`/?game=pet-kimchi`): follow the arrows using WASD or arrow
  keys. Mistakes restart the sequence without resetting the clock. Only timeouts
  cost hearts.

Both games support touch controls. Personal bests are stored in the browser;
there is no online leaderboard.

## Development

Use Node.js 22.12+ and `npm ci`, then `npm run dev`. `npm run build` type-checks
and builds the Vite site in `dist/`. Run `npm run preview` to test that build.
Vercel serves `dist/` from the repository root project. Keep game media under
`public/games/` and use root-relative `/games/` URLs.
