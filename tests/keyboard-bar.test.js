'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../core.js');
Object.assign(globalThis, core);
const { adjacentSetInput } = require('../app.js');

const boxes = ['w1', 'r1', 'w2', 'r2'];

test('down and up step through the boxes in screen order', () => {
  assert.equal(adjacentSetInput(boxes, 'w1', 1), 'r1');
  assert.equal(adjacentSetInput(boxes, 'r1', 1), 'w2');
  assert.equal(adjacentSetInput(boxes, 'w2', -1), 'r1');
});

test('there is nothing past either end', () => {
  assert.equal(adjacentSetInput(boxes, 'r2', 1), null);
  assert.equal(adjacentSetInput(boxes, 'w1', -1), null);
  assert.equal(adjacentSetInput([], 'x', 1), null);
});

test('from outside the list, down starts at the top and up at the bottom', () => {
  assert.equal(adjacentSetInput(boxes, 'elsewhere', 1), 'w1');
  assert.equal(adjacentSetInput(boxes, 'elsewhere', -1), 'r2');
});
