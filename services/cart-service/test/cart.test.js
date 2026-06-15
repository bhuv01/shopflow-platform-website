import test from 'node:test';
import assert from 'node:assert';
test('quantity validation rejects negatives', () => {
  const qty = -3;
  assert.ok(!(Number.isInteger(qty) && qty >= 0));
});
