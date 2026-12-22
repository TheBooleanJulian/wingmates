import { test } from 'node:test';
import assert from 'node:assert/strict';
import { winShare } from './helpers.ts';

// Kept in its own file so it runs in parallel with the other suites.
test('normal beats easy over 600 games', () => {
  const share = winShare('normal', 'easy', 600);
  assert.ok(share > 0.55, `won ${share}`);
});
