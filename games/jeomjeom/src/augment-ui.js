import { AUGMENT } from './augments.js';

const TITLES = ['', 'Evolve into a Line', 'Evolve into a Plane', 'Evolve into a Solid'];
/** Space and the mouse are action inputs: a press that was already on its way when the cards opened is not a choice. */
const CONFIRM_GUARD_MS = 350;

function element(tag, text, className) {
  const el = document.createElement(tag);
  el.textContent = text;
  if (className) el.className = className;
  return el;
}

function augmentMark(id) {
  const mark = element('i', AUGMENT[id].mark, 'augment-mark');
  mark.setAttribute('aria-hidden', 'true');
  const icon = document.createElement('img');
  icon.alt = '';
  icon.addEventListener('load', () => mark.replaceChildren(icon), { once: true });
  icon.src = new URL(`../assets/paper/augments/${id}.png`, import.meta.url).href;
  return mark;
}

export class AugmentChoice {
  constructor() {
    this.dialog = document.getElementById('augment-dialog');
    this.cards = document.getElementById('augment-cards');
    this.countdown = document.getElementById('augment-countdown');
    this.hud = document.getElementById('augment-stamps');
    this.active = false;
    document.addEventListener('focusin', event => {
      if (this.active && !this.suspended && !this.dialog.contains(event.target)) this.highlight();
    });
    this.cards.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!this.active || this.suspended || !button) return;
      this.advance(performance.now());
      if (this.active && this.elapsed >= CONFIRM_GUARD_MS) this.confirm(Number(button.dataset.index), 'manual');
    });
  }

  open(offer, onPick) {
    this.reset();
    this.active = true;
    this.offer = offer;
    this.onPick = onPick;
    this.previousFocus = document.activeElement;
    this.index = 1;
    this.elapsed = 0;
    this.limit = 3000;
    this.last = performance.now();
    this.suspended = false;
    document.getElementById('augment-title').textContent = TITLES[offer.stage];
    this.cards.replaceChildren(...offer.ids.map((id, index) => {
      const card = AUGMENT[id];
      const button = element('button', '');
      button.type = 'button';
      button.dataset.index = String(index);
      button.append(augmentMark(id), element('strong', card.name), element('span', card.effect));
      if (card.carry) button.append(element('small', card.carry));
      return button;
    }));
    this.dialog.classList.remove('hidden');
    this.highlight();
    this.displayTime();
  }

  highlight() {
    [...this.cards.children].forEach((button, i) => {
      button.setAttribute('aria-pressed', String(i === this.index));
      button.tabIndex = i === this.index ? 0 : -1;
    });
    this.cards.children[this.index].focus({ preventScroll: true });
  }

  handleKey(code, shift) {
    if (this.suspended) return;
    this.advance(performance.now());
    if (!this.active) return;
    const back = code === 'ArrowLeft' || code === 'KeyA' || (code === 'Tab' && shift);
    if (back || code === 'ArrowRight' || code === 'KeyD' || code === 'Tab') {
      const direction = back ? -1 : 1;
      this.index = (this.index + direction + this.offer.ids.length) % this.offer.ids.length;
      this.limit = 8000;
      this.highlight();
      this.displayTime();
    } else if (code === 'Enter' || code === 'NumpadEnter' || (code === 'Space' && this.elapsed >= CONFIRM_GUARD_MS)) {
      this.confirm(this.index, 'manual');
    }
  }

  displayTime() {
    const seconds = Math.ceil((this.limit - this.elapsed) / 1000);
    const text = `Auto-select in ${seconds}s`;
    if (this.countdown.textContent !== text) this.countdown.textContent = text;
  }

  advance(now) {
    if (!this.active || this.suspended) return;
    this.elapsed = Math.min(this.limit, this.elapsed + Math.max(0, now - this.last));
    this.last = Math.max(this.last, now);
    if (this.elapsed >= this.limit) this.confirm(this.index, 'auto');
    else this.displayTime();
  }

  suspend(value) {
    if (!this.active || this.suspended === value) return;
    const now = performance.now();
    if (value) this.advance(now);
    if (!this.active) return;
    this.suspended = value;
    this.last = now;
    if (!value) this.highlight();
  }

  confirm(index, method) {
    if (!this.active || !this.offer.ids[index]) return;
    const id = this.offer.ids[index];
    const ms = Math.round(this.elapsed);
    const callback = this.onPick;
    this.reset();
    callback(id, method, ms);
  }

  reset() {
    const restoreFocus = this.active && this.previousFocus?.isConnected;
    this.active = false;
    this.dialog.classList.add('hidden');
    if (restoreFocus) this.previousFocus.focus({ preventScroll: true });
    this.previousFocus = null;
    this.onPick = null;
    this.offer = null;
  }

  showStamps(ids, charges, dimension) {
    this.hud.replaceChildren();
    ids.filter(Boolean).forEach(id => {
      const card = AUGMENT[id];
      const spent = charges[id] === 0;
      const stamp = element('span', '', 'augment-stamp');
      stamp.title = card.name + (spent ? ' (spent)' : '');
      stamp.setAttribute('role', 'img');
      stamp.setAttribute('aria-label', stamp.title);
      stamp.append(augmentMark(id));
      stamp.dataset.spent = String(spent);
      stamp.dataset.current = String(card.stage === Number.parseInt(dimension, 10));
      this.hud.append(stamp);
    });
  }
}

export function showAugmentResult(game, fresh) {
  const selected = game.selectedAugments;
  const stamps = document.getElementById('result-augments');
  stamps.replaceChildren(...selected.map(id => {
    const card = AUGMENT[id];
    const badge = element('span', '', 'augment-badge');
    badge.append(augmentMark(id), `${card.name}${fresh.includes(id) ? ' · New discovery' : ''}`);
    return badge;
  }));
  const archive = document.getElementById('augment-archive');
  archive.hidden = !game.augmentsEnabled;
  archive.open = false;
  if (archive.hidden) return;
  const data = game.augmentArchive.data;
  const details = document.getElementById('augment-archive-content');
  const seen = data.seenIds.map(id => AUGMENT[id].name);
  const counts = element('p', `${seen.length}/${Object.keys(AUGMENT).length} augments · ${data.seenLineageKeys.length}/24 lineages`);
  details.replaceChildren(counts);
  if (seen.length) details.append(element('p', seen.join(' · ')));
  if (data.seenLineageKeys.length) details.append(element('p', data.seenLineageKeys.join(' · ')));
  const recent = document.createElement('ol');
  for (const r of data.recentRuns) {
    recent.append(element('li', `#${r.seed} · ${r.success ? 'Clear' : r.reached} · ${r.score} points`));
  }
  details.append(recent);
}
