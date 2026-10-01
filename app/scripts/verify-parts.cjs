const {WebSocketServer} = require('ws');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
async function createFixture() {
  const server = new WebSocketServer({host:'127.0.0.1',port:0});
  await new Promise(resolve => server.once('listening',resolve));
  server.on('connection',socket=>socket.send(JSON.stringify({v:1,session:'parts',seq:0,type:'hello'})));
  return {
    url:`ws://127.0.0.1:${server.address().port}`,
    async run(win,destination) {
      // Keep physical desktop clicks out of the automated fixture.
      win.setIgnoreMouseEvents(true);
      const js=code=>win.webContents.executeJavaScript(code);
      for(let i=0; i<200 && !await js('!!model'); i++) await new Promise(r=>setTimeout(r,50));
      const inventory=await js(`(()=>{const m=model.internalModel,raw=m.coreModel.getModel();return {
        width:m.width,height:m.height,keys:Object.keys(raw.drawables),
        parameters:Array.from(raw.parameters.ids,(id,i)=>({id,min:raw.parameters.minimumValues[i],max:raw.parameters.maximumValues[i],value:raw.parameters.defaultValues[i]})),
        drawables:Array.from(raw.drawables.ids,(id,i)=>{const v=m.getDrawableVertices(i),xs=[],ys=[];for(let j=0;j<v.length;j+=2){xs.push(v[j]);ys.push(v[j+1]);}return {id,index:i,part:raw.parts.ids[raw.drawables.parentPartIndices[i]],opacity:raw.drawables.opacities[i],bounds:[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]};})
      };})()`);
      await fs.writeFile(path.join(destination,'model-parts.json'),JSON.stringify(inventory,null,2));
      if(process.env.ARIA_PROBE_PALMS) {
        for(const region of ['right-arm','left-arm']) for(const hand of ['none','R','L']) {
          await js(`bodyInteraction.lastClick=-Infinity;bodyInteraction.trigger('${region}',performance.now());window.palmProbe=()=>{const c=model.internalModel.coreModel;c.setParameterValueById('ParamHandChangeR',${hand==='R'?1:0});c.setParameterValueById('ParamHandDhangeL',${hand==='L'?1:0});};model.internalModel.on('beforeModelUpdate',palmProbe);true`);
          await new Promise(r=>setTimeout(r,650));
          await fs.writeFile(path.join(destination,`palm-${region}-${hand}.png`),(await win.webContents.capturePage()).toPNG());
          await js(`model.internalModel.off('beforeModelUpdate',palmProbe);true`);
        }
        return {passed:true,probe:true};
      }
      if(process.env.ARIA_PROBE_ARMS) {
        for(const variant of ['A','B']) for(const value of [-1,1,5]) {
          await js(`window.armProbe=()=>{const c=model.internalModel.coreModel,r=c.getModel();c.setParameterValueById('ParamArmR${variant}',${value});for(const v of ['A','B'])r.parts.opacities[r.parts.ids.indexOf('Part01ArmR'+v+'001')]=v==='${variant}'?1:0;};model.internalModel.on('beforeModelUpdate',armProbe);true`);
          await new Promise(r=>setTimeout(r,600));
          await fs.writeFile(path.join(destination,`probe-${variant}-${value}.png`),(await win.webContents.capturePage()).toPNG());
          await js(`model.internalModel.off('beforeModelUpdate',armProbe);true`);
        }
        return {passed:true,probe:true};
      }
      await js(`window.findRegions=()=>{const points={};for(let y=55;y<510;y+=3)for(let x=65;x<310;x+=3){const r=bodyInteraction.hit(new PIXI.Point(x,y));if(r&&!points[r])points[r]={x,y};}return points;}; true`);
      const checks=[];
      await js(`model.internalModel.on('beforeModelUpdate',()=>{const r=model.internalModel.coreModel.getModel();window.appliedPartsPose=Object.fromEntries(Array.from(r.parameters.ids,(id,i)=>[id,r.parameters.values[i]]));});true`);
      for(const region of ['head','right-cheek','left-cheek','right-shoulder','left-shoulder','right-arm','left-arm','torso','chest','abdomen','upper-thigh','right-leg','left-leg','right-foot','left-foot']) {
        await new Promise(r=>setTimeout(r,500));
        const point=await js(`findRegions()[${JSON.stringify(region)}]`);
        assert.ok(point,`visible hit region: ${region}`);
        win.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...point});
        win.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...point});
        await new Promise(r=>setTimeout(r,400));
        assert.equal(await js('bodyInteraction.lastRegion'),region,`DOM click: ${region}`);
        const active=await js('bodyInteraction.active?.region');assert.equal(active,region);
        checks.push(`DOM click triggers ${region}`);
        const pose=await js('appliedPartsPose');
        assert.equal(pose.ParamMouthOpenY,0,'click never opens speech mouth');
        if(region.endsWith('arm')) assert.ok(pose[region.startsWith('right')?'ParamArmLB':'ParamArmRB']>4,'raised arm parameter applied');
        if(region.endsWith('arm')) {
          for(const id of ['ParamArmLA','ParamArmRA','ParamHandAngleL','ParamHandAngleR']) assert.equal(pose[id],0,`${region}: relaxed wrist and lowered arm ${id}`);
          assert.equal(pose.ParamHandChangeR,region==='right-arm'?1:0,'right palm faces viewer only when raised');
          assert.equal(pose.ParamHandDhangeL,region==='left-arm'?1:0,'left palm faces viewer only when raised');
          checks.push(`raised palm faces viewer: ${region}`);
          checks.push(`neutral lowered arm and wrists: ${region}`);
        }
        if(region.endsWith('cheek')) assert.ok(pose.ParamTere>.7,'blush applied');
        if(['chest','abdomen','upper-thigh'].includes(region)) assert.ok(pose.ParamTere>=.8,'shy reaction blush applied');
        if(region==='chest')assert.ok(pose.ParamAngleX>15,'chest turns head');
        if(region==='abdomen')assert.ok(pose.ParamBodyUpper>7,'abdomen draws body inward');
        if(region==='upper-thigh')assert.ok(pose.ParamBodyAngleX< -7,'upper thigh turns body aside');
        if(region.endsWith('foot')) assert.ok(pose.ParamAngleY< -19,'looks down');
        checks.push(`render parameters and closed mouth: ${region}`);
        await fs.writeFile(path.join(destination,`part-${region}.png`),(await win.webContents.capturePage()).toPNG());
      }
      await new Promise(r=>setTimeout(r,2600));
      assert.equal(await js('bodyInteraction.active'),null);checks.push('gesture expires');
      assert.equal(await js('bodyInteraction.hit(new PIXI.Point(40,250))'),null);checks.push('background ignored');
      const prior=await js('bodyInteraction.lastClick');
      const point=await js('findRegions().torso');
      win.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...point});
      win.webContents.sendInputEvent({type:'mouseMove',x:point.x+20,y:point.y+20});
      win.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,x:point.x+20,y:point.y+20});
      await new Promise(r=>setTimeout(r,100));
      assert.equal(await js('bodyInteraction.lastClick'),prior);checks.push('drag ignored');
      assert.equal(await js('PIXI.live2d.config.sound'),false);checks.push('model audio disabled');
      const result={passed:true,createdAt:new Date().toISOString(),checks,scope:'Actual Haru meshes and DOM mouse clicks in Electron, parameter animation and expiry. Leg/foot reactions use upper-body parameters; no independent leg joints.'};
      await fs.writeFile(path.join(destination,'parts-verification.json'),JSON.stringify(result,null,2));
      return result;
    },
    async close(){for(const c of server.clients)c.terminate();await new Promise(r=>server.close(r));}
  };
}
module.exports={createFixture};
