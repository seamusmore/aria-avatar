const {SpeechEventsAdapter} = require('./speech-events.cjs');
// Retained only for standalone renderer fixtures and third-party implementations
// of Aria's internal model-event contract. Production defaults to speech-events.
class AvatarEventsAdapter {
  constructor() { this.reset(); }
  reset() { this.ready = false; }
  subscription() { return null; }
  accept(event) {
    if (event?.type === 'hello' && event.v === 1 && event.seq === 0 && typeof event.session === 'string' && event.session) this.ready = true;
    return [event];
  }
}
function createAdapter(name) {
  if (name === 'speech-events') return new SpeechEventsAdapter();
  if (name === 'avatar-events') return new AvatarEventsAdapter();
  throw new Error(`Unknown source adapter: ${name}`);
}
module.exports = {createAdapter};
