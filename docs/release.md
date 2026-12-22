# Release checks, v1.3.0

Checked on 2026-12-23 on a local server and a local Postgres with the live role's permissions. Repeat the live ones after each deploy.

| Gate | How it was checked |
|---|---|
| Permission on every non-public route | Wallet routes refuse anything but a valid key; rooms accept moves only from the seat whose turn it is (`tools/online-attack.mjs`) |
| Each player's data is separate | A wallet is found only by the hash of its own key. Seat tokens and wallet keys are never sent to others. The database role can't make or raise codes, delete, or reach other schemas (`tests/store.test.ts`) |
| Nothing exposed by accident | The list of open rooms holds only rooms their hosts opened: code, given name, head count, bots (`tools/rooms-test.mjs`). No secrets in the repository or the page; the schema is not in Supabase's Data API; no debug routes |

Also checked:

- Credits (M7Cat's idea), AI use, privacy and the source link are in the menu under Credits and privacy
- Characters are original and named without reference to existing ones (GDD section 0)
- A short web search on 2026-12-23 found no game called exactly "Wingmates"; the closest is an app called WingMate Companion. This is not a trademark search
- Links shared in chats show a title and picture; the game can be added to a phone's home screen
