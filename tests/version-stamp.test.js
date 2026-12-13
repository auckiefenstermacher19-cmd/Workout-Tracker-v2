'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { main } = require('../tools/stamp-version.js');

test('pages, version.json and ?v= tags match the current files', () => {
  const { changes } = main(true);
  assert.deepEqual(changes, [], 'Run: node tools/stamp-version.js');
});
