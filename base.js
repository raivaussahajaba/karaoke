'use strict';
/* Pienet apuvälineet, valoketju, rullaavat sanat ja soittimen kello. Samat osat kuin tietokoneversiossa. */

const $ = (selector, root = document) => root.querySelector(selector);
const LAMPS = ['#ffd05a', '#ff8a76', '#93dd8c', '#84c8ff', '#ffa552', '#f8b3d0'];
const calm = matchMedia('(prefers-reduced-motion: reduce)');

/** Sekoittaa kaksi väriä. share: paljonko ensimmäistä. */
function mix(a, b, share) {
  const part = (hex, i) => parseInt(hex.slice(i, i + 2), 16);
  return `rgb(${[1, 3, 5].map((i) => Math.round(part(a, i) * share + part(b, i) * (1 - share))).join(',')})`;
}

/** Laulajan väri koko sivulle: korostus ja hento valo lavan ylle. */
function lightStage(lamp) {
  const root = document.documentElement.style;
  root.setProperty('--singer', LAMPS[lamp]);
  root.setProperty('--shade', mix(LAMPS[lamp], '#12303a', 0.13));
}

/** Rakentaa elementin. Tekstit menevät aina tekstinä, eivät HTML:nä. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'style') for (const [name, v] of Object.entries(value)) node.style.setProperty(name, v);
    else if (key === 'value') node.value = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...[].concat(...children).filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

const clock = (seconds) => {
  const s = Math.max(0, Math.round(seconds || 0));
  return `${Math.floor(s / 60)}.${String(s % 60).padStart(2, '0')}`;
};

/* ------------------------------------------------------------ valoketju */

/** Lavan yllä roikkuva valoketju. Lamppu syttyy, kun sen kohta sanoista on laulettu. */
class Festoon {
  constructor(root) {
    this.root = root;
    this.share = 0;
    this.party = true;
    this.lamp = 0;
    this.wanted = 24;
    new ResizeObserver(() => this.draw()).observe(root);
  }

  /** wanted: montako kohtaa kappaleessa on. party: kaikki värit palavat (lava vapaana). */
  set({ wanted = 24, party = false, lamp = 0 }) {
    if (wanted === this.wanted && party === this.party && lamp === this.lamp) return;
    Object.assign(this, { wanted, party, lamp });
    this.draw();
  }

  draw() {
    const width = this.root.clientWidth, height = this.root.clientHeight;
    if (!width || !height) return;
    const NS = 'http://www.w3.org/2000/svg';
    const make = (tag, attrs, parent) => {
      const node = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
      if (parent) parent.append(node);
      return node;
    };
    const size = height / 92;
    const count = Math.max(8, Math.min(this.party ? 28 : Math.max(this.wanted, 14), Math.floor(width / (17 * size))));
    const swags = Math.max(2, Math.min(5, Math.round(width / (330 * size))));
    const top = 7 * size, sag = 25 * size, span = width / swags;
    const svg = make('svg', { width, height, viewBox: `0 0 ${width} ${height}`, 'aria-hidden': 'true' });
    const defs = make('defs', {}, svg);
    LAMPS.forEach((color, i) => {
      const glow = make('radialGradient', { id: `glow${i}` }, defs);
      make('stop', { offset: '0', 'stop-color': color, 'stop-opacity': '.85' }, glow);
      make('stop', { offset: '.3', 'stop-color': color, 'stop-opacity': '.32' }, glow);
      make('stop', { offset: '1', 'stop-color': color, 'stop-opacity': '0' }, glow);
    });
    let wire = `M0 ${top}`;
    for (let i = 0; i < swags; i++) wire += ` Q${(i + 0.5) * span} ${top + 2 * sag} ${(i + 1) * span} ${top}`;
    make('path', { d: wire, class: 'wire', 'stroke-width': 2 * size }, svg);
    this.bulbs = [];
    for (let i = 0; i < count; i++) {
      const x = ((i + 0.5) / count) * width, u = (x % span) / span;
      const y = top + sag * 4 * u * (1 - u);
      const lamp = this.party ? i % LAMPS.length : this.lamp;
      const group = make('g', { class: 'bulb', transform: `translate(${x} ${y}) rotate(${(0.5 - u) * -16}) scale(${size})` }, svg);
      group.style.setProperty('--c', LAMPS[lamp]);
      group.style.setProperty('--off', mix(LAMPS[lamp], '#1b3d47', 0.24));
      make('circle', { class: 'glow', cy: 13, r: 34, fill: `url(#glow${lamp})` }, group);
      make('path', { class: 'glass', d: 'M-3 5.5C-3 8-7 9.6-7 14.4A7 7 0 0 0 7 14.4C7 9.6 3 8 3 5.5Z' }, group);
      make('path', { class: 'shine', d: 'M-4 13.4A4.4 4.4 0 0 1-1.6 10.2' }, group);
      make('rect', { class: 'socket', x: -3.6, y: -1.5, width: 7.2, height: 7.6, rx: 1.4 }, group);
      this.bulbs.push(group);
    }
    this.root.replaceChildren(svg);
    this.lit = null;
    this.light(this.share, true);
  }

  /** share: 0–1, kuinka pitkällä kappale on. */
  light(share, force) {
    this.share = share;
    if (!this.bulbs) return;
    const now = this.party ? this.bulbs.length : Math.floor(share * this.bulbs.length + 1e-6);
    if (now === this.lit && !force) return;
    this.lit = now;
    this.bulbs.forEach((bulb, i) => {
      bulb.classList.toggle('lit', this.party || (i <= now && share >= 0));
      bulb.classList.toggle('now', i === now && !this.party && share >= 0);
    });
  }
}

/* ------------------------------------------------------------ sanat */

/** Lähteen ehtojen mukainen maininta: palvelu ja se, joka sanat on sinne tehnyt. */
function creditOf(credit) {
  const link = (url, text) => el('a', { href: url, target: '_blank', rel: 'noopener' }, text);
  return [link(credit.url, credit.text), ...(credit.by ? [', lähettänyt ', link(credit.byUrl, credit.by)] : [])];
}

/** Rullaavat sanat. mode: synced = rivit ajastettu, rolling = tasainen vauhti. */
class Words {
  constructor(root, onPick) {
    this.root = root;
    this.onPick = onPick;
    this.track = el('div', { class: 'track' });
    this.countIn = el('span', { class: 'countin' }, el('i'), el('i'), el('i'));
    root.append(this.track);
    this.lines = [];
    this.nodes = [];
    this.mode = 'none';
    this.y = null;
    new ResizeObserver(() => this.measure()).observe(root);
    document.fonts.ready.then(() => this.measure());
  }

  /** credit: maininta lähteestä viimeisen rivin alle. */
  set(lines, mode, credit = null) {
    const from = credit ? credit.url : '';
    const same = mode === this.mode && from === this.from && lines.length === this.lines.length && lines.every((l, i) => l[1] === this.lines[i][1]);
    this.lines = lines;
    this.mode = mode;
    this.from = from;
    this.key = null;
    if (same) return;
    this.root.dataset.mode = mode;
    this.nodes = lines.map(([, text], i) => el('p', {
      class: text ? 'line' : 'line gap', onclick: this.onPick && text ? () => this.onPick(i) : null,
    }, text));
    this.track.replaceChildren(...this.nodes, ...(credit && lines.length ? [el('p', { class: 'credit' }, creditOf(credit))] : []));
    this.y = null;
    this.measure();
  }

  /** Rivin korkeus ruudulla: 0 yläreuna, 1 alareuna. */
  set anchor(value) { this.place = value; }

  measure() {
    this.height = this.root.clientHeight;
    this.centers = this.nodes.map((node) => node.offsetTop + node.offsetHeight / 2);
    if (this.last !== undefined) { this.y = null; this.render(this.last, 0); }
  }

  /** Piirtää hetken time. Palauttaa kohdan, jossa ollaan (0–1), tai -1 ennen ensimmäistä riviä. */
  render(time, dt) {
    this.last = time;
    const { lines, nodes, centers } = this;
    if (!lines.length || !centers || !centers.length) return -1;
    let index = -1;
    let low = 0, high = lines.length - 1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (lines[mid][0] <= time) { index = mid; low = mid + 1; } else high = mid - 1;
    }
    let focus, target, ahead = -1;
    if (this.mode === 'rolling') {
      const i = Math.max(0, index), next = Math.min(i + 1, lines.length - 1);
      const span = lines[next][0] - lines[i][0];
      const part = index < 0 || span <= 0 ? 0 : Math.min(1, (time - lines[i][0]) / span);
      target = centers[i] + (centers[next] - centers[i]) * part;
      focus = part > 0.5 ? next : i;
    } else {
      focus = Math.max(0, index);
      let next = index + 1;
      while (next < lines.length && !lines[next][1]) next++;
      const wait = next < lines.length ? lines[next][0] - time : Infinity;
      const pause = next < lines.length ? lines[next][0] - (index >= 0 ? lines[index][0] : Math.min(0, lines[next][0] - 6)) : 0;
      if (next < lines.length && (index < 0 || !lines[index][1] || (pause > 7 && wait < 3.2))) focus = next;
      if (wait <= 3 && pause >= 5) ahead = Math.ceil(wait);
      this.next = next;
      target = centers[focus];
    }
    const y = this.height * (this.place || 0.42) - target;
    if (this.y === null || calm.matches || Math.abs(y - this.y) > this.height * 1.5) this.y = y;
    else this.y += (y - this.y) * (1 - Math.exp(-dt * (this.mode === 'rolling' ? 12 : 7)));
    this.track.style.transform = `translate3d(0,${this.y.toFixed(2)}px,0)`;

    const key = `${index}/${focus}/${ahead}`;
    if (key !== this.key) {
      this.key = key;
      nodes.forEach((node, i) => {
        const state = this.mode === 'rolling'
          ? (Math.abs(i - focus) <= 1 ? 'near' : i < focus ? 'past' : 'later')
          : (i === index ? 'now' : i < index ? 'past' : i === this.next ? 'next' : 'later');
        if (node.dataset.at !== state) node.dataset.at = state;
      });
      if (ahead > 0) {
        this.countIn.dataset.left = ahead;
        nodes[this.next].prepend(this.countIn);
      } else this.countIn.remove();
    }
    return index < 0 ? -1 : index / lines.length;
  }
}

/** Tasoittaa soittimen kellon: YouTube kertoo ajan nykäyksittäin. */
class SmoothClock {
  reset(time = 0) { this.raw = time; this.at = this.seen = performance.now(); this.shown = time; }

  read(raw, playing) {
    const now = performance.now();
    if (this.raw === undefined) this.reset(raw);
    if (Math.abs(raw - this.raw) > 0.0005) { this.raw = raw; this.at = now; }
    const guess = playing ? this.raw + Math.min((now - this.at) / 1000, 0.6) : raw;
    const dt = (now - this.seen) / 1000;
    this.seen = now;
    const expected = this.shown + (playing ? dt : 0);
    const off = guess - expected;
    this.shown = Math.abs(off) > 0.35 || !playing ? guess : expected + off * Math.min(1, dt * 4);
    return this.shown;
  }
}
