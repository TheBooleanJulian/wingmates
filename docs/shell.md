# The game shell

The splash, main menu, settings, news, pause menu, saves, tutorial, story and credits come from the shell every TheBooleanJulian game shares.
Its source is the private repository `thebooleanjulian-games`, folder `shell/`. The files here are copies: don't edit them.

| File | What |
|---|---|
| `client/public/shell/` | The shell and the splash. To update: `node ../thebooleanjulian-games/shell/copy.mjs client/public/shell client/src` |
| `client/src/tbj-shell.d.ts` | Its types |
| `client/public/news.json` | News and patch notes, newest first. A test checks that the newest update matches `package.json` |
| `client/src/main.ts` | `TBJShell.create({...})`: everything Wingmates plugs in |
| `client/src/localgame.ts` | What a saved game against bots holds |
| `client/src/style.css` | The felt look, through the `--tbj-*` values |

## How it behaves here

- **Play** opens the panel for choosing bots, a room or anyone. An invite link (`?room=CODE`) goes straight there
- **Continue** goes back to your online room if you left one, otherwise to the last game against bots
- Games against bots save each time the table waits for a decision, in three slots in this browser. The dice are saved too, so loading again never changes a roll. A finished game frees its slot
- Pausing stops a game against bots. An online game carries on, and the menu says so
- Buttons and items stay on the server, as before, and are labelled that way
- Sound stays off until asked for. Choices from before v1.4.0 carry over
- Wingmates plays both ways up, so it doesn't use the shell's "turn your device" screen
- `?test` and `?auto` skip the splash, main menu and tutorial and save nothing; add `?shell` to keep them
