# GDD — Aeroplane Chess: Plush Edition (working title)

Origin: M7Cat's idea, 22 Dec 2026. For: Claude Opus to execute. Owner: Julian (TheBooleanJulian) + M7Cat.
Status: draft spec. Milestone-gated; stills/proof before each phase.

## 0. IP gate — read first

The four reference characters are **Peach & Goma** (Mochi Mochi Peach Cat) and **Bubu & Dudu** — existing commercial sticker IP, not ours. Rules:

- **Private prototype / family play:** reference plush renders are fine as placeholders.
- **Any public release (itch.io, web, store):** characters must be original designs *inspired by* the chibi-plush couple genre (round bodies, dot eyes, ω mouth, blush) — new species/colours/names, no traced silhouettes, no series names in title/marketing. Aeroplane Chess itself is a traditional public-domain game (飞行棋); board layout may follow the standard board.
- Cosmetics economy must never sell likenesses of Peach/Goma/Bubu/Dudu.

Opus: build with placeholder character slots (`char_a`…`char_d`) so originals drop in without refactor.

## 1. Concept

Classic Aeroplane Chess (4 players, 4 planes each) re-skinned as photorealistic plush toys on a physical board on a table. 2.5D camera: fixed isometric-ish view with slight parallax/dolly on events; board and plushies are 3D, UI is 2D overlay. Cosy, tactile, toy-like — felt, stitching, soft shadows, warm tabletop light.

Modes:
1. **Single player vs bots** (1 human + 1–3 bots, difficulty tiers).
2. **Online private room** — create/join by 6-character room code.
3. **Online public matchmaking** — quick queue, fill with bots after timeout.
4. (Stretch) Local pass-and-play.

Progression: wins/placements earn **Buttons** (soft currency) → unlock cosmetics (hats, clothes, scarves, plane skins, board/table themes). No pay-to-win, no stats. Daily first-win bonus. All cosmetics visual only.

## 2. Rules (standard Aeroplane Chess, lock these)

- Board: standard 4-colour cross board, 52-cell main track, 4 hangars, 4 home columns, centre finish. Shortcuts (dashed flight paths) and same-colour jump cells per standard rules.
- Roll 6 to launch a plane from hangar to start cell. Roll 6 again = extra turn; three consecutive 6s = forfeit turn (config flag, default on).
- Landing on opponent plane sends it back to hangar. Landing on own colour cell jumps forward to next same-colour cell; shortcut cells fly across (dashed paths) — chain jumps resolve in order, no infinite loops.
- Exact roll required to enter centre; overshoot bounces back.
- First to bring all 4 planes home wins; remaining places continue or end by host setting (default: game ends, placements by planes home then distance).
- Turn timer online: 30s, auto-roll/auto-move (random legal) on timeout; disconnect = bot takeover, rejoin by room code + seat token.

Opus: implement rules as a pure, deterministic state machine (`engine/`) with seeded RNG, fully unit-tested, zero rendering/network imports. Server and client both run it; server is authoritative online.

## 3. Tech stack (match house pattern)

- **Client:** Three.js (2.5D board scene) + vanilla JS/TS UI overlay, single-page app. Version + short hash on main screen (house rule).
- **Server:** Cloudflare Workers + Durable Objects (one DO per room = authoritative state, WebSocket). Public queue DO for matchmaking, and another for the list of rooms their hosts opened to anyone (2026-12-23). No Zeabur (sunsets 31 Dec 2026).
- **Persistence:** DO storage for rooms; Supabase Postgres (decided 2026-12-23, was D1 or KV) for accounts-lite (guest ID + display name, no passwords v1), Buttons balance, cosmetics owned/equipped.
- **Bots:** heuristic policy in engine package (launch > capture > jump > advance furthest; difficulty = randomness + lookahead depth).
- **Deploy:** Cloudflare Pages (client) + Workers (server); itch.io embed build as secondary target.

## 4. Art direction

- **Board:** photorealistic printed board on a wooden table, soft window light, slight depth of field at edges. Board texture generated/painted at 2048², standard layout, muted premium palette (not primary-school saturated).
- **Plushies:** 4 characters × 4 planes = each player's planes are mini plush of their character riding tiny felt planes, or character-as-plane with propeller hat (pick in M1 stills). Photoreal plush: PBR felt/fur shader, stitched seams, button eyes. Model in Blender or source CC0 plush base and re-skin; originals per §0 before public.
- **Camera:** fixed 2.5D — perspective ~35° tilt, gentle idle sway in the menu only (2026-12-23; none in game or with reduced motion), event dolly (capture, launch, win) with ease; no free orbit in v1 (stretch: drag to peek).
- **Animation:** hop-along-cells movement with squash-and-stretch, dice tumble (3D die on table), capture = bonk + spin back to hangar, win = confetti + plush bounce. All ≤1.2s, skippable by tap.
- **Audio (stretch):** soft dice, felt thuds, UI pops. Mute default on web.

## 5. Cosmetics & economy

- Earn: win 100 Buttons, 2nd 60, 3rd 40, 4th 25; daily first win +100; vs bots at 50% rate.
- Shop: hats (propeller cap, santa, graduation…), outfits, scarves, plane skins, dice skins, board/table themes. Prices 150–1,500. Rotating weekly featured set (client-side schedule v1).
- Quests and achievements (added 2026-12-23, asked for by Julian): three daily quests at 40 to 50 Buttons, twelve achievements at 50 to 400, paid automatically at the end of a game (`shared/goals.ts`).
- Equip per character; visible to all players in room. No trading, no real-money purchases in v1 (revisit only with Julian's explicit call).

## 6. Milestones (proof-gated)

- **M0 — Engine:** rules state machine + bots + tests (≥95% branch on move legality). Proof: test report + CLI simulated game log.
- **M1 — Stills:** board texture, one plush character modelled/rendered photoreal, camera framing stills ×3. Proof: stills sheet for Julian/M7Cat approval before building scene. **Gate: character originality check (§0).**
- **M2 — Local playable:** Three.js scene, vs bots, full game loop, cosmetics stub (equip from local save). Proof: playable build link + full-game video/GIF.
- **M3 — Online rooms:** Workers + DO, room code create/join, authoritative sync, reconnect, turn timer. Proof: two-browser test, latency + desync log.
- **M4 — Public queue + economy:** matchmaking, Buttons, shop, persistence, sound (moved up from stretch, 2026-12-22). Proof: end-to-end earn→buy→equip in public match.
- **M5 — Polish/release:** itch.io page, web deploy, credits (M7Cat idea credit), AI-use disclosure per platform rules.

## 7. Anti-scope (v1)

No chat (emotes only, stretch), no ranked ladder, no real-money IAP, no native apps, no free camera, no custom rules editor.

## 8. Open decisions for Julian + M7Cat

1. Character originals: species/names/colours for the two couples (needed before M1 gate). Settled: see [characters.md](characters.md).
2. Plush-as-plane vs plush-riding-plane.
3. Title (must not reference Peach/Goma/Bubu/Dudu).
4. Public release target first: web, itch.io, or family-only.
