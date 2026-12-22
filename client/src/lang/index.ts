// Which language the game speaks. To add one: write its file with the shape of `Words` and list it here.
import { en, type Words } from './en.ts';
import { zhHans } from './zh-hans.ts';
import { zhHant } from './zh-hant.ts';

export { nameOfItem, type Who, type Words } from './en.ts';
export const LANGS = { en, 'zh-Hans': zhHans, 'zh-Hant': zhHant } as const satisfies Record<string, Words>;
export type Lang = keyof typeof LANGS;
export const isLang = (v: unknown): v is Lang => typeof v === 'string' && Object.hasOwn(LANGS, v);

let now: Words = en;
/** The words of the current language. */
export const w = (): Words => now;

/** The first of the browser's languages that the game has. */
export function preferred(tags: readonly string[]): Lang {
  for (const tag of tags) {
    if (/^zh\b/i.test(tag)) return /hant|^zh-(tw|hk|mo)\b/i.test(tag) ? 'zh-Hant' : 'zh-Hans';
    const [base] = tag.toLowerCase().split('-');
    if (isLang(base)) return base;
  }
  return 'en';
}

/** "Sleepy Koala" in the current language. */
export const givenName = (name: string): string => (now.given ? name.split(' ').map((part) => now.given![part] ?? part).join('') : name);

const english = new Map<string, string>();

/** Switches language and rewrites the texts in index.html: data-t for contents, data-t-label and data-t-placeholder for attributes. */
export function speak(lang: Lang): void {
  now = LANGS[lang];
  document.documentElement.lang = now.tag;
  const text = (key: string, original: string) => {
    if (!english.has(key)) english.set(key, original);
    return now.page[key] ?? english.get(key)!;
  };
  document.querySelectorAll<HTMLElement>('[data-t]').forEach((e) => { e.innerHTML = text(e.dataset.t!, e.innerHTML); });
  for (const [data, attr] of [['tLabel', 'aria-label'], ['tPlaceholder', 'placeholder']] as const) {
    document.querySelectorAll<HTMLElement>(data === 'tLabel' ? '[data-t-label]' : '[data-t-placeholder]').forEach((e) => { e.setAttribute(attr, text(e.dataset[data]!, e.getAttribute(attr)!)); });
  }
}
