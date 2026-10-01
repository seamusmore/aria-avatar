/* global PIXI */
const notice = document.querySelector('#notice');
const message = document.querySelector('#message');
let current = {state: 'idle', mouth: 0, connected: false};
let model, behavior, bodyInteraction, generation = 0;
// All speech belongs to the connected voice system, including during model gestures.
PIXI.live2d.config.sound = false;
const labels = {idle: '自由待机', listening: '正在聆听', thinking: '正在思考', speaking: '正在说话'};
const pixi = new PIXI.Application({view: document.querySelector('#avatar'), resizeTo: window, backgroundAlpha: 0, antialias: true, resolution: devicePixelRatio, autoDensity: true});
pixi.ticker.maxFPS = 30;
window.aria.onState(state => {
  current = state;
  document.querySelector('#status').textContent = `${state.connected ? '语音事件已订阅' : '等待语音事件'} · ${labels[state.state]}`;
  document.querySelector('#dot').classList.toggle('online', state.connected);
});
async function loadModel(url) {
  const id = ++generation;
  notice.hidden = false; message.textContent = '正在加载形象…';
  try {
    if (!window.Live2DCubismCore) throw new Error('缺少 Cubism Core。请按 README 安装运行时。');
    const next = await PIXI.live2d.Live2DModel.from(url, {autoInteract: false});
    if (id !== generation) { next.destroy(); return; }
    pointerStart = null;
    model?.destroy(); model = next;
    const factor = Math.min(350 / model.width, 490 / model.height);
    model.scale.set(factor); model.anchor.set(.5, 1); model.position.set(190, 530);
    const core = model.internalModel.coreModel;
    const parameterIds = core.getModel().parameters.ids;
    const mouthIds = (model.internalModel.settings.getLipSyncParameters() || ['ParamMouthOpenY', 'PARAM_MOUTH_OPEN_Y']).filter(id => parameterIds.includes(id));
    const director = behavior = new AvatarBehavior(parameterIds);
    const interaction = bodyInteraction = new BodyInteraction(next);
    // Apply after motion/physics parameters, before the Cubism core update.
    model.internalModel.on('beforeModelUpdate', () => {
      director.apply(core, current.state, current.mouth, performance.now());
      interaction.apply(performance.now());
      interaction.geometry=null;
      for (const mouthId of mouthIds) core.setParameterValueById(mouthId, current.mouth);
    });
    let motionIndex = 0, gestureRequest = 0;
    next.internalModel.motionManager.on('motionFinish', () => { director.gestureUntil = performance.now(); });
    model.on('hit', areas => {
      if (areas.includes('Head')) {
        director.touch('head', performance.now());
      } else if (areas.includes('Body') && director.touch('body', performance.now())) {
        const definitions = next.internalModel.motionManager.definitions;
        const group = definitions.TapBody?.length ? 'TapBody' : definitions.Tap?.length ? 'Tap' : null;
        if (group) {
          const request = ++gestureRequest;
          next.motion(group, motionIndex++ % definitions[group].length, 3).then(started => {
            if (model === next && request === gestureRequest) director.gestureUntil = performance.now() + (started ? 30000 : 0);
          }).catch(error => {if (request === gestureRequest) director.gestureUntil = 0; console.error(error);});
        } else director.gestureUntil = 0;
      }
    });
    pixi.stage.addChild(model); notice.hidden = true;
  } catch (error) {
    if (id === generation) message.textContent = `形象加载失败：${error.message} 可通过“换装”选择本机模型。`;
  }
}
document.querySelector('#choose').onclick = () => window.aria.chooseModel();
document.querySelector('#hide').onclick = () => window.aria.hide();
const canvas=document.querySelector('#avatar');
let pointerStart=null;
function pointerPosition(event) {
  const rect=canvas.getBoundingClientRect();
  return new PIXI.Point((event.clientX-rect.left)*pixi.screen.width/rect.width,(event.clientY-rect.top)*pixi.screen.height/rect.height);
}
canvas.addEventListener('pointerdown',event=>{if(event.button===0)pointerStart={x:event.clientX,y:event.clientY,id:event.pointerId};});
canvas.addEventListener('pointercancel',()=>{pointerStart=null;});
canvas.addEventListener('pointerleave',()=>{pointerStart=null;canvas.title='';canvas.style.cursor='default';});
canvas.addEventListener('pointermove',event=>{
  if(!model||!bodyInteraction)return;
  const region=bodyInteraction.hit(pointerPosition(event));
  canvas.title=labelsForBody(region);canvas.style.cursor=region?'pointer':'default';
});
function labelsForBody(region){return globalThis.bodyLabels?.[region]||'';}
canvas.addEventListener('pointerup',event=>{
  const start=pointerStart;pointerStart=null;
  if(event.button!==0||!start||start.id!==event.pointerId||Math.hypot(start.x-event.clientX,start.y-event.clientY)>6||!bodyInteraction)return;
  const region=bodyInteraction.hit(pointerPosition(event));
  if(region)bodyInteraction.trigger(region,performance.now());
});
window.aria.onModel(loadModel);
window.aria.config().then(config => loadModel(config.modelUrl));
