// Development-only integration test; the application has no Hermes dependency.
const path = require('node:path');
const fs = require('node:fs/promises');
const {pathToFileURL} = require('node:url');
async function createFixture() {
  const root = process.env.HERMES_SPEECH_ROOT || 'F:/hermes-speech';
  const server = await require('./speech-service-fixture.cjs').startSpeechService(root);
  const {base} = server;
  return {
    url: base + '/events', adapter: 'speech-events',
    async run(win, destination) {
      const js = code => win.webContents.executeJavaScript(code);
      const checks = [];
      async function check(label, expression) {
        const end = Date.now() + 10000;
        while (!await js(expression)) { if (Date.now() > end) throw new Error(label); await new Promise(resolve => setTimeout(resolve, 30)); }
        checks.push(label);
      }
      await check('avatar rendered', 'typeof model !== "undefined" && !!model && current.connected');
      const moduleUrl = pathToFileURL(path.resolve(root, 'desktop-bridge-plugin/plugin.js')).href;
      await js(`(async () => {
        const mod = await import(${JSON.stringify(moduleUrl)});
        window.probeObserver = mod.createSpeechPlaybackObserver({WebSocket: class extends WebSocket {constructor() {super(${JSON.stringify(base + '/source')});}}});
        window.probeContext = new AudioContext(); await probeContext.resume();
        window.appliedMouth = 0;
        const mouthId = model.internalModel.settings.getLipSyncParameters()?.[0] || 'ParamMouthOpenY';
        if (!model.internalModel.coreModel.getModel().parameters.ids.includes(mouthId)) throw new Error('Missing actual mouth parameter');
        model.internalModel.on('beforeModelUpdate', () => { window.appliedMouth = model.internalModel.coreModel.getParameterValueById(mouthId); });
        return true;
      })()`);
      await check('Hermes adapter connects and reports preparing', 'current.state === "thinking"');
      await js(`(() => {
        const buffer = probeContext.createBuffer(1, probeContext.sampleRate * 2, probeContext.sampleRate);
        const pcm = buffer.getChannelData(0);
        for (let i = 0; i < pcm.length; i++) pcm[i] = .2 * Math.sin(i * 440 * 2 * Math.PI / buffer.sampleRate);
        // Muted test graph: validates WebAudio timing and event transport, not audible playback.
        const mute = probeContext.createGain(); mute.gain.value = 0; mute.connect(probeContext.destination);
        probeObserver.capture(() => {
          window.probeSource = probeContext.createBufferSource(); probeSource.buffer = buffer;
          probeSource.connect(mute); probeSource.start(probeContext.currentTime + .35);
        });
        return true;
      })()`);
      await check('scheduled audio waits before opening mouth', 'current.state === "thinking" && window.appliedMouth === 0');
      await check('WebAudio PCM drives actual Cubism mouth through Hermes adapter', 'current.state === "speaking" && window.appliedMouth > .4');
      await fs.writeFile(path.join(destination, 'hermes-adapter-speaking.png'), (await win.webContents.capturePage()).toPNG());
      await js('probeSource.stop(); true');
      await check('stopping scheduled audio closes actual mouth', 'current.state === "idle" && window.appliedMouth === 0');
      await js('probeObserver.dispose(); probeContext.close(); true');
      const result = {passed: true, createdAt: new Date().toISOString(), checks, scope: 'Real WebAudio with muted synthetic PCM -> generic speech observer -> real isolated speech broker -> Avatar-owned subscription adapter -> Cubism. Physical microphone and speaker acceptance is separate.'};
      await fs.writeFile(path.join(destination, 'hermes-adapter-verification.json'), JSON.stringify(result, null, 2));
      return result;
    },
    close: server.close
  };
}
module.exports = {createFixture};
