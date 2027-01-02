import { test } from 'node:test';
import assert from 'node:assert/strict';
import { consumeDailyOperations, FREE_DAILY_OPERATIONS } from './planGuard.ts';

test('free daily quota allows exactly the limit then blocks', () => {
  const uid = `test-${Date.now()}`;
  for (let i = 0; i < FREE_DAILY_OPERATIONS; i++) {
    assert.equal(consumeDailyOperations(uid, 1), true);
  }
  assert.equal(consumeDailyOperations(uid, 1), false);
});

test('batch weight counts per file and cannot exceed quota atomically', () => {
  const uid = `test-batch-${Date.now()}`;
  assert.equal(consumeDailyOperations(uid, 18), true);
  assert.equal(consumeDailyOperations(uid, 5), false); // 18+5 > 20, no partial consume
  assert.equal(consumeDailyOperations(uid, 2), true);
  assert.equal(consumeDailyOperations(uid, 1), false);
});
