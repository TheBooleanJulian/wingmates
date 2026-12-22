# Wingmates

Aeroplane Chess (飞行棋) with plush toys on a tabletop: 2 to 4 players, bots, and later online rooms.
Idea by M7Cat. Spec: [docs/GDD.md](docs/GDD.md). Rulings the spec left open: [docs/rules.md](docs/rules.md).

**Status:** M0 (engine) done. M1 (stills) waiting for approval; see [pending.md](pending.md). Not playable yet.

```
engine/   rules, seeded dice, bots, board layout. Pure TypeScript, no imports from outside the folder
tests/    node --test suites
tools/    game simulator, board artwork generator
art/      board texture, palette, Blender source for plushies and stills
```

## Commands

Needs Node 22+.

| Command | Does |
|---|---|
| `npm test` | all tests |
| `npm run coverage` | tests plus coverage; fails under 95% branches |
| `npm run sim -- 39` | one bot game, logged move by move |
| `npm run sim -- stats 600` | bot win rates and game length |
| `npm run board` then `tools/board-png.ps1` | regenerate the board texture and `layout.json` |
| `blender -b -P art/plush.py -- all` | re-render the stills (Blender 4.5) |

The board art, Blender scene and rules all read one layout, `engine/board.ts`, so they can't drift apart.
Characters are addressed by slot (`char_a` to `char_d`), so a design can be swapped without touching the rules.
