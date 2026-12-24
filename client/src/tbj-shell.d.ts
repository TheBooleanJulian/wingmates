// Types for tbj-shell.js, for games written in TypeScript. Copy it next to the game's other types.
type TBJText = string | ({ en: string } & Record<string, string>);
type TBJMaybe<T> = T | (() => T);

interface TBJSettings {
  v: 1; muted: boolean;
  /** 0 to 100. */
  master: number; music: number; sfx: number;
  quality: 'auto' | 'high' | 'medium' | 'low'; text: 100 | 115 | 130;
  /** null follows the device. */
  motion: boolean | null;
  keys: Record<string, string>;
}
interface TBJSlot<D> { slot: number; at: number; summary: { title: TBJText; detail?: TBJText }; data: D }
interface TBJPlace { name: TBJText; where: 'local' | 'cloud' | 'offline' | 'none'; note?: TBJText }

interface TBJShellOptions<D> {
  id: string; title: string; version: string; hash?: string;
  /** HTML for the title, such as an inline SVG. */
  logo?: TBJMaybe<string>; tagline?: TBJMaybe<string>;
  /** Extra class for every panel, to give them the game's look. */
  panelClass?: string;
  lang?: string; languages?: [value: string, label: string][]; onLanguage?(lang: string): void;
  defaults?: Partial<TBJSettings>;
  /** Address of news.json, or its contents. */
  news?: string | object;
  controls?: TBJMaybe<{ id: string; label: TBJMaybe<string>; keys: string[] }[]>;
  /** Hide the game's own screens: the main menu is showing. */
  onMenu?(): void;
  play(): void;
  continue?(): { label?: string; run(): void } | null;
  pause?: { can?(): boolean; live?(): boolean; stop?(): void; go?(): void; restart?(): void; quit(): void };
  saves?: { slots: number; load(slot: number, data: D): void; valid?(data: unknown): boolean; places?(): TBJPlace[]; indicator?: HTMLElement };
  tutorial?: TBJMaybe<{ title: TBJText; text: TBJText; target?: string }[]>;
  intro?: TBJMaybe<{ text: TBJText; image?: string }[]>;
  credits?(): (Node | string)[];
  /** owner/name on GitHub, for the bug link. */
  repo?: string; itch?: string;
  orientation?: 'any' | 'landscape' | 'portrait';
}

interface TBJShellInstance<D> {
  /** Opened with one of the data-skip parameters: no splash, menu or tutorial. */
  readonly bare: boolean;
  readonly settings: Readonly<TBJSettings>;
  readonly screen: 'loading' | 'menu' | 'game' | 'failed';
  set(patch: Partial<TBJSettings>): void;
  onChange(f: (settings: TBJSettings, patch: Partial<TBJSettings>) => void): void;
  /** Volume from 0 to 1, with mute and the overall volume counted in. */
  level(kind: 'master' | 'music' | 'sfx'): number;
  motion(): boolean;
  key(e: KeyboardEvent): string | null; keyName(action: string): string;
  saves: { list(): (TBJSlot<D> | null)[]; latest(): TBJSlot<D> | null; write(slot: number, data: D, summary: { title: TBJText; detail?: TBJText }): boolean; remove(slot: number): void; free(): Promise<number | null> };
  progress(p: number): void; start(o?: { menu?: boolean }): Promise<void>; fail(): void;
  menu(): void; hideMenu(): void; pause(): void; setLang(lang: string): void;
  coach(again?: boolean): Promise<void>; intro(again?: boolean): Promise<void>;
  openSettings(): void; openNews(): void; openCredits(): void; openSaves(): void;
}

declare const TBJShell: { version: string; bare: boolean; create<D = unknown>(o: TBJShellOptions<D>): TBJShellInstance<D> };
