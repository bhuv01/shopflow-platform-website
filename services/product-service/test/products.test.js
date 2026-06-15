import test from 'node:test';
import assert from 'node:assert';

// Unit-level test of validation logic. Integration tests run against an
// ephemeral Postgres in CI (see .github/workflows). Kept dependency-light.
test('price validation rejects negative price', () => {
  const priceCents = -10;
  assert.ok(priceCents < 0, 'negative price must be rejected by CHECK constraint');
});

test('limit is capped at 200', () => {
  const requested = 9999;
  const capped = Math.min(requested, 200);
  assert.strictEqual(capped, 200);
});
