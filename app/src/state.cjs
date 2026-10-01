const STATES = new Set(['idle', 'listening', 'thinking', 'speaking']);
class AvatarState {
  constructor() { this.reset(); }
  reset() { this.state = 'idle'; this.mouth = 0; this.session = null; this.seq = -1; this.turn = null; this.closedTurns = new Set(); this.lastProgress = 0; this.positionMs = 0; }
  accept(e, now = Date.now()) {
    if (!e || e.v !== 1 || typeof e.session !== 'string' || !e.session || !Number.isSafeInteger(e.seq) || e.seq < 0) return false;
    if (e.type === 'hello') {
      if (this.session !== null || e.seq !== 0) return false;
      this.reset(); this.session = e.session; this.seq = e.seq; return true;
    }
    if (e.session !== this.session || e.seq <= this.seq) return false;
    if (e.type === 'state') {
      if (!STATES.has(e.state)) return false;
      if (e.state === 'speaking' && (typeof e.turn !== 'string' || !e.turn || this.closedTurns.has(e.turn))) return false;
      if (e.state === 'speaking' && this.state === 'speaking' && e.turn === this.turn) { this.seq = e.seq; return true; }
      if (this.turn) this.closedTurns.add(this.turn);
      this.state = e.state; this.turn = e.state === 'speaking' ? e.turn : null;
      this.mouth = 0; this.positionMs = 0; this.lastProgress = now;
    } else if (e.type === 'interrupt') {
      if (this.turn) this.closedTurns.add(this.turn);
      this.turn = null; this.state = 'idle'; this.mouth = 0; this.positionMs = 0;
    } else if (e.type === 'progress') {
      if (this.state !== 'speaking' || e.turn !== this.turn || !Number.isFinite(e.rms) || e.rms < 0 || e.rms > 1 || !Number.isFinite(e.positionMs) || e.positionMs < this.positionMs) return false;
      this.mouth = Math.min(1, e.rms * 4); this.positionMs = e.positionMs; this.lastProgress = now;
    } else return false;
    this.seq = e.seq; return true;
  }
  snapshot(now = Date.now()) {
    return {state: this.state, mouth: now - this.lastProgress > 250 ? 0 : this.mouth, positionMs: this.positionMs};
  }
}
module.exports = {AvatarState};
