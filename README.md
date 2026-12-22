# Wingmates

Aeroplane Chess (飞行棋) with plush toys on a tabletop: 2 to 4 players, bots, and later online rooms.
Idea by M7Cat. Spec: [docs/GDD.md](docs/GDD.md). Rulings the spec left open: [docs/rules.md](docs/rules.md).

**Status:** M2, playable against 1 to 3 bots in the browser. Online rooms are next (M3). Open items: [pending.md](pending.md).

## Screenshots

![Menu with the four plush characters on the board](docs/screenshots/menu.jpg)

![A game in progress, camera low while planes move](docs/screenshots/game.jpg)

## What it does

- Pick a character (Butter, Kaya, Taro or Lychee), a hat and wings; your choices are remembered in the browser
- Full rules with animated moves, jumps, shortcuts and bonks. Click or tap the table to skip an animation
- The camera drops to 35 degrees while planes move and returns overhead when the table is still
- Works with mouse, touch or keyboard (Space rolls, 1 to 4 pick a plane), and respects reduced motion

```
client/   the game: Three.js scene, plush fur, camera, menus
engine/   rules, seeded dice, bots, board layout. Pure TypeScript, no imports from outside the folder
tests/    node --test suites
tools/    game simulator, board artwork generator
art/      board texture, palette, Blender source for plushies and stills
```

## Commands

Needs Node 22+.

| Command | Does |
|---|---|
| `npm run dev` | play at http://127.0.0.1:8797 (`npm run dev:phone` to open it from a phone on your Wi-Fi) |
| `npm run build` | production build in `dist/` |
| `npm test` | all tests |
| `npm run coverage` | tests plus coverage; fails under 95% branches |
| `npm run sim -- 39` | one bot game, logged move by move |
| `npm run sim -- stats 600` | bot win rates and game length |
| `npm run board` then `tools/board-png.ps1` | regenerate the board texture and `layout.json` |
| `blender -b -P art/export.py` | rebuild the game models and wood texture (Blender 4.5) |
| `blender -b -P art/plush.py -- all` | re-render the stills |

The board art, Blender scene and rules all read one layout, `engine/board.ts`, so they can't drift apart.
Characters are addressed by slot (`char_a` to `char_d`), so a design can be swapped without touching the rules.

Playtest tuning lives in one file, `client/src/timing.ts`: every animation length and camera angle.
Test hooks: `?auto` lets a bot play your seat, `?speed=10` hurries, `?seed=39` fixes the dice.

The game has its own felt-and-paper look rather than the Unified UI (it's a `themed` repo in tbj-brand).
Dependencies: Three.js for rendering; Vite and TypeScript for development. Characters, planes and board are original,
built in code with AI assistance (Claude).

<!-- tbj:license:start · managed by tbj-brand — edits inside are overwritten -->
## License

This project is dual licensed.

- **Community Edition** — [GNU Affero General Public License v3 (AGPLv3)](LICENSE). Free to use, modify, and self-host. If you distribute a modified version or run it as a network service, you must make the corresponding source available.
- **Commercial License** — for organisations that want to embed, modify, or distribute this software without AGPLv3's obligations. See [COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md).
<!-- tbj:license:end -->
