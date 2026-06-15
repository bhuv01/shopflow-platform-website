import test from 'node:test';
import assert from 'node:assert';
test('total is sum of line items', () => {
  const items = [{ unit: 100, qty: 2 }, { unit: 50, qty: 1 }];
  const total = items.reduce((s, i) => s + i.unit * i.qty, 0);
  assert.strictEqual(total, 250);
});
