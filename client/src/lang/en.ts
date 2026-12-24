import { CATALOGUE, type ItemId, type Kind } from '../../../shared/shop.ts';
import type { BadgeId, Count } from '../../../shared/goals.ts';
import type { Emote } from '../../../shared/protocol.ts';
import type { Volume } from '../sound.ts';
import type { Difficulty } from '../../../engine/index.ts';

export interface Who { you: boolean; name: string }
type ItemNames = { [K in Kind]: Record<keyof (typeof CATALOGUE)[K], string> };

/** Everything the game says. A language is one file with this shape; the compiler points out anything missing. */
export interface Words {
  /** The language's name in itself, its tag, and the one to write numbers in. */
  own: string; tag: string; numbers: string;
  /** For the texts written straight into index.html, by data-t key. English is what's there already. */
  page: Record<string, string>;
  toys: [string, string, string, string];
  levels: Record<Difficulty, string>;
  bot(level: string): string;
  bots(n: number): string;
  you: string; youSmall: string; host: string; away: string; none: string; list: string;
  places: [string, string, string, string];
  playBots: string; playOnline: string;
  start: string; joinRoom(code: string): string; findGame: string; joiningGame: string; findingPlayers: string;
  waitingForHost(name: string | null): string; inviteOrBot: string;
  soFar(people: number): string; startsIn(s: number, botsToo: boolean): string;
  connecting: string; badCode: string; copyInvite: string; copied: string; copyFailed: string; invitation: string;
  join: string; joinHost(host: string): string; roomInfo(people: number, bots: number, level: string): string; noRooms: string; roomsOffline: string;
  roomClosed: string; roomOpen: string;
  /** What a quest or achievement asks for. */
  goals: Record<Count, (n: number) => string>; badges: Record<BadgeId, string>; goalDone: string;
  questDone(goal: string, pay: string): string; badgeDone(name: string, pay: string): string;
  finished: string; goBack(code: string): string;
  lost: Record<'not-found' | 'full' | 'started' | 'busy' | 'unreachable' | 'replaced', string>;
  /** `n` is already written out, like 1,200. */
  buttons(n: string, count: number): string; offline: string; firstWinReady: string;
  dressUp: string; done: string; volume: Record<Volume, string>;
  emotes: string; faces: Record<Emote, string>;
  codeCopied: string; codeShown: string; restored(buttons: string): string; sameSave: string; badSave: string; saveUnreachable: string;
  /** Free this month, and the button that takes it home. */
  gift: string; takeGift: string;
  tabs: Record<'week' | Kind, string>;
  thisWeek: string; forToy(name: string): string; tableNote: string;
  items: ItemNames;
  /** An item's name where its kind isn't obvious. */
  full(kind: Kind, name: string): string;
  yours: string; free: string; buyFor(n: string): string; toGo(buttons: string): string; noShop: string;
  bought(item: string): string; poor: string; notBought: string;
  codeOk(buttons: string): string; codeUsed: string; codeUnknown: string; codeUnreachable: string;
  paid(buttons: string, total: string, firstWin: boolean): string; tooShort: string; enoughToday: string;
  launch: string; home: string; shortcut: string; jump: string; bonk: string; bounce: string; move(n: number): string;
  rolled(w: Who, n: number): string; noMove(w: Who): string; forfeited(w: Who): string; launched(w: Who): string;
  jumped(w: Who): string; flew(w: Who): string; captured(by: Who, victim: Who): string; broughtHome(w: Who): string; allHome(w: Who): string;
  roll: string; yourTurn: string; rollAgain: string; youRolled(n: number): string; pickPlane(n: number): string; plane(n: number, what: string): string;
  waitRoll(name: string): string; waitMove(name: string): string; playsForYou(s: number): string;
  youWin: string; wins(name: string): string; result(toy: string, player: string): string; homeCount(n: number): string;
  playAgain: string; menu: string; another: string; backToRoom: string; leave: string;
  no3d: string;
  controls: { roll: string; plane(n: number): string };
  /** A game kept on this device: who you are and against how many bots, then how far along it is. */
  savedGame(toy: string, bots: number, level: string): string; savedHome(n: number): string;
  wallet: string; walletNote: string; rooms: string; roomsNote: string;
  coach: [title: string, text: string][];
  story: [string, string, string];
  /** Words of the names strangers are given; null leaves them as they are. */
  given: Record<string, string> | null;
}

const who = (w: Who) => (w.you ? 'You' : w.name);
const say = (w: Who, mine: string, theirs: string) => `${who(w)} ${w.you ? mine : theirs}`;

export const en: Words = {
  own: 'English', tag: 'en', numbers: 'en', page: {},
  toys: ['Butter', 'Kaya', 'Taro', 'Lychee'],
  levels: { easy: 'Easy', normal: 'Normal', hard: 'Hard' },
  bot: (level) => `${level} bot`,
  bots: (n) => `${n} ${n > 1 ? 'bots' : 'bot'}`,
  you: 'You', youSmall: 'you', host: 'host', away: 'away', none: 'None', list: ', ',
  places: ['1st', '2nd', '3rd', '4th'],
  playBots: 'Play bots', playOnline: 'Play online',
  start: 'Start game', joinRoom: (code) => `Join room ${code}`, findGame: 'Find a game', joiningGame: 'Joining the game…', findingPlayers: 'Finding players…',
  waitingForHost: (name) => `Waiting for ${name ?? 'the host'} to start`, inviteOrBot: 'Invite a friend or add a bot',
  soFar: (n) => (n === 1 ? 'Looking for players.' : `${n} players so far.`),
  startsIn: (s, bots) => `${s ? `Starts in ${s} s` : 'Starting now'}${bots ? ', with bots in the empty seats.' : '.'}`,
  connecting: 'Connecting…', badCode: 'A room code has 6 letters and numbers, like K7MPX4.', copyInvite: 'Copy invite link', copied: 'Link copied',
  copyFailed: "Couldn't copy the link. Tell your friends the code instead.", invitation: 'Play Wingmates with me',
  join: 'Join', joinHost: (host) => `Join ${host}'s room`, noRooms: 'No open rooms right now. Create one and open it to anyone.', roomsOffline: "Can't reach the list of rooms.",
  roomInfo: (people, bots, level) => `${people} of 4 here${bots ? `, ${bots} ${level.toLowerCase()} ${bots > 1 ? 'bots' : 'bot'}` : ''}`,
  roomClosed: 'Friends only', roomOpen: 'Anyone',
  goals: {
    games: (n) => (n > 1 ? `Finish ${n} games` : 'Finish a game'), wins: (n) => (n > 1 ? `Win ${n} games` : 'Win a game'), podiums: () => 'Come 1st or 2nd', online: (n) => (n > 1 ? `Finish ${n} online games` : 'Finish an online game'),
    launches: (n) => (n > 1 ? `Launch ${n} planes` : 'Launch a plane'), bonks: (n) => `Bonk ${n} toys`, flights: (n) => (n > 1 ? `Take ${n} shortcuts` : 'Take a shortcut'), jumps: (n) => `Jump ahead ${n} times`,
    homes: (n) => `Bring ${n} planes home`, clean: () => 'Win without being bonked', triples: () => 'Bonk 3 toys in one game',
  },
  badges: {
    takeoff: 'First flight', winner: 'First win', ace: 'Flying ace', regular: 'Regular', flyer: 'Frequent flyer', company: 'Good company', bumper: 'Bumper plane', menace: 'Menace of the skies',
    triple: 'Triple trouble', navigator: 'Navigator', homing: 'Homing toy', spotless: 'Not a scratch',
  },
  goalDone: 'Done', questDone: (goal, pay) => `Quest done: ${goal}. +${pay}`, badgeDone: (name, pay) => `Achievement: ${name}! +${pay}`,
  finished: 'That game has finished.', goBack: (code) => `Go back to room ${code}`,
  lost: {
    'not-found': "That room doesn't exist. Check the code, or create a new room.",
    full: 'That room already has four players.',
    started: 'That game has already started. Ask to join the next one.',
    busy: 'That room has too many connections. Try again in a minute.',
    unreachable: "Can't reach the game server. Check your connection and try again.",
    replaced: 'This room is now open in another tab.',
  },
  buttons: (n, count) => `${n} Button${count === 1 ? '' : 's'}`, offline: 'Buttons offline', firstWinReady: 'Your first win today pays 100 extra',
  dressUp: 'Dress up', done: 'Done', volume: { all: 'Sound and music on', effects: 'Sound on, music off', off: 'Sound off' },
  emotes: 'Emotes', faces: { happy: 'Happy', laugh: 'Laughing', love: 'Love it', wow: 'Wow', cry: 'Crying', angry: 'Angry' },
  codeCopied: 'Copied. Paste it somewhere safe.', codeShown: 'Write this down somewhere safe.', restored: (b) => `Welcome back! You have ${b}.`,
  sameSave: "That's the save this browser already uses.", badSave: "That isn't a save code. Check for a mistyped letter.", saveUnreachable: "Couldn't load that save. Nothing changed; try again in a minute.",
  gift: 'December gift', takeGift: 'Take it home, free',
  tabs: { week: 'This week', hat: 'Hats', scarf: 'Scarves', wings: 'Wings', plane: 'Planes', die: 'Dice', table: 'Tables' },
  thisWeek: 'Picked for this week', forToy: (name) => `For ${name}`, tableNote: "Your table. In a friend's room, you play on the host's.",
  items: {
    hat: { none: 'No hat', propeller: 'Propeller cap', beanie: 'Bobble hat', flowers: 'Flower crown', santa: 'Santa hat', graduation: 'Graduation cap', crown: 'Gold crown' },
    scarf: { none: 'No scarf', cherry: 'Cherry', mint: 'Mint', candy: 'Candy stripe' },
    wings: { cream: 'Cream', sky: 'Sky', cocoa: 'Cocoa', blossom: 'Blossom', night: 'Night', honey: 'Honey', candy: 'Candy stripe', bee: 'Bumblebee', ladybird: 'Ladybird', patchwork: 'Patchwork', rainbow: 'Rainbow', starry: 'Starry' },
    plane: { classic: 'Classic', seaplane: 'Seaplane', cloud: 'Cloud rider', balloons: 'Balloons', dragon: 'Dragon', rocket: 'Rocket' },
    die: { ivory: 'Ivory', cherry: 'Cherry', midnight: 'Midnight', gold: 'Gold', heart: 'Sweetheart', cookie: 'Cookie', watermelon: 'Watermelon', jelly: 'Grape jelly', paw: 'Paw prints', rainbow: 'Rainbow', galaxy: 'Galaxy' },
    table: { birch: 'Birch', oak: 'Dark oak', white: 'White wood', polka: 'Polka dots', picnic: 'Picnic cloth', tatami: 'Tatami', marble: 'Marble', stars: 'Starry cloth', sakura: 'Cherry blossom', sky: 'Blue sky' },
  },
  full: (kind, name) => name + { hat: '', scarf: ' scarf', wings: ' wings', plane: ' plane', die: ' die', table: ' table' }[kind],
  yours: 'Yours', free: 'Free', buyFor: (n) => `Buy for ${n}`, toGo: (b) => `${b} to go`, noShop: "Can't reach the shop",
  bought: (item) => `${item}: yours now.`, poor: 'Not enough Buttons for that yet.', notBought: "Can't reach the shop. Nothing was bought or charged.",
  codeOk: (b) => `+${b}!`, codeUsed: "You've already used that code.", codeUnknown: "That code doesn't work. It may be mistyped, used up or expired.",
  codeUnreachable: "Couldn't check that code. Wait a minute and try again.",
  paid: (b, total, first) => `+${b}${first ? ', with your first win of the day' : ''}. You have ${total}.`,
  tooShort: 'Too quick to earn Buttons this time.', enoughToday: "That's all the Buttons bots pay in one day. Games with people still pay.",
  launch: 'Launch', home: 'Home!', shortcut: 'Shortcut', jump: 'Jump', bonk: 'Bonk', bounce: 'Bounce back', move: (n) => `Move ${n}`,
  rolled: (w, n) => `${who(w)} rolled a ${n}.`,
  noMove: (w) => `${say(w, 'have', 'has')} no move. A 6 launches a plane.`,
  forfeited: (w) => `Third 6 in a row! ${say(w, 'lose', 'loses')} the turn.`,
  launched: (w) => `${say(w, 'launch', 'launches')} a plane.`,
  jumped: (w) => `${say(w, 'jump', 'jumps')} ahead.`,
  flew: (w) => `${say(w, 'take', 'takes')} the shortcut.`,
  captured: (by, victim) => `Bonk! ${who(by)} sent ${victim.you ? 'you' : victim.name} back to the hangar.`,
  broughtHome: (w) => `${say(w, 'bring', 'brings')} a plane home.`,
  allHome: (w) => `${say(w, 'have', 'has')} all four planes home!`,
  roll: 'Roll', yourTurn: 'Your turn. Roll the die.', rollAgain: 'A 6! Roll again.', youRolled: (n) => `You rolled a ${n}.`, pickPlane: (n) => `You rolled a ${n}. Pick a plane.`,
  plane: (n, what) => `Plane ${n}: ${what}`,
  waitRoll: (name) => `Waiting for ${name} to roll.`, waitMove: (name) => `Waiting for ${name} to move.`, playsForYou: (s) => `Plays for you in ${s} s`,
  youWin: 'You win!', wins: (name) => `${name} wins!`, result: (toy, player) => `${toy} (${player})`, homeCount: (n) => `${n} of 4 home`,
  playAgain: 'Play again', menu: 'Menu', another: 'Find another game', backToRoom: 'Back to the room', leave: 'Leave',
  no3d: 'The 3D table could not start. Try a current Chrome, Edge, Safari or Firefox with hardware acceleration on.',
  controls: { roll: 'Roll the die', plane: (n) => `Pick plane ${n}` },
  savedGame: (toy, bots, level) => `${toy} against ${bots} ${level.toLowerCase()} ${bots > 1 ? 'bots' : 'bot'}`, savedHome: (n) => `${n} of 4 home`,
  wallet: 'Buttons and items', walletNote: 'Kept on the game server, under a random key in this browser. Copy your save code in the Play menu to get them back on another device.',
  rooms: 'Online games', roomsNote: 'A running game is kept on the game server. Continue brings you back to it from this browser.',
  coach: [
    ['Bring four planes home', 'First to land all four in the centre wins. You need the exact number at the end, or you bounce back.'],
    ['Roll here', 'A 6 launches a plane and earns another roll. Three in a row loses the turn.'],
    ['Watch the colours', 'Land on your own colour to jump ahead, or on your plane symbol for the shortcut. Land on other toys to bonk them back.'],
    ['Need a break?', 'This button pauses the game. Games against bots save by themselves.'],
  ],
  story: [
    'On a rainy afternoon, four plush toys found a box of little wooden planes.',
    'Butter, Kaya, Taro and Lychee each picked a colour, and a corner of the board for a hangar.',
    'One rule: first to bring all four planes home wins. Bonking is allowed.',
  ],
  given: null,
};

export const nameOfItem = (w: Words, id: ItemId): string => {
  const [kind, value] = id.split(':') as [Kind, string];
  return (w.items[kind] as Record<string, string>)[value]!;
};
