// GDD v2.0 §8.2: the rules every on-screen word follows.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { COPY, GUIDE_MAX, KEYS, allCopy } from '../src/v2/copy.js';
import { KINDS, WINDOW_ORDER, WINDOWS } from '../src/v2/windows.js';

const src = (name) => readFileSync(new URL(`../src/v2/${name}`, import.meta.url), 'utf8');
const all = allCopy();
// The filler typed in TXT.EXE is scenery, not instruction: the wording rules below do not apply to it.
const said = all.filter(([path]) => !path.startsWith('COPY.lines'));

test('every string is there, and English', () => {
  assert.ok(all.length > 80, `only ${all.length} strings found`);
  for (const [path, text] of all) {
    assert.ok(text.length > 0, `${path} is empty`);
    assert.match(text, /^[\x20-\x7E×→·—–⇑]+$/, `${path}: "${text}"`);
  }
});

test('one verb for the action: loop', () => {
  for (const [path, text] of said) {
    assert.doesNotMatch(text, /\b(lasso|circle|encircle|enclose|surround|catch|capture|draw)\b/i, `${path}: "${text}"`);
  }
  for (const [path, text] of allCopy(COPY.guide.ui, 'COPY.guide.ui')) assert.match(text, /^loop it: /, path);
});

test(`what is said on the canvas while moving fits in ${GUIDE_MAX} characters`, () => {
  const guides = allCopy(COPY.guide, 'COPY.guide');
  assert.ok(guides.length >= 11);
  for (const [path, text] of guides) assert.ok(text.length <= GUIDE_MAX, `${path} is ${text.length}: "${text}"`);
});

test('only keys the game listens to are named, and it listens to no others', () => {
  for (const [path, text] of said) {
    assert.doesNotMatch(text, /\b(ctrl|cmd|alt|shift|tab|mouse|drag)\b/i, `${path}: "${text}"`);
  }
  const codes = new Set(src('main.js').match(/\b(Key[A-Z]|Arrow(Up|Down|Left|Right)|Space|Escape|Enter|Tab|Shift(Left|Right)|Digit\d)\b/g));
  assert.deepEqual([...codes].sort(), [
    'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'Digit1', 'Digit2', 'Digit3', 'Enter', 'Escape', 'KeyA', 'KeyD', 'KeyM', 'KeyP', 'KeyR', 'KeyS', 'KeyW', 'Space',
  ]);
  assert.deepEqual(KEYS, { move: 'WASD', moveAlt: 'arrow keys', dash: 'Space', restart: 'R', retry: 'Enter', mute: 'M', pause: 'P', pauseAlt: 'Esc', level: '1 / 2 / 3' });
  assert.ok(COPY.difficulty.pick.includes(KEYS.level), 'the title names the keys that choose a difficulty');
  const title = [...COPY.title.controls, COPY.title.start, COPY.title.keys].join(' ');
  for (const key of [KEYS.move, KEYS.moveAlt, KEYS.dash, KEYS.mute, KEYS.pause]) assert.ok(title.includes(key), `the title never names ${key}`);
  assert.ok(COPY.result.restart.includes(KEYS.restart));
  assert.ok(COPY.pause.resume.includes(KEYS.pause) && COPY.pause.resume.includes(KEYS.pauseAlt));
});

test('the renderer writes nothing of its own: every word comes from copy.js', () => {
  const render = src('render.js');
  // a quoted word of two or more letters handed straight to a text call
  assert.doesNotMatch(render, /(fillText|strokeText|floatText)\(\s*['"`][^'"`$]*[A-Za-z]{2}/);
  assert.doesNotMatch(render, /text:\s*['"`][^'"`$]*[A-Za-z]{2}/);
  assert.doesNotMatch(src('windows.js'), /g\.weapon\(\s*['"`]/);
});

test('every window and every UI object has its words', () => {
  for (const name of WINDOW_ORDER) {
    const w = WINDOWS[name];
    for (const k of ['title', 'dimension', 'hint']) assert.equal(typeof w[k], 'string', `${name}.${k}`);
    assert.equal(typeof w.exitLabel, w.exitKind ? 'string' : 'object', `${name}.exitLabel`);
    assert.ok(Array.isArray(COPY.menus[name]) && COPY.menus[name].length >= 4, `${name} menu`);
    assert.equal(typeof COPY.result.tips[name], 'string', `${name} tip`);
  }
  for (const [kind, K] of Object.entries(KINDS)) {
    if (!K.ui) continue;
    assert.equal(typeof COPY.guide.ui[kind], 'string', `${kind} has no hint`);
    if (!K.exit) assert.equal(typeof COPY.weapon[kind], 'string', `${kind} has no name`);
  }
  assert.deepEqual(Object.keys(COPY.guide.ui).filter(k => !KINDS[k]?.ui), [], 'a hint for something that is not a UI object');
  assert.deepEqual(Object.keys(COPY.hud.buffs).sort(), ['eraser', 'eye', 'freeze']);
});
