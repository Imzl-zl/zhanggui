import assert from 'node:assert/strict';
import test from 'node:test';
import { greet } from '../src/greeter.js';

test('greets caller by name', () => {
  assert.equal(greet('world'), 'hello, world');
});
