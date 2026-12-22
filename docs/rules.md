# Rulings

The GDD locks the main rules. These are the details it left open, as built in `engine/rules.ts`.

| Question | Ruling |
|---|---|
| Route | Pad, 50 track cells, 5 home-column cells, centre (56 steps) |
| Launching | A 6 moves a plane to the pad beside its hangar, then you roll again |
| Colour jump | Landing on your colour moves you 4 cells on. The last one before the home column doesn't jump |
| Shortcut | From step 18 to step 30 |
| Chains | One jump and one flight at most per move: 14 → 18 → 30, or 18 → 30 → 34 |
| Captures in a chain | Happen at every cell the plane stops on, in order |
| Shortcut crossing | Also bonks a plane on the 3rd home-column cell of the opposite player (`flightCapture`, on) |
| Stacks | Your planes may share a cell but move separately. No blockades: landing on a stack sends all of it back |
| Three 6s | The third 6 isn't played and the turn passes. Earlier moves stand (`threeSixesForfeit`, on) |
| Overshoot | Bounces back from the centre by the extra pips |
| Dead heat for a place | Goes to the earlier seat |

The dice generator's state is kept outside `GameState`. Anyone holding it can predict every roll, so the online
server must never send it to clients.
