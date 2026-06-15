import test from 'node:test';
import assert from 'node:assert';
import { randomUUID } from 'node:crypto';
test('request id is a valid uuid', () => {
  const id = randomUUID();
  assert.match(id, /^[0-9a-f-]{36}$/);
});
