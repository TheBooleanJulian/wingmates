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

- [x] Sound (moved up from stretch by Julian, 2026-12-22): dice, hops, propeller flights, bonks, landings home and the win, with a mute button that is remembered. The GDD wants it soft (dice, felt thuds, pops) and muted by default on the web

- [x] Strangers get made-up names in public games; free text stays for private rooms
- [x] Balances move to Supabase (decided 2026-12-23)
- [x] A wallet belongs to one browser: clearing its data loses the Buttons, and Safari may do that after 7 days without a visit. Add a recovery code? Yes: the save code, v1.2.0
- [ ] Listen to the sounds on real speakers and a phone (`client/src/sound.ts`); they were only checked by machine
- [ ] Prices and pay right? The cheapest item is 150; a public win pays 100, plus 100 once a day (`shared/shop.ts`)
- [ ] Is 20 seconds the right wait for a public game? (`shared/timing.ts`)
- [ ] Santa hat and graduation cap were free in M2 and M3, and now cost 300 and 400

## M5: release on the web (decided 2026-12-23)

- [x] Apply `db/20261223090000_wingmates.sql` and provision the role and Hyperdrive (branch `feature/wingmates-schema` in thebooleanjulian-db)
- [x] Deploy, then run the live checks
- [ ] After a month or so, remove `WalletObject`: it only moves wallets from before Supabase
- [ ] itch.io is not planned for now

## v1.1.0: feedback from M7Cat and Julian (2026-12-23)

- [x] Light birch table, free and the default; dark oak stays free. Seven more tables, seven dice, six wing prints, five plane kits
- [x] Private rooms use the host's table; everyone rolls their own die
- [x] English, Simplified and Traditional Chinese
- [x] Bonus codes work for any player
- [x] Apply `db/20261223150000_wingmates_shared_codes.sql` (confirmed on the live site: a repeatable code pays twice, others once)
- [ ] Have someone who reads Chinese well check the translations (`client/src/lang/zh-*.ts`): they were made with AI
- [ ] Malay and Tamil

## v1.2.0: second playtest (2026-12-23)

- [x] Turn clock on the player's card; a bot takes over after two missed turns, until "I'm back"
- [x] Emotes, background music, save code, free Santa hat in December
- [x] Eager taps no longer skip animations: a tap plays the rest of a move 5 times faster, and flurries of taps don't count
- [ ] Listen to the music on real speakers and a phone (`client/src/music.ts`); it was only checked by machine
- [ ] Real accounts (Google or email sign-in)? The save code covers getting progress back; sign-in needs an outside service and stores personal data
- [ ] Have the new Chinese texts checked too

## v1.3.0: open rooms, goals and motion (2026-12-23)

- [x] The menu button asks before leaving a game against bots
- [x] Open rooms: a list to join from, and a switch for the host. New rooms start as friends only
- [x] Three daily quests and twelve achievements
- [x] Toys float while they wait; the menu camera drifts slowly
- [ ] Apply `db/20261223200000_wingmates_progress.sql` **before** merging to `main`: without the new column no wallet can be read
- [ ] Do the quest and achievement amounts feel right next to shop prices? (`shared/goals.ts`)
- [ ] Is the floating the right strength, in the menu and from above? (`IDLE` and `CAMERA.drift` in `shared/timing.ts`)

## v1.4.0: the shared game shell (2026-12-24)

- [x] Merged into `dev` 2026-12-24. That did not change the live site: Workers Builds builds `main` now
- [ ] Release 1.4.0: apply the progress migration above first, then merge `dev` into `main`
- [ ] No database change is needed
- [ ] Try it on a real phone, both ways up, and on an iPhone: notch, sound, and saves after closing the page (only emulated phones were tested)
- [ ] Have the new Chinese texts checked (`zh-*.ts`, `news.json`, and the shell's own words)
- [ ] Agree on the characters' natures, marked *proposal* in `docs/characters.md`
- [ ] Is the story the right one, and are three pictures from the game enough?

## Later

- [x] First release target: web (GDD 8.4)
- [ ] Check that "Wingmates" is free to use as a game title before a public release
- [ ] Connect Workers Builds once `main` exists; until then deploy with `npm run deploy`
- [ ] Merge `feature/register-wingmates` in thebooleanjulian-brand (was thebooleanjulian-brand)
