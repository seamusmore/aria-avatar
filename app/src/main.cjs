const {app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, dialog, screen} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const {pathToFileURL} = require('node:url');
const {Bridge} = require('./bridge.cjs');
const placement = require('./window-placement.cjs');
let win, tray, bridge;
let modelPath = path.resolve(__dirname, '../../models/Haru/Haru.model3.json');
let bridgeUrl = process.env.ARIA_SOURCE_URL || 'ws://127.0.0.1:18794/events';
let sourceAdapter = process.env.ARIA_SOURCE_ADAPTER || 'speech-events';
const stateDir = path.resolve(__dirname, '../.runtime');
const verifying = process.argv.some(arg => ['--verify', '--verify-parts', '--verify-hermes', '--verify-chained', '--smoke'].includes(arg));
app.setPath('userData', verifying ? path.join(stateDir, 'verification-profile') : stateDir);
function reveal(recenter = false) {
  if (!win || win.isDestroyed()) return;
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  win.setBounds(recenter ? placement.center(area) : placement.restore(win.getBounds(), screen.getAllDisplays().map(d => d.workArea), area));
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}
async function chooseModel() {
  const result = await dialog.showOpenDialog(win, {defaultPath: path.resolve(__dirname, '../../models'), filters: [{name: 'Live2D model3.json', extensions: ['json']}], properties: ['openFile']});
  if (result.canceled) return;
  const selected = result.filePaths[0];
  try {
    const data = JSON.parse(fs.readFileSync(selected, 'utf8'));
    if (!selected.endsWith('.model3.json') || !data.FileReferences?.Moc) throw new Error('Choose a Cubism model3.json file');
    modelPath = selected;
    fs.writeFileSync(path.join(stateDir, 'model.json'), JSON.stringify({modelPath}));
    win.webContents.send('model', pathToFileURL(modelPath).href);
  } catch (error) { dialog.showErrorBox('Model loading', error.message); }
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => reveal());
  app.whenReady().then(async () => {
    fs.mkdirSync(stateDir, {recursive: true});
    const fixture = process.argv.includes('--verify-parts')
      ? await require('../scripts/verify-parts.cjs').createFixture()
      : process.argv.includes('--verify-chained')
      ? await require('../scripts/verify-chained.cjs').createFixture()
      : process.argv.includes('--verify-hermes')
      ? await require('../scripts/verify-hermes.cjs').createFixture()
      : process.argv.includes('--verify') ? await require('../scripts/verify-desktop.cjs').createFixture() : null;
    if (fixture) { bridgeUrl = fixture.url; sourceAdapter = fixture.adapter || 'avatar-events'; }
    try { const saved = JSON.parse(fs.readFileSync(path.join(stateDir, 'model.json'), 'utf8')); if (fs.existsSync(saved.modelPath)) modelPath = saved.modelPath; } catch {}
    if (process.argv.includes('--verify-parts')) modelPath = path.resolve(__dirname, '../../models/Haru/Haru.model3.json');
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    let savedPosition;
    try { savedPosition = JSON.parse(fs.readFileSync(path.join(stateDir, 'window.json'), 'utf8')); } catch {}
    const icon = nativeImage.createFromPath(path.join(__dirname, '../assets/aria.ico'));
    win = new BrowserWindow({...placement.restore(savedPosition, screen.getAllDisplays().map(d => d.workArea), area), icon, frame: false, transparent: true, backgroundColor: '#00000000', alwaysOnTop: true, resizable: false, skipTaskbar: false, show: false, webPreferences: {preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false}});
    if (!verifying) win.on('moved', () => {
      try { fs.writeFileSync(path.join(stateDir, 'window.json'), JSON.stringify(win.getBounds())); } catch (error) { console.error('Window position:', error.message); }
    });
    win.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
    win.webContents.on('will-navigate', event => event.preventDefault());
    ipcMain.handle('config', () => ({modelUrl: pathToFileURL(modelPath).href, bridgeUrl}));
    ipcMain.handle('choose-model', chooseModel);
    ipcMain.on('hide', () => win.hide());
    tray = new Tray(icon); tray.setToolTip('Aria');
    tray.setContextMenu(Menu.buildFromTemplate([{label: '显示形象', click: () => reveal()}, {label: '移到当前屏幕中央', click: () => reveal(true)}, {label: '选择模型', click: chooseModel}, {label: '始终置顶', type: 'checkbox', checked: true, click: item => win.setAlwaysOnTop(item.checked, 'screen-saver')}, {type: 'separator'}, {label: '退出', click: () => app.quit()}]));
    tray.on('click', () => reveal());
    screen.on('display-removed', () => { if (win.isVisible()) reveal(); });
    bridge = new Bridge(bridgeUrl, state => { if (!win.isDestroyed()) win.webContents.send('state', state); }, {adapter: sourceAdapter});
    win.loadFile(path.join(__dirname, 'index.html'));
    win.once('ready-to-show', () => { win.setAlwaysOnTop(true, 'screen-saver'); win.show(); win.focus(); bridge.start(); });
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      if (win.isDestroyed()) return;
      try {
        const rendered = await win.webContents.executeJavaScript('({loaded: typeof model !== "undefined" && !!model, notice: document.querySelector("#message").textContent})');
        fs.writeFileSync(path.join(stateDir, 'window-status.json'), JSON.stringify({visible: win.isVisible(), bounds: win.getBounds(), ...rendered}, null, 2));
      } catch (error) { console.error(error); }
    }, 2500));
    if (fixture) {
      win.webContents.once('did-finish-load', async () => {
        let code = 0;
        try { console.log(JSON.stringify(await fixture.run(win, stateDir, bridge))); }
        catch (error) { console.error(error); code = 1; }
        finally { bridge.stop(); await fixture.close(); app.exit(code); }
      });
    }
    if (process.argv.includes('--smoke')) {
      win.webContents.on('console-message', event => console.log('renderer:', event.level, event.message));
      setTimeout(async () => {
        try {
          const result = await win.webContents.executeJavaScript('({loaded: !!model, notice: document.querySelector("#message").textContent, textures: model?.internalModel?.settings?.textures?.length})');
          result.iconLoaded = !icon.isEmpty();
          result.iconSize = icon.getSize();
          win.hide(); tray.emit('click');
          result.trayClickRestores = win.isVisible() && !win.isMinimized();
          fs.writeFileSync(path.join(stateDir, 'smoke.json'), JSON.stringify(result, null, 2));
          fs.writeFileSync(path.join(stateDir, 'smoke.png'), (await win.webContents.capturePage()).toPNG());
          console.log(JSON.stringify(result)); app.exit(result.loaded && result.iconLoaded && result.trayClickRestores ? 0 : 1);
        } catch (error) { console.error(error); app.exit(1); }
      }, 10000);
    }
  }).catch(error => { console.error(error); app.exit(1); });
}
app.on('before-quit', () => bridge?.stop());
app.on('window-all-closed', () => app.quit());
