# Pending

## Decided (2026-12-22)

- Characters approved: Butter the duckling, Kaya the frog, Taro the lop bunny, Lychee the axolotl
- Toys ride planes
- Camera: 35 degrees while planes move, overhead when still
- Game length is fine for now

## M2 playtest: Julian and M7Cat

- [ ] Play a full game on a computer and on a real phone (only emulated phone sizes have been tested)
- [ ] Tune animation lengths and camera in `shared/timing.ts`
- [ ] Camera stays low for 1.5 s after a move, so it doesn't bob between quick bot turns (`overAfter`). Right feel?
- [ ] A move plays itself when only one plane can go. Keep?

## M3 playtest: online

- [ ] Play a room together on two real phones, one on mobile data
- [ ] Right limits? 30 s per turn, 8 s before a bot covers for someone who dropped, places in a lobby kept 10 min (`shared/timing.ts`)
- [ ] Leaving a running game gives the seat to a bot for good. Closing the page doesn't. Keep?

## M4: public queue, Buttons and sound

- [ ] Sound (moved up from stretch by Julian, 2026-12-22): dice, hops, propeller flights, bonks, landings home and the win, with a mute button that is remembered. The GDD wants it soft (dice, felt thuds, pops) and muted by default on the web

- [ ] Names are free text. Fine between friends; strangers need a word filter or preset names
- [ ] Choose where balances and cosmetics live (see Later)

## Later

- [ ] First release target: web, itch.io or family only (GDD 8.4)
- [ ] Persistence for M4: the GDD says D1 or KV; the workspace standard is the shared Supabase project
- [ ] Check that "Wingmates" is free to use as a game title before a public release
- [ ] Create `main` on GitHub: pushes to it are blocked by the workspace hook, so `dev` is the default branch for now
- [ ] Connect Workers Builds once `main` exists; until then deploy with `npm run deploy`
- [ ] Merge `feature/register-wingmates` in tbj-brand
