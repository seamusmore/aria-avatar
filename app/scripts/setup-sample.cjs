const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash} = require('node:crypto');
const root = path.resolve(__dirname, '../..');
const base = 'https://raw.githubusercontent.com/Live2D/CubismWebSamples/develop/Samples/Resources/Haru/';
const records = [];
async function download(url, destination) {
  const response = await fetch(url, {signal: AbortSignal.timeout(60000)});
  if (!response.ok) throw new Error(`${response.status}: ${url}`);
  const data = Buffer.from(await response.arrayBuffer());
  await fs.mkdir(path.dirname(destination), {recursive: true}); await fs.writeFile(destination, data);
  records.push({url, path: path.relative(root, destination), sha256: createHash('sha256').update(data).digest('hex')});
  return data;
}
async function main() {
  const modelDir = path.join(root, 'models/Haru');
  const manifest = JSON.parse(await download(base + 'Haru.model3.json', path.join(modelDir, 'Haru.model3.json')));
  const refs = manifest.FileReferences;
  const files = new Set([refs.Moc, refs.Physics, refs.Pose, refs.DisplayInfo, refs.UserData, ...refs.Textures, ...refs.Expressions.map(e => e.File), ...Object.values(refs.Motions).flat().flatMap(m => [m.File, m.Sound])].filter(Boolean));
  for (const file of files) {
    const destination = path.resolve(modelDir, file);
    if (!destination.startsWith(modelDir + path.sep)) throw new Error('Invalid model reference');
    await download(base + file, destination);
  }
  await download('https://cubism.live2d.com/sdk-web/cubismcore/live2dcubismcore.min.js', path.join(root, 'app/vendor/live2dcubismcore.min.js'));
  await download('https://raw.githubusercontent.com/Live2D/CubismWebSamples/develop/LICENSE.md', path.join(modelDir, 'LICENSE.md'));
  await fs.writeFile(path.join(modelDir, 'sources.json'), JSON.stringify(records, null, 2));
  console.log(`Downloaded ${records.length} official sample/runtime files.`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
