import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { LANGS, nameOfItem, preferred, type Words } from '../client/src/lang/index.ts';
import { GIVEN } from '../shared/protocol.ts';
import { CATALOGUE, KINDS, type ItemId } from '../shared/shop.ts';

const html = readFileSync(new URL('../client/index.html', import.meta.url), 'utf8');
const keys = [...new Set([...html.matchAll(/data-t(?:-label|-placeholder)?="(\w+)"/g)].map((m) => m[1]!))].sort();
const others = Object.values(LANGS).filter((l) => l.tag !== 'en') as Words[];

test('every text in the page has a translation, and no translation is left over', () => {
  assert.ok(keys.length > 30);
  for (const l of others) assert.deepEqual(Object.keys(l.page).sort(), keys, l.tag);
});

test('every item, and every word of a given name, has a name in every language', () => {
  for (const l of Object.values(LANGS)) {
    for (const k of KINDS) {
      const names = Object.keys(CATALOGUE[k]).map((v) => nameOfItem(l, `${k}:${v}` as ItemId));
      assert.ok(names.every(Boolean));
      assert.equal(new Set(names).size, names.length, `${l.tag} ${k}: two items share a name`);
    }
  }
  for (const l of others) for (const part of [...GIVEN.first, ...GIVEN.second]) assert.ok(l.given?.[part], `${l.tag} ${part}`);
});

test('Simplified and Traditional stay apart', () => {
  const all = (l: Words) => JSON.stringify(l, (_, v: unknown) => (typeof v === 'function' ? String(v) : v));
  assert.doesNotMatch(all(LANGS['zh-Hans']), /[飛機鈕擲們開關聲選擇語電腦戲連線個過還這]/);
  assert.doesNotMatch(all(LANGS['zh-Hant']), /[飞机钮掷们开关声选择语电脑戏连线个过还这]/);
});

test('the browser picks the closest language', () => {
  assert.equal(preferred(['en-SG', 'zh-CN']), 'en');
  for (const t of ['zh', 'zh-CN', 'zh-SG', 'zh-Hans-HK']) assert.equal(preferred([t]), 'zh-Hans', t);
  for (const t of ['zh-TW', 'zh-HK', 'zh-MO', 'zh-Hant-SG']) assert.equal(preferred([t]), 'zh-Hant');
  assert.equal(preferred(['ta-SG', 'zh-TW']), 'zh-Hant');
  assert.equal(preferred(['fr']), 'en');
});
