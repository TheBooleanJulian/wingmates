import { test } from 'node:test';
import assert from 'node:assert/strict';
import { winShare } from './helpers.ts';

// Kept in its own file so it runs in parallel with the other suites.
test('hard beats normal over 600 games', () => {
  const share = winShare('hard', 'normal', 600);
  assert.ok(share > 0.52, `won ${share}`);
});
