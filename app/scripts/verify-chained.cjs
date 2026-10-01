// Development-only end-to-end check of the independent Chained playback adapter.
const path = require('node:path');
const fs = require('node:fs/promises');
const {pathToFileURL} = require('node:url');
const {createHash} = require('node:crypto');
async function createFixture() {
  const root = process.env.HERMES_SPEECH_ROOT || 'F:/hermes-speech';
  const server = await require('./speech-service-fixture.cjs').startSpeechService(root);
  const {base} = server;
  return {
    url: base + '/events', adapter: 'speech-events',
    async run(win, destination, bridge) {
      const js = code => win.webContents.executeJavaScript(code);
      const checks = [];
      const inputs = ['desktop-chained-plugin/engine.mjs', 'speech-events/publisher.mjs', 'desktop-chained-plugin/core.mjs', 'speech-events/server.py'];
      async function fingerprints() {
        return Object.fromEntries(await Promise.all(inputs.map(async name => [name, createHash('sha256').update(await fs.readFile(path.resolve(root, name))).digest('hex')])));
      }
      const testedSources = await fingerprints();
      async function check(label, expression) {
        const deadline = Date.now() + 10000;
        while (!await js(expression)) {
          if (Date.now() > deadline) throw new Error(label + ': ' + JSON.stringify(await js('({current, publisher: window.chainedPublisher && {socket:chainedPublisher.ws?.readyState,last:chainedPublisher.last,activity:chainedPublisher.lastActivity}})')));
          await new Promise(resolve => setTimeout(resolve, 30));
        }
        checks.push(label);
      }
      await check('model loaded', 'typeof model !== "undefined" && !!model && current.connected');
      await js(`(async () => {
        const {Playback} = await import(${JSON.stringify(pathToFileURL(path.resolve(root, 'desktop-chained-plugin/engine.mjs')).href)});
        const {SpeechEventPublisher} = await import(${JSON.stringify(pathToFileURL(path.resolve(root, 'speech-events/publisher.mjs')).href)});
        window.chainedContext = new AudioContext({sampleRate: 24000}); await chainedContext.resume();
        const mute = chainedContext.createGain(); mute.gain.value = 0; mute.connect(chainedContext.destination);
        // Real WebAudio scheduler, muted output for unattended validation.
        const context = new Proxy(chainedContext, {get(target, key) {if(key === 'destination') return mute; const value=target[key]; return typeof value === 'function' ? value.bind(target) : value;}});
        window.chainedPlayer = new Playback(context, {add() {}});
        window.chainedFallback = 'listening';
        window.chainedPublisher = new SpeechEventPublisher(() => chainedPlayer.snapshot(), () => chainedFallback, {Socket: class extends WebSocket {constructor() {super(${JSON.stringify(base + '/source')});}}});
        window.appliedMouth = 0;
        const mouthId = model.internalModel.settings.getLipSyncParameters()?.[0] || 'ParamMouthOpenY';
        if (!model.internalModel.coreModel.getModel().parameters.ids.includes(mouthId)) throw new Error('Missing actual mouth parameter');
        model.internalModel.on('beforeModelUpdate', () => {window.appliedMouth = model.internalModel.coreModel.getParameterValueById(mouthId);});
        window.enqueueChained = (turn, seconds) => {const pcm = new Int16Array(24000 * seconds); for(let i=0;i<pcm.length;i++) pcm[i]=Math.round(10000*Math.sin(i*440*2*Math.PI/24000)); chainedPlayer.enqueue(new Uint8Array(pcm.buffer),turn,turn);};
        chainedPublisher.start(); return true;
      })()`);
      try {
        await check('listening reaches actual renderer', 'current.state === "listening"');
        await js('chainedFallback="thinking"; true');
        await check('thinking reaches actual renderer', 'current.state === "thinking"');
        await js('enqueueChained("answer-a", 12); true');
        await check('independent Playback PCM opens Cubism mouth', 'current.state === "speaking" && appliedMouth > .5');
        await js('chainedPlayer.pause().then(() => {chainedPublisher.pause(); window.pausedPosition=chainedPlayer.snapshot().positionMs; return true;})');
        await check('pause closes actual mouth', 'current.state === "speaking" && appliedMouth === 0');
        await new Promise(resolve => setTimeout(resolve, 200));
        await check('paused position is stable', 'chainedPlayer.snapshot().positionMs === pausedPosition');
        await js('chainedPlayer.resume().then(() => true)');
        await check('same answer resumes mouth', 'current.state === "speaking" && current.positionMs > pausedPosition && appliedMouth > .5');
        await js('window.beforeUnsubscribe=chainedPlayer.snapshot().positionMs; true');
        bridge.stop();
        await check('Avatar unsubscribe closes its mouth', '!current.connected && appliedMouth === 0');
        await new Promise(resolve => setTimeout(resolve, 200));
        await check('audio continues with zero Avatar subscribers', 'chainedPlayer.active && chainedPlayer.snapshot().positionMs > beforeUnsubscribe');
        bridge.start();
        await check('Avatar subscribes midway into unchanged playback', 'current.connected && current.state === "speaking" && appliedMouth > .5');
        await js('chainedPublisher.ws.close(); true');
        await check('publisher disconnect closes actual mouth', 'current.state === "idle" && appliedMouth === 0');
        await check('publisher reconnect resumes existing audio with accepted turn', 'current.state === "speaking" && appliedMouth > .5');
        await js('chainedPlayer.cancel(); chainedFallback="listening"; chainedPublisher.interrupt("listening"); true');
        await check('confirmed interruption closes mouth and listens', 'current.state === "listening" && appliedMouth === 0');
        await js('enqueueChained("answer-b", .6); chainedFallback="listening"; true');
        await check('new answer after cancellation opens mouth', 'current.state === "speaking" && appliedMouth > .5');
        await check('normal completion returns to listening', 'current.state === "listening" && appliedMouth === 0');
        await js('enqueueChained("answer-gap", .3); chainedFallback="thinking"; true');
        await check('first sentence of streaming reply speaks', 'current.state === "speaking" && appliedMouth > .5');
        await check('waiting for next generated sentence closes mouth', 'current.state === "thinking" && appliedMouth === 0');
        await js('enqueueChained("answer-gap", .6); chainedFallback="listening"; true');
        await check('same reply continues after a thinking gap', 'current.state === "speaking" && appliedMouth > .5');
        await check('last sentence finishes cleanly', 'current.state === "listening" && appliedMouth === 0');
        if (JSON.stringify(testedSources) !== JSON.stringify(await fingerprints())) throw new Error('Source changed during verification; repeat with stable sources');
        const result = {passed: true, createdAt: new Date().toISOString(), testedSources, checks, scope: 'Actual independent Chained Playback and generic SpeechEventPublisher, muted synthetic PCM, real WebAudio, real isolated speech broker, Avatar-owned subscription adapter, IPC and Cubism. Microphone, ASR/LLM and physical speaker synchronization require separate live acceptance.'};
        await fs.writeFile(path.join(destination, 'chained-avatar-verification.json'), JSON.stringify(result, null, 2));
        return result;
      } catch (error) {
        await fs.writeFile(path.join(destination, 'chained-avatar-verification.json'), JSON.stringify({passed: false, createdAt: new Date().toISOString(), testedSources, checks, error: error.message}, null, 2));
        throw error;
      } finally { await js('chainedPublisher.stop(); chainedPlayer.cancel(); chainedContext.close(); true'); }
    },
    close: server.close
  };
}
module.exports = {createFixture};
