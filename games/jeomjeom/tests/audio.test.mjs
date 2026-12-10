import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AudioSystem } from '../src/audio.js';

const GAME_ROOT = fileURLToPath(new URL('../', import.meta.url));
const LAND = 'sponsors/elevenlabs/sfx/sfx-13-land.mp3';

/** Stands in for the browser's Audio element and records what was asked of it. */
function installFakeAudio(t) {
  const made = [];
  class FakeAudio {
    constructor(src = '') {
      this.src = src;
      this.volume = 1;
      this.playbackRate = 1;
      this.plays = 0;
      this.paused = true;
      made.push(this);
    }
    addEventListener() {}
    load() {}
    pause() {
      this.paused = true;
    }
    play() {
      this.plays += 1;
      this.paused = false;
      return Promise.resolve();
    }
  }
  const before = globalThis.Audio;
  globalThis.Audio = FakeAudio;
  t.after(() => {
    if (before === undefined) delete globalThis.Audio;
    else globalThis.Audio = before;
  });
  return made;
}

function makeAudio(t) {
  const made = installFakeAudio(t);
  const audio = new AudioSystem();
  const preloaded = made.map((el) => el.src);
  made.length = 0;
  let rollBeats = 0;
  audio.playRollBeat = () => { rollBeats += 1; };
  return { audio, made, preloaded, rollBeats: () => rollBeats };
}

test('every bundled sound the game preloads is in the repository', (t) => {
  const { preloaded } = makeAudio(t);
  assert.equal(preloaded.length, 19, '15 sound effects and 4 narration lines');
  assert.equal(new Set(preloaded).size, preloaded.length, 'no file is listed twice');
  for (const path of preloaded) {
    assert.ok(existsSync(GAME_ROOT + path), `${path} is missing from the bundle`);
  }
  assert.ok(preloaded.includes(LAND));
});

test('an ink blast plays the recorded clip', (t) => {
  const { audio, made } = makeAudio(t);
  audio.playBlast();

  assert.equal(made.length, 1);
  assert.equal(made[0].src, 'sponsors/elevenlabs/sfx/sfx-14-blast.mp3');
  assert.equal(made[0].volume, 0.9);
  assert.equal(made[0].plays, 1);
});

test('a window tear plays the recorded clip', (t) => {
  const { audio, made } = makeAudio(t);
  audio.playTear();

  assert.equal(made.length, 1);
  assert.equal(made[0].src, 'sponsors/elevenlabs/sfx/sfx-15-tear.mp3');
  assert.equal(made[0].volume, 0.85);
  assert.equal(made[0].plays, 1);
});

test('a blast and a tear fall back to synth tones when the clips failed to load', (t) => {
  const { audio, made } = makeAudio(t);
  let tones = 0;
  audio._tone = () => { tones += 1; };
  audio._mp3Ok.blast = false;
  audio._mp3Ok.tear = false;
  audio.playBlast();
  audio.playTear();

  assert.equal(made.length, 0);
  assert.equal(tones, 4, 'boom + chime for the blast, rip + warm tone for the tear');
});

test('a landing plays the recorded clip, quieter than the other effects', (t) => {
  const { audio, made, rollBeats } = makeAudio(t);
  audio.playLand();

  assert.equal(made.length, 1);
  assert.equal(made[0].src, LAND);
  assert.equal(made[0].volume, 0.5);
  assert.equal(made[0].plays, 1);
  assert.equal(rollBeats(), 0, 'the tone is only the fallback');
});

test('a landing falls back to the tone when the clip failed to load', (t) => {
  const { audio, made, rollBeats } = makeAudio(t);
  audio._mp3Ok.land = false;
  audio.playLand();

  assert.equal(made.length, 0);
  assert.equal(rollBeats(), 1);
});

test('a landing falls back to the tone when the clip cannot start', async (t) => {
  const { audio, made, rollBeats } = makeAudio(t);
  globalThis.Audio.prototype.play = function play() {
    this.plays += 1;
    return Promise.reject(new Error('not found'));
  };
  audio.playLand();
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(made.length, 1);
  assert.equal(rollBeats(), 1);
  assert.equal(audio._mp3Ok.land, false, 'the clip is not tried again');
});

test('a muted landing is silent', (t) => {
  const { audio, made, rollBeats } = makeAudio(t);
  audio.setMuted(true);
  audio.playLand();

  assert.equal(made.length, 0);
  assert.equal(rollBeats(), 0);
});

test('a pause holds the line being spoken and resume lets it finish', (t) => {
  const { audio, made } = makeAudio(t);
  audio.playNarration('n3');
  audio.playLand();
  const [line, land] = made;

  audio.setPaused(true);
  assert.equal(line.paused, true);
  assert.equal(land.paused, true);

  audio.setPaused(false);
  assert.equal(line.paused, false);
  assert.equal(line.plays, 2, 'the same clip carries on; it is not started over');
  assert.equal(land.paused, false);
});

test('a restart from the pause menu drops the old run\'s sounds', (t) => {
  const { audio, made } = makeAudio(t);
  audio.playNarration('n3');
  audio.setPaused(true);
  audio.setPaused(false, { resume: false });

  assert.equal(made[0].paused, true);
  assert.equal(made[0].plays, 1);
  assert.equal(audio._activeClips.size, 0);
  assert.equal(audio._narrClip, null);
});

test('resume does not restart a line that mute had already stopped', (t) => {
  const { audio, made } = makeAudio(t);
  audio.playNarration('n1');
  audio.setMuted(true);
  audio.setMuted(false);
  audio.setPaused(true);
  audio.setPaused(false);

  assert.equal(made[0].paused, true);
  assert.equal(made[0].plays, 1);
});

test('sounds held by a pause stay silent if the game is muted before resuming', (t) => {
  const { audio, made } = makeAudio(t);
  audio.playLand();
  audio.setPaused(true);
  audio.setMuted(true);
  audio.setPaused(false);

  assert.equal(made[0].paused, true);
  assert.equal(audio._activeClips.size, 0);
});
