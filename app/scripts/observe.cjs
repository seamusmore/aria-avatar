const WebSocket = require('ws');
const fs = require('node:fs');
const path = require('node:path');
const destination = path.resolve(__dirname, `../.runtime/live-observation-${Date.now()}.json`);
fs.mkdirSync(path.dirname(destination), {recursive: true});
console.log('Observation:', destination);
const report = {startedAt: new Date().toISOString(), source: process.env.ARIA_SOURCE_URL || 'ws://127.0.0.1:18794/events', states: [], progressFrames: 0, peakRms: 0, interruptions: 0};
const durationMs = Number(process.env.ARIA_OBSERVE_MS) || 120000;
const save = () => fs.writeFileSync(destination, JSON.stringify(report, null, 2));
const socket = new WebSocket(report.source, {maxPayload: 16384});
let lastId, lastStatus;
socket.on('open', () => socket.send(JSON.stringify({type: 'subscribe', protocol: 'speech-events', version: 1})));
socket.on('message', raw => {
  const e = JSON.parse(raw);
  if (e.activity) report.states.push({at: new Date().toISOString(), activity: e.activity});
  if (e.type === 'reset') report.states.push({at: new Date().toISOString(), reset: true});
  const p = e.playback;
  if (p) {
    if (p.id !== lastId || p.status !== lastStatus) {
      report.states.push({at: new Date().toISOString(), id: p.id, status: p.status});
      if (p.status === 'cancelled') report.interruptions++;
      lastId = p.id; lastStatus = p.status;
    }
    if (p.status === 'playing') report.progressFrames++;
    report.peakRms = Math.max(report.peakRms, p.rms); report.lastPositionMs = p.positionMs;
  }
  save();
});
socket.on('error', error => { report.error = error.message; save(); });
setTimeout(() => { report.finishedAt = new Date().toISOString(); save(); socket.close(); console.log(JSON.stringify(report)); }, durationMs);
