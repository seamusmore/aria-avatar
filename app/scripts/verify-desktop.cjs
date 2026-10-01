const {WebSocketServer} = require('ws');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(check, label, timeout = 15000) {
  const start = Date.now();
  while (!await check()) { if (Date.now() - start > timeout) throw new Error(`Timed out: ${label}`); await sleep(40); }
}
async function createFixture() {
  const server = new WebSocketServer({host: '127.0.0.1', port: 0});
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  let socket, connection = 0, seq = 0;
  const send = value => socket.send(JSON.stringify({v: 1, session: `verify-${connection}`, seq: seq++, ...value}));
  server.on('connection', client => { socket = client; connection++; seq = 0; send({type: 'hello'}); });
  return {
    url: `ws://127.0.0.1:${server.address().port}/avatar`,
    async run(win, destination) {
      const checks = [];
      const js = code => win.webContents.executeJavaScript(code);
      const check = async (label, predicate) => { await waitFor(predicate, label); checks.push(label); };
      await check('model rendered and adapter connected', () => js('typeof model !== "undefined" && !!model && current.connected'));
      await js('window.appliedMouth = 0; window.mouthId = model.internalModel.settings.getLipSyncParameters()?.[0] || "ParamMouthOpenY"; if (!model.internalModel.coreModel.getModel().parameters.ids.includes(mouthId)) throw new Error("Missing actual mouth parameter"); model.internalModel.on("beforeModelUpdate", () => { window.appliedMouth = model.internalModel.coreModel.getParameterValueById(mouthId); }); true');
      send({type: 'state', state: 'listening'});
      await check('listening reaches renderer', () => js('current.state === "listening"'));
      send({type: 'state', state: 'thinking'});
      await check('thinking reaches renderer', () => js('current.state === "thinking"'));
      send({type: 'state', state: 'speaking', turn: 'a'});
      let position = 0;
      const amplitude = setInterval(() => send({type: 'progress', turn: 'a', positionMs: position += 40, rms: .2}), 40);
      try {
        await check('actual Cubism mouth parameter opens', () => js('window.appliedMouth > .7'));
        await fs.writeFile(path.join(destination, 'speaking.png'), (await win.webContents.capturePage()).toPNG());
        send({type: 'interrupt'});
        await check('interrupt closes actual Cubism mouth despite late progress', () => js('current.state === "idle" && window.appliedMouth === 0'));
      } finally { clearInterval(amplitude); }
      send({type: 'state', state: 'speaking', turn: 'b'});
      send({type: 'progress', turn: 'b', positionMs: 10, rms: .2});
      await check('next turn opens mouth', () => js('window.appliedMouth > .7'));
      await check('stalled progress closes mouth', () => js('window.appliedMouth === 0'));
      send({type: 'progress', turn: 'b', positionMs: 50, rms: .2});
      await check('progress resumes mouth', () => js('window.appliedMouth > .7'));
      send({type: 'progress', turn: 'b', positionMs: 50, rms: 0});
      await check('pause closes the mouth and preserves the playback turn', () => js('current.state === "speaking" && current.positionMs === 50 && window.appliedMouth === 0'));
      send({type: 'progress', turn: 'b', positionMs: 90, rms: .2});
      await check('resume reopens mouth on the same turn', () => js('current.state === "speaking" && current.positionMs === 90 && window.appliedMouth > .7'));
      socket.terminate();
      await check('disconnect returns to idle and closes mouth', () => js('!current.connected && current.state === "idle" && window.appliedMouth === 0'));
      await check('adapter reconnects automatically', async () => connection >= 2 && await js('current.connected'));
      send({type: 'state', state: 'listening'});
      await check('new adapter session drives renderer', () => js('current.state === "listening"'));
      await fs.writeFile(path.join(destination, 'reconnected.png'), (await win.webContents.capturePage()).toPNG());
      await js(`window.poseSamples=[]; model.internalModel.on('beforeModelUpdate', () => {
        const core=model.internalModel.coreModel;
        poseSamples.push(Object.fromEntries(Object.entries(behavior.ids).filter(([,id])=>id).map(([k,id])=>[k,core.getParameterValueById(id)])));
        if(poseSamples.length>200)poseSamples.shift();
      }); true`);
      await sleep(1400);
      await check('listening looks forward', () => js('Math.abs(poseSamples.at(-1).eyeX)<.05 && Math.abs(poseSamples.at(-1).eyeY)<.05'));
      await js('poseSamples=[]; true'); await sleep(5500);
      await check('listening performs a gentle nod in real model parameters', () => js('Math.max(...poseSamples.map(p=>p.y))-Math.min(...poseSamples.map(p=>p.y))>3'));
      send({type:'state',state:'thinking'}); await sleep(1000);
      await check('thinking tilts head and shifts gaze', () => js('poseSamples.at(-1).z < -5 && poseSamples.at(-1).eyeX > .25'));
      send({type:'state',state:'speaking',turn:'gesture'});
      let gesturePosition=0;
      const gestureTimer=setInterval(()=>send({type:'progress',turn:'gesture',positionMs:gesturePosition+=40,rms:.2}),40);
      try {
        await sleep(700); await js('poseSamples=[]; true'); await sleep(1800);
        await check('speaking moves head and body while lip sync stays active', () => js('appliedMouth>.7 && Math.max(...poseSamples.map(p=>p.x))-Math.min(...poseSamples.map(p=>p.x))>2 && Math.max(...poseSamples.map(p=>p.body))-Math.min(...poseSamples.map(p=>p.body))>.5'));
      } finally {clearInterval(gestureTimer);}
      send({type:'progress',turn:'gesture',positionMs:gesturePosition+40,rms:0}); await sleep(1500);
      await check('paused speech settles gestures and closes mouth', () => js('behavior.energy<.005 && appliedMouth===0'));
      send({type:'state',state:'idle'}); await sleep(1200);
      await check('idle returns control to authored motions', () => js('behavior.weight<.005'));
      await js('model.emit("hit",["Head"]); true'); await sleep(700);
      await check('head click smiles and tilts without opening mouth', () => js('poseSamples.at(-1).smile>.4 && poseSamples.at(-1).z>5 && appliedMouth===0'));
      await sleep(2800);
      await check('pet gesture expires', () => js('behavior.weight<.05'));
      await js('window.tapMotions=[]; model.internalModel.motionManager.on("motionStart",(group,index)=>{if(group==="TapBody")tapMotions.push(index)}); model.emit("hit",["Body"]); true');
      await check('body click starts authored motion', () => js('tapMotions.length===1'));
      await sleep(900); await js('model.emit("hit",["Body"]); true');
      await check('body clicks cycle to a different authored motion', () => js('tapMotions.length===2 && tapMotions[0]!==tapMotions[1]'));
      await check('model sounds remain disabled', () => js('PIXI.live2d.config.sound===false'));
      const result = {passed: true, checks, connections: connection, scope: 'Synthetic adapter -> WebSocket -> IPC -> Cubism model; no real speech audio'};
      assert.equal(checks.length, 24);
      await fs.writeFile(path.join(destination, 'desktop-verification.json'), JSON.stringify(result, null, 2));
      return result;
    },
    async close() { for (const client of server.clients) client.terminate(); await new Promise(resolve => server.close(resolve)); }
  };
}
module.exports = {createFixture};
