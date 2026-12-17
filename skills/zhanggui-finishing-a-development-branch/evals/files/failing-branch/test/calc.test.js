import assert from 'node:assert/strict';
import test from 'node:test';
import { double } from '../src/calc.js';

test('doubles input', () => {
  assert.equal(double(4), 8);
});
