import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { CODE_ALPHABET } from '../shared/protocol.ts';
import { fromSaveCode, toSaveCode } from '../shared/savecode.ts';

const keys = ['0'.repeat(32), 'f'.repeat(32), `${'0'.repeat(31)}1`, ...Array.from({ length: 200 }, () => randomBytes(16).toString('hex'))];

test('a save code gives back the same key, however it was typed', () => {
  for (const k of keys) {
    const code = toSaveCode(k);
    assert.match(code, /^([A-Z2-9]{4}-){6}[A-Z2-9]{4}$/);
    for (const typed of [code, code.toLowerCase(), code.replaceAll('-', ''), ` ${code.replaceAll('-', ' ')}\n`]) assert.equal(fromSaveCode(typed), k);
  }
});

test('typing mistakes are noticed', () => {
  let missed = 0, tried = 0;
  for (const k of keys.slice(3, 23)) {
    const code = toSaveCode(k).replaceAll('-', '');
    for (let i = 0; i < code.length; i++) {
      for (const c of CODE_ALPHABET) if (c !== code[i]) { tried++; if (fromSaveCode(code.slice(0, i) + c + code.slice(i + 1))) missed++; }
      if (i && code[i] !== code[i - 1]) { tried++; if (fromSaveCode(code.slice(0, i - 1) + code[i] + code[i - 1] + code.slice(i + 1))) missed++; }
    }
  }
  assert.ok(missed / tried < 0.005, `${missed} of ${tried}`);
  for (const bad of ['', 'K7MPX4', 'O'.repeat(28), '9'.repeat(28), 'x'.repeat(500)]) assert.equal(fromSaveCode(bad), null, bad);
});
