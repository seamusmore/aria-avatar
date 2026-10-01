const {WebSocketServer} = require('ws');
const {randomUUID} = require('node:crypto');
const port = Number(process.env.ARIA_MOCK_PORT) || 18795;
const server = new WebSocketServer({host: '127.0.0.1', port, path: '/events'});
server.on('connection', socket => {
  const streamId = randomUUID(); let seq = 0, tick = 0, timer;
  const timeout = setTimeout(() => socket.close(1008, 'Subscribe required'), 3000);
  const send = event => {if (socket.readyState === 1 && socket.bufferedAmount < 16384) socket.send(JSON.stringify({protocol: 'speech-events', version: 1, streamId, seq: seq++, ...event}));};
  socket.once('message', data => {
    try { const hello = JSON.parse(data); if (hello.type !== 'subscribe' || hello.protocol !== 'speech-events' || hello.version !== 1) throw Error(); }
    catch {socket.close(1008, 'Invalid subscription'); return;}
    clearTimeout(timeout); send({type: 'snapshot', activity: 'listening', playback: null});
    timer = setInterval(() => {
    const phase = tick % 160, turn = `demo-${Math.floor(tick / 160)}`;
    if (phase === 0) send({type: 'activity', activity: 'listening'});
    if (phase === 30) send({type: 'activity', activity: 'thinking'});
    if (phase >= 60 && phase <= 130) send({type: 'playback', playback: {id: turn, status: phase === 130 ? 'cancelled' : 'playing', positionMs: (phase - 60) * 50, rms: phase === 130 ? 0 : Math.abs(Math.sin(phase * .7)) * .22}});
    if (phase === 130) send({type: 'activity', activity: 'idle'});
    tick++;
    }, 50);
  });
  socket.on('close', () => {clearInterval(timer); clearTimeout(timeout);});
  socket.on('error', () => {});
});
console.log(`Mock only (no audio): ws://127.0.0.1:${port}/events. Set ARIA_SOURCE_URL to this URL; Ctrl+C to stop.`);
