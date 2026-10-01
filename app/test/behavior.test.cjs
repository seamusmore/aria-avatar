const {test} = require('node:test');
const assert = require('node:assert/strict');
const {AvatarBehavior} = require('../src/behavior.js');
test('speech gestures decay when paused; idle releases authored motion', () => {
  const b = new AvatarBehavior([]);
  for (let t = 0; t < 1000; t += 33) b.sample('speaking', .8, t);
  assert.ok(b.energy > .7);
  for (let t = 1000; t < 3000; t += 33) b.sample('speaking', 0, t);
  assert.ok(b.energy < .001);
  for (let t = 3000; t < 5000; t += 33) b.sample('idle', 0, t);
  assert.ok(b.weight < .001);
});
test('pet gesture expires and repeated clicks are throttled', () => {
  const b = new AvatarBehavior([]);
  assert.equal(b.touch('head', 100), true);
  assert.equal(b.touch('body', 200), false);
  assert.equal(b.sample('idle', 0, 1000).pet, true);
  assert.equal(b.sample('idle', 0, 3000).pet, false);
});
test('legacy parameters map and unsupported parameters are never created', () => {
  const b = new AvatarBehavior(['PARAM_ANGLE_Z', 'PARAM_EYE_BALL_X']);
  const writes = [];
  b.apply({setParameterValueById: (...args) => writes.push(args)}, 'thinking', 0, 100);
  assert.deepEqual(writes.map(w => w[0]).sort(), ['PARAM_ANGLE_Z', 'PARAM_EYE_BALL_X']);
});
