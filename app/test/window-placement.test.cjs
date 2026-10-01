const {test} = require('node:test');
const assert = require('node:assert/strict');
const {restore} = require('../src/window-placement.cjs');
const primary = {x: 0, y: 0, width: 1920, height: 1040};
test('a removed display or invalid saved position falls back to the visible display', () => {
  assert.deepEqual(restore({x: 2500, y: 300}, [primary], primary), {x: 770, y: 240, width: 380, height: 560});
  assert.equal(restore({x: NaN, y: 0}, [primary], primary).x, 770);
});
test('restored position keeps the whole avatar inside the work area', () => {
  const left = {x: -1920, y: -200, width: 1920, height: 1040};
  assert.deepEqual(restore({x: -10, y: 700}, [left, primary], primary), {x: -380, y: 280, width: 380, height: 560});
});
