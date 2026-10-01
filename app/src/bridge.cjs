const WebSocket = require('ws');
const {AvatarState} = require('./state.cjs');
const {createAdapter} = require('./adapters/index.cjs');
class Bridge {
  constructor(url, send, {adapter = 'speech-events'} = {}) {
    const parsed = new URL(url);
    if (parsed.protocol !== 'ws:' || !['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname)) throw new Error('Bridge must use a loopback ws:// endpoint');
    this.url = url; this.send = send; this.avatar = new AvatarState(); this.connected = false; this.stopped = false; this.delay = 500;
    this.adapter = createAdapter(adapter);
  }
  start() { if (this.tick) return; this.stopped = false; this.connect(); this.tick = setInterval(() => this.emit(), 50); }
  emit() { this.send({...this.avatar.snapshot(), connected: this.connected}); }
  connect() {
    if (this.stopped) return;
    const socket = this.socket = new WebSocket(this.url, {maxPayload: 16384, handshakeTimeout: 3000});
    socket.on('open', () => {
      if (this.stopped || socket !== this.socket) return socket.close();
      const subscription = this.adapter.subscription();
      if (subscription) socket.send(JSON.stringify(subscription));
      this.handshake = setTimeout(() => { if (!this.connected) socket.terminate(); }, 3000);
    });
    socket.on('message', (data, binary) => {
      if (binary || this.stopped || socket !== this.socket) return;
      try {
        let changed = false;
        for (const event of this.adapter.accept(JSON.parse(data.toString()))) changed = this.avatar.accept(event) || changed;
        if (this.adapter.ready && this.avatar.session) { this.connected = true; this.delay = 500; clearTimeout(this.handshake); }
        if (changed) this.emit();
      } catch {}
    });
    socket.on('error', () => {});
    socket.on('close', () => {
      if (socket !== this.socket) return;
      clearTimeout(this.handshake); this.connected = false; this.adapter.reset(); this.avatar.reset(); this.emit();
      if (!this.stopped) { this.retry = setTimeout(() => this.connect(), this.delay); this.delay = Math.min(10000, this.delay * 2); }
    });
  }
  stop() { this.stopped = true; clearTimeout(this.retry); clearTimeout(this.handshake); clearInterval(this.tick); this.tick = null; this.socket?.terminate(); this.connected = false; this.adapter.reset(); this.avatar.reset(); this.emit(); }
}
module.exports = {Bridge};
