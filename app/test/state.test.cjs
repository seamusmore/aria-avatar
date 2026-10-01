const {test} = require('node:test');
const assert = require('node:assert/strict');
const {AvatarState} = require('../src/state.cjs');
function fixture() { const s = new AvatarState(); let seq = 0; const send = e => s.accept({v: 1, session: 's', seq: seq++, ...e}, 1000); send({type: 'hello'}); return {s, send}; }
test('interrupt closes mouth and rejects late progress/restart for cancelled turn', () => {
  const {s, send} = fixture(); send({type: 'state', state: 'speaking', turn: 'a'});
  send({type: 'progress', turn: 'a', rms: .2, positionMs: 100}); assert.equal(s.snapshot(1000).mouth, .8);
  send({type: 'interrupt'}); assert.equal(s.snapshot(1000).mouth, 0);
  assert.equal(send({type: 'progress', turn: 'a', rms: .2, positionMs: 200}), false);
  assert.equal(send({type: 'state', state: 'speaking', turn: 'a'}), false);
  assert.equal(send({type: 'state', state: 'speaking', turn: 'b'}), true);
});
test('stale amplitude expires and disconnect returns to idle', () => {
  const {s, send} = fixture(); send({type: 'state', state: 'speaking', turn: 'a'}); send({type: 'progress', turn: 'a', rms: .2, positionMs: 100});
  assert.equal(s.snapshot(1251).mouth, 0); s.reset(); assert.equal(s.state, 'idle'); assert.equal(s.mouth, 0);
});
test('rejects malformed, old-session, out-of-order and backward playback events', () => {
  const {s, send} = fixture(); assert.equal(s.accept(null), false);
  assert.equal(send({type: 'state', state: 'speaking', turn: 'a'}), true);
  assert.equal(send({type: 'progress', turn: 'a', rms: .1, positionMs: 100}), true);
  assert.equal(send({type: 'progress', turn: 'a', rms: .1, positionMs: 50}), false);
  assert.equal(send({type: 'progress', turn: 'a', rms: NaN, positionMs: 200}), false);
  assert.equal(s.accept({v: 1, session: 'old', seq: 999, type: 'interrupt'}), false);
  assert.equal(s.accept({v: 1, session: 's', seq: 0, type: 'interrupt'}), false);
});
test('duplicate interrupts and newer turns cannot resurrect a closed turn', () => {
  const {s, send} = fixture();
  send({type: 'state', state: 'speaking', turn: 'a'}); send({type: 'interrupt'}); send({type: 'interrupt'});
  send({type: 'state', state: 'speaking', turn: 'b'}); send({type: 'interrupt'});
  assert.equal(send({type: 'state', state: 'speaking', turn: 'a'}), false);
  assert.equal(send({type: 'state', state: 'speaking', turn: 'b'}), false);
  assert.equal(s.mouth, 0);
});
test('completion closes a turn; duplicate speaking preserves the playback clock', () => {
  const {s, send} = fixture(); send({type: 'state', state: 'speaking', turn: 'a'});
  send({type: 'progress', turn: 'a', rms: .1, positionMs: 100});
  send({type: 'state', state: 'speaking', turn: 'a'}); assert.equal(s.positionMs, 100);
  send({type: 'state', state: 'idle'}); assert.equal(send({type: 'state', state: 'speaking', turn: 'a'}), false);
});
test('hello is only valid once per connection, starting at sequence zero', () => {
  const {s} = fixture(); assert.equal(s.accept({v: 1, session: 'new', seq: 0, type: 'hello'}), false);
  s.reset(); assert.equal(s.accept({v: 1, session: 'new', seq: 5, type: 'hello'}), false);
  assert.equal(s.accept({v: 1, session: 'new', seq: 0, type: 'hello'}), true);
});
