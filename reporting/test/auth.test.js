import test from 'node:test';
import assert from 'node:assert/strict';
import { addresses, normalise, sealer } from '../auth.js';

const s = sealer('test-secret'), later = Date.now() + 60e3;

test('a sealed login opens to its address until it expires', () => {
  const v = s.seal('session', 'a@example.com', later);
  assert.equal(s.open('session', v), 'a@example.com');
  assert.equal(s.open('session', v, later + 1), null);
});

test('a login that was altered, signed elsewhere or made for another use is refused', () => {
  const [until, , sig] = s.seal('session', 'a@example.com', later).split('.');
  assert.equal(s.open('session', [until, Buffer.from('b@example.com').toString('base64url'), sig].join('.')), null);
  assert.equal(s.open('session', sealer('other').seal('session', 'a@example.com', later)), null);
  assert.equal(s.open('session', s.seal('wait', 'a@example.com', later)), null);
  for (const v of [undefined, '', 'x', `${later}.abc`]) assert.equal(s.open('session', v), null);
});

test('the allowed list ignores case and spaces, and an empty one allows nobody', () => {
  assert.ok(addresses(' A@Example.com, b@example.com ').has(normalise('a@example.COM ')));
  assert.equal(addresses('').size, 0);
  assert.equal(addresses('a@example.com').has(null), false);
});
