// Consumer-owned mapping: the speech provider never sees model states or avatar turns.
class SpeechEventsAdapter {
  constructor() { this.reset(); }
  reset() {
    this.ready = false; this.awaitingSnapshot = false; this.stream = null; this.seq = -1; this.outputSeq = 0;
    this.activity = 'idle'; this.playback = null; this.turn = null; this.segment = 0; this.closed = new Set();
  }
  subscription() { return {type: 'subscribe', protocol: 'speech-events', version: 1}; }
  validPlayback(p) {
    return p && typeof p.id === 'string' && p.id.length > 0 && p.id.length <= 512 &&
      ['playing', 'paused', 'ended', 'cancelled'].includes(p.status) &&
      Number.isFinite(p.positionMs) && p.positionMs >= 0 && Number.isFinite(p.rms) && p.rms >= 0 && p.rms <= 1;
  }
  accept(e) {
    if (!e || e.protocol !== 'speech-events' || e.version !== 1 || typeof e.streamId !== 'string' || !e.streamId ||
        !Number.isSafeInteger(e.seq) || e.seq < 0 || (this.ready && (e.streamId !== this.stream || e.seq <= this.seq))) return [];
    if (!this.ready && (e.type !== 'snapshot' || e.seq !== 0)) return [];
    const validActivity = a => ['idle', 'listening', 'thinking'].includes(a);
    if (e.type === 'snapshot') {
      if (!validActivity(e.activity) || !(e.playback === null || this.validPlayback(e.playback))) return [];
    } else if (e.type === 'activity') { if (!validActivity(e.activity)) return []; }
    else if (e.type === 'playback') { if (!this.validPlayback(e.playback)) return []; }
    else if (e.type !== 'reset') return [];
    if (this.awaitingSnapshot && e.type !== 'snapshot' && e.type !== 'reset') return [];
    const out = [];
    const emit = value => out.push({v: 1, session: `speech:${e.streamId}`, seq: this.outputSeq++, ...value});
    if (!this.ready) { this.stream = e.streamId; this.ready = true; emit({type: 'hello'}); }
    this.seq = e.seq;
    const clear = cancelled => {
      if (this.playback) this.closed.add(this.playback.id);
      this.playback = null; this.turn = null;
      if (cancelled) emit({type: 'interrupt'});
      emit({type: 'state', state: this.activity});
    };
    if (e.type === 'reset') { this.activity = 'idle'; clear(true); this.awaitingSnapshot = true; return out; }
    if (this.awaitingSnapshot && e.type === 'snapshot') { this.closed.clear(); this.awaitingSnapshot = false; }
    if (e.type === 'snapshot' || e.type === 'activity') this.activity = e.activity;
    if (e.type === 'activity') {
      // Activity can change while audio is still playing (e.g. concurrent capture).
      if (!this.playback) emit({type: 'state', state: this.activity});
      return out;
    }
    const p = e.playback;
    if (p === null) { clear(false); return out; }
    if (this.closed.has(p.id)) return out;
    if (['ended', 'cancelled'].includes(p.status)) {
      this.closed.add(p.id);
      if (this.playback && this.playback.id !== p.id) return out;
      clear(p.status === 'cancelled'); return out;
    }
    if (this.playback?.id === p.id && p.positionMs < this.playback.positionMs) return out;
    if (this.playback?.id !== p.id) {
      if (this.playback) this.closed.add(this.playback.id);
      this.turn = `${e.streamId}:${++this.segment}`;
      emit({type: 'state', state: 'speaking', turn: this.turn});
    }
    this.playback = {...p};
    emit({type: 'progress', turn: this.turn, positionMs: p.positionMs, rms: p.status === 'paused' ? 0 : p.rms});
    return out;
  }
}
module.exports = {SpeechEventsAdapter};
