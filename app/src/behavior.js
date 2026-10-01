// Avatar-owned choreography. Receives presentation state; never controls audio.
(function (root) {
  const aliases = {
    x: ['ParamAngleX', 'PARAM_ANGLE_X'], y: ['ParamAngleY', 'PARAM_ANGLE_Y'], z: ['ParamAngleZ', 'PARAM_ANGLE_Z'],
    body: ['ParamBodyAngleX', 'PARAM_BODY_ANGLE_X'], eyeX: ['ParamEyeBallX', 'PARAM_EYE_BALL_X'],
    eyeY: ['ParamEyeBallY', 'PARAM_EYE_BALL_Y'], smile: ['ParamMouthForm', 'PARAM_MOUTH_FORM']
  };
  class AvatarBehavior {
    constructor(ids) {
      this.ids = Object.fromEntries(Object.entries(aliases).map(([key, names]) => [key, names.find(id => ids.includes(id))]));
      this.state = 'idle'; this.since = 0; this.lastTime = null; this.petUntil = 0; this.gestureUntil = 0;
      this.lastTouch = -Infinity; this.values = {}; this.weight = 0; this.energy = 0;
    }
    touch(kind, now) {
      if (now - this.lastTouch < 800) return false;
      this.lastTouch = now;
      if (kind === 'head') this.petUntil = now + 2800;
      else {this.petUntil = 0; this.gestureUntil = now + 4000;}
      return true;
    }
    sample(state, mouth, now) {
      const dt = this.lastTime === null ? 1 / 30 : Math.min(.1, Math.max(0, (now - this.lastTime) / 1000));
      this.lastTime = now;
      if (state !== this.state) {this.state = state; this.since = now;}
      const t = (now - this.since) / 1000;
      const blend = 1 - Math.exp(-dt * 6);
      this.energy += ((state === 'speaking' ? mouth : 0) - this.energy) * blend;
      let target = {x: 0, y: 0, z: 0, body: 0, eyeX: 0, eyeY: 0, smile: 0};
      if (state === 'listening') {
        const phase = (t + 1) % 5.2;
        target.y = phase < 1.15 ? -7 * Math.sin(phase / 1.15 * Math.PI) ** 2 : 0;
        target.z = 2 + Math.sin(t * .7) * 1.2;
        target.body = Math.sin(t * .6) * 1.2;
      } else if (state === 'thinking') {
        target = {...target, x: 6 + Math.sin(t * .6) * 2, y: 3, z: -7, eyeX: .35, eyeY: .22, body: -2};
      } else if (state === 'speaking') {
        const strength = this.energy;
        target.x = Math.sin(t * 1.7) * 5 * strength;
        target.y = Math.sin(t * 3.1) * 4 * strength;
        target.z = Math.sin(t * 1.15) * 3 * strength;
        target.body = Math.sin(t * 1.1) * 3 * strength;
      }
      const pet = now < this.petUntil;
      if (pet) {target.z = 9; target.y = -3; target.smile = .65;}
      // Yield to a user-triggered authored motion; return smoothly afterwards.
      const desiredWeight = pet ? 1 : (now < this.gestureUntil || state === 'idle' ? 0 : 1);
      this.weight += (desiredWeight - this.weight) * blend;
      for (const key of Object.keys(target)) this.values[key] = (this.values[key] || 0) + (target[key] - (this.values[key] || 0)) * blend;
      return {values: {...this.values}, weight: this.weight, pet};
    }
    apply(core, state, mouth, now) {
      const pose = this.sample(state, mouth, now);
      for (const [key, id] of Object.entries(this.ids)) {
        if (!id) continue;
        const weight = key === 'smile' ? (pose.pet ? pose.weight : 0) : pose.weight;
        if (weight > .001) core.setParameterValueById(id, pose.values[key], weight);
      }
      return pose;
    }
  }
  if (typeof module !== 'undefined') module.exports = {AvatarBehavior};
  else root.AvatarBehavior = AvatarBehavior;
})(globalThis);
