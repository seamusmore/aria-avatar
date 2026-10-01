const {test} = require('node:test');
const assert = require('node:assert/strict');
const {SpeechEventsAdapter} = require('../src/adapters/speech-events.cjs');
const {AvatarState} = require('../src/state.cjs');
function fixture() {
  const adapter = new SpeechEventsAdapter(), state = new AvatarState(); let seq = 0;
  const feed = e => {const out = adapter.accept({protocol: 'speech-events', version: 1, streamId: 'source', seq: seq++, ...e}); out.forEach(value => assert.equal(state.accept(value), true)); return out;};
  feed({type: 'snapshot', activity: 'listening', playback: null});
  const play = (id, positionMs = 20, status = 'playing') => feed({type: 'playback', playback: {id, positionMs, rms: .2, status}});
  return {adapter, state, feed, play};
}
test('snapshot during playback and pause/resume map to the same local turn', () => {
  const {state, feed, play} = fixture();
  feed({type: 'snapshot', activity: 'thinking', playback: {id: 'p', status: 'playing', positionMs: 1200, rms: .2}});
  assert.equal(state.snapshot().mouth, .8); const turn = state.turn;
  play('p', 1250, 'paused'); assert.equal(state.snapshot().mouth, 0);
  feed({type: 'activity', activity: 'listening'}); assert.equal(state.state, 'speaking');
  play('p', 1300); assert.equal(state.turn, turn); assert.equal(state.snapshot().mouth, .8);
});
test('cancellation and completed segments cannot revive; next sentence can use a fresh source id', () => {
  const {state, feed, play} = fixture();
  play('a'); play('a', 30, 'cancelled'); assert.equal(state.state, 'listening');
  assert.deepEqual(play('a', 40), []); assert.equal(state.mouth, 0);
  feed({type: 'activity', activity: 'thinking'});
  play('b'); const turn = state.turn; play('b', 30, 'ended'); assert.equal(state.state, 'thinking');
  play('b', 40); assert.equal(state.state, 'thinking');
  play('c'); assert.notEqual(state.turn, turn); assert.equal(state.state, 'speaking');
});
test('late end from replaced playback leaves current playback intact', () => {
  const {state, play} = fixture();
  play('a'); play('b'); const turn = state.turn;
  play('a', 50, 'cancelled'); assert.equal(state.turn, turn); assert.equal(state.mouth, .8);
  play('b', 10); assert.equal(state.positionMs, 20);
});
test('reset and empty snapshot close mouth; adapter reset accepts current source again', () => {
  const {state, adapter, feed, play} = fixture();
  play('a'); feed({type: 'reset'}); assert.equal(state.state, 'idle'); assert.equal(state.mouth, 0);
  assert.deepEqual(play('b'), []);
  feed({type: 'snapshot', activity: 'thinking', playback: null}); assert.equal(state.state, 'thinking');
  play('b'); feed({type: 'snapshot', activity: 'thinking', playback: null}); assert.equal(state.state, 'thinking');
  adapter.reset(); state.reset();
  feed({seq: 0, type: 'snapshot', activity: 'listening', playback: {id: 'b', status: 'playing', positionMs: 100, rms: .1}});
  assert.equal(state.mouth, .4);
});
test('source reset waits for a snapshot then restores the same still-playing source id', () => {
  const {state, feed, play} = fixture();
  play('a'); const oldTurn = state.turn;
  feed({type: 'reset'}); assert.deepEqual(play('a', 50), []);
  feed({type: 'snapshot', activity: 'listening', playback: {id: 'a', status: 'playing', positionMs: 100, rms: .2}});
  assert.notEqual(state.turn, oldTurn); assert.equal(state.mouth, .8);
});
test('reject malformed, foreign stream, replayed and pre-snapshot events', () => {
  const adapter = new SpeechEventsAdapter();
  const envelope = {protocol: 'speech-events', version: 1, streamId: 's', seq: 0, type: 'snapshot', activity: 'idle', playback: null};
  for (const patch of [{type: 'activity'}, {seq: 1}, {version: 2}, {activity: 'speaking'}, {playback: {}}, {streamId: ''}]) assert.deepEqual(adapter.accept({...envelope, ...patch}), []);
  assert.equal(adapter.ready, false); assert.equal(adapter.accept(envelope).length, 2);
  assert.deepEqual(adapter.accept(envelope), []);
  assert.deepEqual(adapter.accept({...envelope, streamId: 'other', seq: 1}), []);
  assert.deepEqual(adapter.accept({...envelope, seq: 1, type: 'playback', playback: {id: 'p', status: 'playing', positionMs: 0, rms: 2}}), []);
});
