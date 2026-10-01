// Run the provider's real broker on an isolated, OS-assigned port.
const {spawn} = require('node:child_process');
const path = require('node:path');
async function startSpeechService(root) {
  const python = process.env.HERMES_SPEECH_PYTHON;
  if (!python) throw new Error('Set HERMES_SPEECH_PYTHON to the speech service Python (with aiohttp installed)');
  const code = `import asyncio,importlib.util,sys
from aiohttp import web
spec=importlib.util.spec_from_file_location('speech_events',sys.argv[1])
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
async def main():
 runner=web.AppRunner(module.make_app());await runner.setup()
 site=web.TCPSite(runner,'127.0.0.1',0);await site.start()
 print(site._server.sockets[0].getsockname()[1],flush=True)
 await asyncio.Event().wait()
asyncio.run(main())`;
  const child = spawn(python, ['-B', '-u', '-c', code, path.resolve(root, 'speech-events/server.py')], {windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']});
  let stderr = '';
  child.stderr.on('data', chunk => {stderr = (stderr + chunk).slice(-4000);});
  try {
    const port = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Speech service startup timeout: ' + stderr)), 10000);
      child.once('error', error => {clearTimeout(timer); reject(error);});
      child.once('exit', () => {clearTimeout(timer); reject(new Error('Speech service exited: ' + stderr));});
      let data = '';
      child.stdout.on('data', chunk => {data += chunk; if (/^\d+\r?\n/.test(data)) {clearTimeout(timer); resolve(Number(data.trim()));}});
    });
    return {base: `ws://127.0.0.1:${port}`, close: async () => {if (child.exitCode !== null) return; const done = new Promise(resolve => child.once('exit', resolve)); child.kill(); await done;}};
  } catch (error) {child.kill(); throw error;}
}
module.exports = {startSpeechService};
