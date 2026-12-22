# Pending

## Decided (2026-12-22)

- Characters approved: Butter the duckling, Kaya the frog, Taro the lop bunny, Lychee the axolotl
- Toys ride planes
- Camera: 35 degrees while planes move, overhead when still
- Game length is fine for now

## M2 playtest: Julian and M7Cat

- [ ] Play a full game on a computer and on a real phone (only emulated phone sizes have been tested)
- [ ] Tune animation lengths and camera in `client/src/timing.ts`
- [ ] Camera stays low for 1.5 s after a move, so it doesn't bob between quick bot turns (`overAfter`). Right feel?
- [ ] A move plays itself when only one plane can go. Keep?

## Before M3 (online rooms)

- [ ] Cloudflare Worker plus a Durable Object per room: new infrastructure, needs Julian's OK
- [ ] Host name for the web build

## Later

- [ ] First release target: web, itch.io or family only (GDD 8.4)
- [ ] Persistence for M4: the GDD says D1 or KV; the workspace standard is the shared Supabase project
- [ ] Check that "Wingmates" is free to use as a game title before a public release
- [ ] Create `main` on GitHub: pushes to it are blocked by the workspace hook, so `dev` is the default branch for now
- [ ] Merge `feature/register-wingmates` in tbj-brand
- [ ] Sound (GDD 4, stretch)
