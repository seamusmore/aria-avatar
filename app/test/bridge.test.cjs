const {test} = require('node:test');
const assert = require('node:assert/strict');
const {WebSocketServer} = require('ws');
const {Bridge} = require('../src/bridge.cjs');
async function until(predicate) {
  const deadline = Date.now() + 4000;
  while (!predicate()) { if (Date.now() > deadline) throw new Error('Timed out'); await new Promise(resolve => setTimeout(resolve, 20)); }
}
test('real socket handles interruption, disconnect and new connection', async () => {
  const server = new WebSocketServer({host: '127.0.0.1', port: 0});
  await new Promise(resolve => server.once('listening', resolve));
  let socket, count = 0, seq = 0, snapshot;
  server.on('connection', client => { socket = client; count++; seq = 0; send({type: 'hello'}); });
  function send(e) { socket.send(JSON.stringify({v: 1, session: `session-${count}`, seq: seq++, ...e})); }
  const bridge = new Bridge(`ws://127.0.0.1:${server.address().port}`, state => { snapshot = state; }, {adapter: 'avatar-events'});
  try {
    bridge.start(); await until(() => snapshot?.connected && bridge.avatar.session);
    send({type: 'state', state: 'speaking', turn: 'a'}); send({type: 'progress', turn: 'a', positionMs: 10, rms: .2});
    await until(() => snapshot.mouth > 0);
    send({type: 'interrupt'}); await until(() => snapshot.state === 'idle' && snapshot.mouth === 0);
    socket.terminate(); await until(() => !snapshot.connected); assert.equal(snapshot.mouth, 0);
    await until(() => count === 2 && snapshot.connected && bridge.avatar.session === 'session-2');
    send({type: 'state', state: 'listening'}); await until(() => snapshot.state === 'listening');
  } finally { bridge.stop(); for (const client of server.clients) client.terminate(); await new Promise(resolve => server.close(resolve)); }
});
test('remote endpoints are rejected', () => { assert.throws(() => new Bridge('ws://example.com', () => {}), /loopback/); });

test('generic subscriber handshakes, reconnects into active playback and stops independently', async () => {
  const server = new WebSocketServer({host: '127.0.0.1', port: 0});
  await new Promise(resolve => server.once('listening', resolve));
  let connections = 0, socket, latest, subscription;
  server.on('connection', client => {
    socket = client; const number = ++connections;
    client.once('message', data => {
      subscription = JSON.parse(data);
      client.send(JSON.stringify({protocol: 'speech-events', version: 1, streamId: `s${number}`, seq: 0,
        type: 'snapshot', activity: 'listening', playback: {id: 'ongoing', status: 'playing', positionMs: number * 100, rms: .2}}));
    });
  });
  const bridge = new Bridge(`ws://127.0.0.1:${server.address().port}/events`, state => { latest = state; });
  try {
    bridge.start(); await until(() => latest?.connected && latest.mouth > 0);
    assert.deepEqual(subscription, {type: 'subscribe', protocol: 'speech-events', version: 1});
    socket.terminate(); await until(() => !latest.connected); assert.equal(latest.mouth, 0);
    await until(() => connections === 2 && latest.connected && latest.positionMs === 200);
    bridge.stop(); assert.equal(latest.mouth, 0); assert.equal(latest.connected, false);
    await new Promise(resolve => setTimeout(resolve, 600)); assert.equal(connections, 2);
  } finally { bridge.stop(); for (const client of server.clients) client.terminate(); await new Promise(resolve => server.close(resolve)); }
});

test('socket open and malformed snapshot do not report a subscribed source', async () => {
  const server = new WebSocketServer({host: '127.0.0.1', port: 0});
  await new Promise(resolve => server.once('listening', resolve));
  let latest, received = false;
  server.on('connection', client => client.on('message', () => {received = true; client.send('{"type":"snapshot"}');}));
  const bridge = new Bridge(`ws://127.0.0.1:${server.address().port}`, state => {latest = state;});
  try { bridge.start(); await until(() => received && latest); assert.equal(latest.connected, false); }
  finally { bridge.stop(); for (const client of server.clients) client.terminate(); await new Promise(resolve => server.close(resolve)); }
});
