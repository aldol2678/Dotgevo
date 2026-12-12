// Which Fold Studio cue each batch of core events asks for. DOM-free, so the rules below are unit-tested:
//   block    once per batch, however many shots a fold stopped in it
//   reflect  instead of block when gold foil really sent a shot back
//   hanji    only when a fold source really raised the shield
//   wash     once, when a watercolor fold (and so its slow field) appears
//   prism    the second pulse of a hologram fold; airWing and bulwark are first pulses only
//   unfold   a fold that ran its course. A restart or a new window emits nothing, so it stays silent.
export const FOLD_CUES = {
  airWing: 'air-wing.mp3',
  bulwark: 'bulwark.mp3',
  block: 'block.mp3',
  reflect: 'reflect.mp3',
  wash: 'wash.mp3',
  hanji: 'hanji.mp3',
  prism: 'prism.mp3',
  unfold: 'unfold.mp3',
};
const SHIELD_SOURCES = new Set(['hanji', 'butterfly']);

/** True when this `recover` event is voiced by the hanji cue instead of the pickup chime. */
export const shieldCue = (e) => e.type === 'recover' && SHIELD_SOURCES.has(e.by) && e.shield > 0;

export function foldCues(events) {
  const cues = [];
  let blocked = false,
    reflected = false;
  for (const e of events) {
    if (e.type === 'foldBlock') {
      blocked = true;
      reflected ||= !!e.reflect;
    } else if (e.type === 'fold' && e.finish === 'wash') cues.push('wash');
    else if (e.type === 'pulse' && e.echo) cues.push('prism');
    else if (e.type === 'pulse' && e.shape === 'triangle') cues.push('airWing');
    else if (e.type === 'pulse' && e.shape === 'square') cues.push('bulwark');
    else if (e.type === 'unfolded') cues.push('unfold');
    else if (shieldCue(e)) cues.push('hanji');
  }
  if (blocked) cues.push(reflected ? 'reflect' : 'block');
  return [...new Set(cues)];
}
