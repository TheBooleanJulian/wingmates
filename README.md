# Wingmates

Aeroplane Chess (飞行棋) with plush toys on a tabletop: 2 to 4 players, bots, private rooms and public games.
Idea by M7Cat. Spec: [docs/GDD.md](docs/GDD.md). Rulings the spec left open: [docs/rules.md](docs/rules.md).

**Play:** https://wingmates.thebooleanjulian.dev

**Status:** v1.4.0. On the web. In English, 简体中文 and 繁體中文. Release checks: [docs/release.md](docs/release.md). Open items: [pending.md](pending.md).

## Screenshots

![Main menu beside the four plush characters](docs/screenshots/title.jpg)

| Splash | Settings |
|---|---|
| ![TheBooleanJulian startup logo with the version](docs/screenshots/splash.jpg) | ![Volume, graphics and controls](docs/screenshots/settings.jpg) |
| **News** | **Pause** |
| ![Patch notes, newest first](docs/screenshots/news.jpg) | ![Pause menu over a stopped game](docs/screenshots/pause.jpg) |

![In play on a phone held sideways](docs/screenshots/phone.jpg)

![Menu with the four plush characters on the board](docs/screenshots/menu.jpg)

![The wardrobe in Simplified Chinese, trying on balloons](docs/screenshots/shop.jpg)

![A game in progress, camera low while planes move](docs/screenshots/game.jpg)

![Waiting for a public game to start](docs/screenshots/public.jpg)

![An online room with two players and a bot](docs/screenshots/lobby.jpg)

![Open rooms anyone can join, on a phone](docs/screenshots/rooms.jpg)

![Today's quests and the achievements](docs/screenshots/goals.jpg)

## What it does

- Main menu, settings (volume, graphics, keys, text size, motion, language), news, pause menu, tutorial and a short story, from the shell all TheBooleanJulian games share: [docs/shell.md](docs/shell.md)
- Games against bots save by themselves in this browser, up to three at once. Online games can't be paused
- Join a public game: it starts 20 seconds after the first player arrives, with bots in the empty seats, and everyone gets a made-up name
- Finished games earn Buttons, spent on hats, scarves, wings, plane parts, dice and tables. Looks only, and other players see them. Private rooms are played on the host's table; in public games everyone sees their own
- Or pick an open room from the list. Every new room is for friends only until its host opens it to anyone; from then on everybody in it goes by a made-up name
- Three daily quests, the same for everyone and new at midnight in Singapore, and twelve achievements. Their Buttons arrive by themselves when a game ends
- Play with friends: create a room, share the link or its 6-character code, and fill empty seats with bots
- Drop out and come back: your seat is kept, and a bot covers for you after 8 seconds. Turns have a 30-second timer, shown on the player's card; miss two in a row and a bot plays for you until you press "I'm back"
- Six felt-face emotes in online games. No chat
- Background music and sound effects, all made in code. Off until you turn them on
- A save code brings your Buttons and items back, or to another device. The Santa hat is free every December (`GIFTS` in `shared/shop.ts`)
- Pick a character (Butter, Kaya, Taro or Lychee), and dress each one differently; your choices are remembered in the browser
- Full rules with animated moves, jumps, shortcuts and bonks. Click or tap the table to hurry a move along
- The camera drops to 35 degrees while planes move and returns overhead when the table is still
- Sound is off until you turn it on
- Works with mouse, touch or keyboard (Space rolls, 1 to 4 pick a plane, or choose your own keys), and respects reduced motion

```
client/   the game: Three.js scene, plush fur, camera, menus, connection
server/   room logic (room.ts), wallet rules (wallet.ts), their storage (store.ts) and the Cloudflare wrapper (index.ts)
db/       the database schema, applied through the shared thebooleanjulian-db repo
shared/   messages, checksum, timings, and the shop's catalogue and pay (shop.ts)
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
| `npm run dev:server` | the online server at http://127.0.0.1:8787, also used by `npm run dev` (run `npm run build` first; needs Node 22.19 or newer) |
| `npm run deploy` | build and deploy to Cloudflare Workers (needs Node 22.19 or newer) |
| `node tools/online-test.mjs URL SPEED` | two headless browsers play a full online game, with a dropped connection and a refresh |
| `node tools/public-test.mjs URL SPEED` | two headless browsers meet in public games, earn Buttons, buy a hat and see each other wear it |
| `node tools/rooms-test.mjs URL` | a host opens a room, a stranger joins it from the list, and typed names stay hidden |
| `node tools/online-attack.mjs URL` | tries to cheat, impersonate, flood, guess room codes and get things for free |
| `node tools/fit-test.mjs URL` | checks that every message, button and the board fit at seven screen sizes |
| `node tools/shell-test.mjs URL` | plays through the splash, menus, saves and pause, and takes screenshots |
| `node tools/db-local.mjs` | a local Postgres for the server and tests (set `PG_BIN`; `stop` ends it) |
| `node tools/outage-test.mjs` | stops the local database during a game and checks the player is still paid |
| `npm test` | all tests; set `TEST_DATABASE_URL` to include the database ones |
| `npm run coverage` | tests plus coverage; fails under 95% branches |
| `npm run sim -- 39` | one bot game, logged move by move |
| `npm run sim -- stats 600` | bot win rates and game length |
| `npm run board` then `tools/board-png.ps1` | regenerate the board texture and `layout.json` |
| `blender -b -P art/export.py` | rebuild the game models and wood texture (Blender 4.5) |
| `blender -b -P art/plush.py -- all` | re-render the stills |

The board art, Blender scene and rules all read one layout, `engine/board.ts`, so they can't drift apart.
Characters are addressed by slot (`char_a` to `char_d`), so a design can be swapped without touching the rules.

Playtest tuning lives in one file, `shared/timing.ts`: every animation length, camera angle and online time limit. The server paces games with it too, so deploy after changing it.
Test hooks: `?auto` lets a bot play your seat, `?speed=10` hurries, `?seed=39` fixes the dice.

The game has its own felt-and-paper look rather than the Unified UI (it's a `themed` repo in thebooleanjulian-brand).

**How online play works.** Each room is one Durable Object. It rolls the dice, checks every move and sends out each step with a
checksum; browsers replay the step with the same rules engine and ask for a fresh copy if the checksum differs. A player is known
only by a random token kept in their browser: no accounts, and rooms are deleted 30 minutes after the last person leaves.

**Languages.** Each is one file in `client/src/lang` with the same shape as `en.ts`; `index.ts` lists them. The first visit follows the browser's language, and `?lang=zh-Hant` opens
the game in one. To add one, copy `zh-hans.ts` and translate it: the compiler and `tests/lang.test.ts` point out anything missing.

**Buttons.** Wallets are in Postgres (Supabase, schema `wingmates`), filed under a hash of a random key kept in the player's browser, so clearing
the browser's data loses access. If the database is away, games go on and rooms pay for up to 3 days once it's back.
To hand out Buttons, add a row to `wingmates.codes` with a number of `buttons`; write your own `code` (6 to 32 capitals, digits or dashes) or
leave it out to get a random one. Anyone can use a code, once each. `max_uses` limits it in all, `expires_at` ends it, and `repeatable` lets the same player use it again and again.
Players type it in under Dress up. Rooms pay wallets directly when a game ends: once per game, and only players who took at least half of their own turns.
Games against bots run in the browser, so their result can't be checked; those pay half, at most 10 times a day, and only after 2 minutes. What the browser says about quests in such a game is capped (`cleanTally`), not checked.
Quests and achievements are listed in `shared/goals.ts`, with their pay; add one there and in each language file.

Dependencies: Three.js for rendering and `postgres` to reach the database; Vite, TypeScript and Wrangler for development. Characters, planes and board are original,
built in code with AI assistance (Claude).

<!-- tbj:license:start · managed by thebooleanjulian-brand — edits inside are overwritten -->
## License

This project is dual licensed.

- **Community Edition** — [GNU Affero General Public License v3 (AGPLv3)](LICENSE). Free to use, modify, and self-host. If you distribute a modified version or run it as a network service, you must make the corresponding source available.
- **Commercial License** — for organisations that want to embed, modify, or distribute this software without AGPLv3's obligations. See [COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md).
<!-- tbj:license:end -->
