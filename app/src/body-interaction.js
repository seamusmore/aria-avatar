(function(root) {
  const labels = {head:'头顶：歪头微笑', 'right-cheek':'右脸颊：害羞侧头', 'left-cheek':'左脸颊：害羞侧头',
    'right-arm':'右臂（画面左侧）：抬手招呼', 'left-arm':'左臂（画面右侧）：抬手招呼',
    'right-shoulder':'右肩：转身回应', 'left-shoulder':'左肩：转身回应', torso:'躯干：轻轻欠身',
    'right-leg':'右腿：向下看、侧倾', 'left-leg':'左腿：向下看、侧倾',
    'right-foot':'右脚：低头查看', 'left-foot':'左脚：低头查看',
    chest:'胸部：脸红偏头', abdomen:'下腹：收身低头', 'upper-thigh':'大腿根部：害羞侧身'};
  function triangle(x,y,v,a,b,c) {
    const cross=(i,j)=>(x-v[j*2])*(v[i*2+1]-v[j*2+1])-(v[i*2]-v[j*2])*(y-v[j*2+1]);
    const p=cross(a,b),q=cross(b,c),r=cross(c,a);
    const area=(v[b*2]-v[a*2])*(v[c*2+1]-v[a*2+1])-(v[c*2]-v[a*2])*(v[b*2+1]-v[a*2+1]);
    return Math.abs(area)>.001 && !((p<0||q<0||r<0)&&(p>0||q>0||r>0));
  }
  class BodyInteraction {
    constructor(model) {
      this.model=model; this.internal=model.internalModel; this.core=this.internal.coreModel; this.raw=this.core.getModel();
      this.haru=this.raw.parameters.ids.includes('ParamArmLA') && this.raw.drawables.ids.includes('D_PSD_00');
      this.lastClick=-Infinity; this.active=null; this.lastRegion=null;
    }
    region(id,part,x,y,bounds) {
      // Clothing remains the visible hit surface; use its deformed bounds.
      if(id==='D_PSD_02') {
        const h=(y-bounds[1])/(bounds[3]-bounds[1]);
        if(h<.3)return 'abdomen';
        if(h<.78)return 'upper-thigh';
        return 'torso';
      }
      if(id==='D_PSD_00'||id==='D_PSD_01') return `${id==='D_PSD_00'?'right':'left'}-${y>bounds[1]+(bounds[3]-bounds[1])*.86?'foot':'leg'}`;
      if(/Arm[RL][AB]/.test(part)) {
        // Haru's B meshes use the opposite R/L naming from its A meshes.
        const right=part.includes('ArmRA')||part.includes('ArmLB');
        const side=right?'right':'left';
        const shoulder=['D_PSD_09','D_PSD_12','D_PSD_18','D_PSD_17'].includes(id) && y<bounds[1]+(bounds[3]-bounds[1])*.22;
        return `${side}-${shoulder?'shoulder':'arm'}`;
      }
      if(/Hair/.test(part)) return 'head';
      if(/Face|Hoho|Eye|Brow|Nose|Mouth|Ear/.test(part)) {
        const face=this.internal.getDrawableVertices('D_PSD_30');
        const xs=Array.from(face).filter((_,i)=>i%2===0); return x<(Math.min(...xs)+Math.max(...xs))/2?'right-cheek':'left-cheek';
      }
      if(/Body/.test(part)) {
        const v=this.internal.getDrawableVertices('D_PSD_14'),ys=[];
        for(let i=1;i<v.length;i+=2)ys.push(v[i]);
        const low=Math.min(...ys),h=(y-low)/(Math.max(...ys)-low);
        if(h>=.18&&h<.5)return 'chest';
        if(h>=.7)return 'abdomen';
        return 'torso';
      }
      if(/Neck/.test(part)) return 'torso';
      return null;
    }
    hit(globalPoint) {
      const point=this.model.toModelPosition(globalPoint);
      if(!this.haru) {const areas=this.internal.hitTest(point.x,point.y);return areas.includes('Head')?'head':areas.includes('Body')?'torso':null;}
      const d=this.raw.drawables;
      if(!this.geometry)this.geometry=Array.from(d.ids,(_,i)=>i).filter(i=>d.opacities[i]>=.15&&!d.ids[i].startsWith('HitArea')).sort((a,b)=>d.renderOrders[b]-d.renderOrders[a]).map(i=>{
        const vertices=this.internal.getDrawableVertices(i),xs=[],ys=[];
        for(let j=0;j<vertices.length;j+=2){xs.push(vertices[j]);ys.push(vertices[j+1]);}
        return {i,vertices,bounds:[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]};
      });
      for(const {i,vertices,bounds} of this.geometry) {
        if(point.x<bounds[0]||point.x>bounds[2]||point.y<bounds[1]||point.y>bounds[3])continue;
        const indices=d.indices[i];
        for(let j=0;j<indices.length;j+=3) if(triangle(point.x,point.y,vertices,indices[j],indices[j+1],indices[j+2])) {
          const region=this.region(d.ids[i],this.raw.parts.ids[d.parentPartIndices[i]]||'',point.x,point.y,bounds);
          if(region)return region;
        }
      }
      return null;
    }
    trigger(region,now) {
      if(!labels[region]||now-this.lastClick<450)return false;
      this.restoreParts();
      this.lastClick=now; this.lastRegion=region;
      const parts={};
      for(const id of ['Part01ArmRA001','Part01ArmRB001','Part01ArmLA001','Part01ArmLB001']) {
        const i=this.raw.parts.ids.indexOf(id);if(i>=0)parts[id]=this.raw.parts.opacities[i];
      }
      this.active={region,start:now,duration:region.endsWith('arm')?3000:2400,parts};
      return true;
    }
    restoreParts() {
      if(!this.active?.region.endsWith('arm'))return;
      for(const [id,value] of Object.entries(this.active.parts)) {
        const i=this.raw.parts.ids.indexOf(id);if(i>=0)this.raw.parts.opacities[i]=value;
      }
    }
    apply(now) {
      const a=this.active;if(!a)return;
      const elapsed=now-a.start,remaining=a.duration-elapsed;
      const smooth=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x);};
      const weight=Math.min(smooth(elapsed/300),smooth(remaining/500));
      if(remaining<=0){this.restoreParts();this.active=null;return;}
      const side=a.region.startsWith('right')?-1:1;
      const pose={};
      if(a.region==='head') Object.assign(pose,{ParamAngleZ:10,ParamAngleY:-3,ParamMouthForm:.8,ParamEyeLSmile:.7,ParamEyeRSmile:.7});
      else if(a.region.endsWith('cheek')) Object.assign(pose,{ParamAngleX:side*12,ParamAngleZ:-side*7,ParamTere:.75,ParamMouthForm:.6,ParamEyeBallX:side*.3});
      else if(a.region.endsWith('shoulder')) Object.assign(pose,{ParamBodyAngleX:side*7,ParamAngleX:side*16,ParamAngleY:2,ParamEyeBallX:side*.5});
      else if(a.region==='torso') Object.assign(pose,{ParamBodyAngleY:6,ParamBodyUpper:5,ParamAngleY:-9,ParamMouthForm:.65});
      else if(a.region==='chest') Object.assign(pose,{ParamTere:.9,ParamAngleX:16,ParamAngleY:-7,ParamAngleZ:-10,ParamBodyUpper:4,ParamBodyAngleY:3,ParamEyeBallX:.5,ParamMouthForm:.25});
      else if(a.region==='abdomen') Object.assign(pose,{ParamTere:.85,ParamAngleY:-19,ParamAngleZ:5,ParamBodyUpper:8,ParamBodyAngleY:7,ParamEyeBallY:-.65,ParamMouthForm:.2});
      else if(a.region==='upper-thigh') Object.assign(pose,{ParamTere:1,ParamAngleX:-18,ParamAngleY:-10,ParamAngleZ:9,ParamBodyAngleX:-8,ParamBodyAngleZ:5,ParamEyeBallX:-.7,ParamMouthForm:.15});
      else if(a.region.endsWith('arm')) {
        const s=side<0?'L':'R';
        // Hand parameters also deform the visible lowered A arm. Keep both
        // wrists neutral and animate the raised B arm only, independently of idle.
        Object.assign(pose,{ParamArmLA:0,ParamArmRA:0,
          ParamHandAngleL:0,ParamHandAngleR:0,ParamHandChangeR:0,ParamHandDhangeL:0,
          // Hand selectors use anatomical sides, unlike the B arm meshes.
          [side<0?'ParamHandChangeR':'ParamHandDhangeL']:1,
          ['ParamArm'+s+'B']:4.5+Math.sin(elapsed/1000*5)*.35,
          ParamAngleZ:-side*8,ParamMouthForm:.8});
        for(const arm of ['R','L']) for(const variant of ['A','B']) {
          const id=`Part01Arm${arm}${variant}001`,i=this.raw.parts.ids.indexOf(id);
          // Selected arm uses raised B; the other stays in its lowered A pose.
          const target=arm===s?1:0;
          if(i>=0)this.raw.parts.opacities[i]=a.parts[id]+(target-a.parts[id])*weight;
        }
      } else if(a.region.endsWith('leg')) Object.assign(pose,{ParamBodyAngleZ:side*4,ParamBodyAngleX:side*3,ParamAngleY:-12,ParamEyeBallY:-.6,ParamEyeBallX:side*.25});
      else if(a.region.endsWith('foot')) Object.assign(pose,{ParamAngleY:-20,ParamAngleX:side*8,ParamBodyUpper:4,ParamEyeBallY:-.9});
      for(const [id,target] of Object.entries(pose)) {
        const i=this.raw.parameters.ids.indexOf(id);if(i<0)continue;
        this.core.setParameterValueById(id,Math.max(this.raw.parameters.minimumValues[i],Math.min(this.raw.parameters.maximumValues[i],target)),weight);
      }
    }
  }
  const api={BodyInteraction,bodyLabels:labels,triangle};
  if(typeof module!=='undefined')module.exports=api;else Object.assign(root,api);
})(globalThis);
