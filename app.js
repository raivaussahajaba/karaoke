'use strict';
/* Puhelimen karaoke. Kappaleet soivat YouTuben omassa soittimessa, sanat haetaan avoimista lähteistä ja kaikki tallentuu
   puhelimeen. Kuva menee televisioon puhelimen omalla näytönjaolla, ja vaakanäkymä on tehty sitä varten. */

const VERSION = '1.2';
const iPhone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

const S = {
  party: { current: null, queue: [], singers: {} }, song: null, view: 'idle', tab: 'songs', lines: [], mode: 'none',
  time: 0, playing: false, rest: null, auto: false, trouble: '', openRow: null, looking: '', noCaptions: '',
  hunting: '', // mitä käyttäjä lähti etsimään YouTubesta
  hits: null, // sovelluksen oman haun tulokset
  writing: new Set(), // kappaleet, joiden sanoja Gemini kirjoittaa juuri nyt
  refused: new Map(), // kappaleet, joihin Gemini ei antanut sanoja, ja syy
};
const looked = new Map(); // kappaleet, joiden sanoja on jo haettu tällä kerralla: mistä haettiin ja mitkä lähteet eivät vastanneet
let turn = 0;

/* ------------------------------------------------------------ apuvälineet */

const PATHS = { play: 'M8.5 5.8v12.4l10-6.2z', pause: 'M8.8 6v12M15.2 6v12', plus: 'M12 5v14M5 12h14', close: 'M6.5 6.5l11 11M17.5 6.5l-11 11', up: 'M12 19V6M6 11.5 12 5.5l6 6', wide: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5' };
function icon(name) {
  const make = (tag, attrs) => { const node = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v); return node; };
  const svg = make('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  svg.append(make('path', { d: PATHS[name], ...(name === 'pause' ? { 'stroke-width': 4 } : {}) }));
  return svg;
}

let toastTimer;
function toast(text, seconds = 5, actions = []) {
  const box = $('#toast');
  box.replaceChildren(el('span', {}, text), ...actions.map(([name, act]) => el('button', { class: 'btn small', onclick: () => { box.hidden = true; act(); } }, name)));
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, seconds * 1000);
}
const guard = (fn) => async (...args) => { try { return await fn(...args); } catch (error) { toast(error.message, 8); return undefined; } };
function later(fn, wait) { let timer; return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), wait); }; }
const typing = (box) => document.activeElement && document.activeElement.matches('input, textarea') && box.contains(document.activeElement);

/* ------------------------------------------------------------ näkymät */

function go(tab) {
  const next = tab === 'stage' && !S.song ? 'songs' : tab;
  S.tab = next;
  document.body.dataset.tab = next;
  $('#sheet').hidden = next !== 'sheet';
  $('#goStage').setAttribute('aria-current', String(next === 'stage'));
  $('#goSongs').setAttribute('aria-current', String(next === 'songs'));
  if (next === 'stage') { words.measure(); paintSky(lampOf((S.party.current || {}).singer)); }
  wakeHands();
}

/** Ohjeet, asetukset ja kappaleen tiedot aukeavat samaan paikkaan kuin lava ja kappaleet, joten ne eivät koskaan peitä videota. */
function openSheet(title, ...content) {
  if (S.tab !== 'sheet') S.before = S.tab;
  $('#sheet').replaceChildren(el('div', { class: 'heading' }, el('h2', {}, title), el('button', { class: 'btn small', onclick: closeSheet }, 'Valmis')), ...content.flat().filter(Boolean));
  go('sheet');
  $('#sheet').scrollTop = 0;
}
function closeSheet() { go(S.before || 'songs'); refresh(); }

/* ------------------------------------------------------------ laulajat ja jono */

const lampOf = (singer) => (singer && S.party.singers[singer]) || 0;
const saveParty = later(() => remember.set('party', S.party), 200);
function nameSinger(singer) { if (singer && !(singer in S.party.singers)) S.party.singers[singer] = Object.keys(S.party.singers).length % LAMPS.length; }

function singerField(entry, label) {
  return el('input', {
    class: 'singer', value: entry.singer || '', placeholder: 'Kuka laulaa?', list: 'singers', maxlength: 40, autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'done', 'aria-label': label,
    onblur: (event) => {
      const name = event.target.value.trim();
      if (name === (entry.singer || '')) return;
      entry.singer = name;
      nameSinger(name);
      saveParty();
      setTimeout(refresh, 150); // ensin loppuun napautus, joka vei kohdistuksen pois
    },
    onkeydown: (event) => { if (event.key === 'Enter') event.target.blur(); },
  });
}

/** Kappale lavalle, jos lava on vapaa, muuten jonon perään. */
function place(song) {
  const entry = { id: freshId(), song: song.id, singer: '' };
  if (!S.party.current || S.view === 'idle' || S.view === 'done') { goOnStage(entry); go('stage'); return; }
  S.party.queue.push(entry);
  saveParty();
  drawLists();
  drawDesk();
  drawAbout();
  toast(`${song.title} lisättiin jonoon.`);
}

function drawQueue() {
  const list = $('#queue');
  $('#queueBox').hidden = !S.party.queue.length;
  if (typing(list)) return;
  $('#singers').replaceChildren(...Object.keys(S.party.singers).map((name) => el('option', { value: name })));
  list.replaceChildren(...S.party.queue.map((entry, i) => {
    const song = Library.get(entry.song) || { title: 'Poistettu kappale', artist: '' };
    return el('li', { class: 'row', style: { '--c': LAMPS[lampOf(entry.singer)] } },
      el('i', { class: entry.singer ? 'lampdot' : 'lampdot off' }),
      el('div', { class: 'who' }, singerField(entry, `Laulaja kappaleelle ${song.title}`), el('span', { class: 'song' }, song.title, song.artist ? el('span', { class: 'by' }, `, ${song.artist}`) : null)),
      el('button', { class: 'mini', 'aria-label': `Siirrä ${song.title} ylemmäs`, disabled: !i, onclick: () => { S.party.queue.splice(i - 1, 0, S.party.queue.splice(i, 1)[0]); saveParty(); refresh(); } }, icon('up')),
      el('button', { class: 'mini', 'aria-label': `Poista ${song.title} jonosta`, onclick: () => { S.party.queue.splice(i, 1); saveParty(); refresh(); } }, icon('close')));
  }));
}

/* ------------------------------------------------------------ kirjasto */

function drawLibrary() {
  const text = $('#wish').value.trim(), filter = videoIdFrom(text) ? '' : text, rows = Library.list(filter);
  $('#libraryEmpty').textContent = rows.length ? '' : Library.songs.size ? 'Kirjastossa ei ole tällaista kappaletta. Etsi se YouTubesta.' : 'Kirjasto on tyhjä. Jokainen lisätty kappale tallentuu tänne sanoineen.';
  $('#library').replaceChildren(...rows.map((song) => {
    const open = S.openRow === song.id, live = S.song === song && S.view !== 'idle';
    return el('li', {},
      el('div', { class: 'row' },
        el('button', { class: 'pick', 'aria-expanded': String(open), onclick: () => { S.openRow = open ? null : song.id; drawLibrary(); } },
          el('span', { class: 'title' }, song.title), el('span', { class: 'by' }, song.artist || 'Artisti puuttuu')),
        live ? el('span', { class: 'state live' }, 'Lavalla') : song.lyrics.origin === 'none' ? el('span', { class: 'state' }, S.writing.has(song.id) ? 'Sanat tulossa' : 'Ei sanoja') : null,
        el('button', { class: 'mini', 'aria-label': `Lisää ${song.title} jonoon`, onclick: () => place(song) }, icon('plus'))),
      open ? el('div', { class: 'more' },
        el('button', { class: 'btn small lamp', onclick: () => { goOnStage({ id: freshId(), song: song.id, singer: '' }); go('stage'); } }, 'Laula nyt'),
        el('button', { class: 'btn small', onclick: () => openSong(song) }, 'Sanat ja tiedot'),
        removeButton(song)) : null);
  }));
}

function removeButton(song) {
  let sure = false;
  const button = el('button', {
    class: 'btn small quiet', type: 'button', onclick: guard(async () => {
      if (!sure) {
        sure = true;
        button.textContent = 'Poista pysyvästi';
        button.classList.add('danger');
        setTimeout(() => { sure = false; button.textContent = 'Poista'; button.classList.remove('danger'); }, 4000);
        return;
      }
      await Library.remove(song.id);
      S.party.queue = S.party.queue.filter((entry) => entry.song !== song.id);
      if (S.song === song) clearStage(); else saveParty();
      if (S.tab === 'sheet') go('songs');
      refresh();
      toast(`${song.title} poistettiin.`);
    }),
  }, 'Poista');
  return button;
}

const drawLists = () => { drawQueue(); drawLibrary(); };

/* ------------------------------------------------------------ kappaleen lisääminen */

const youTubeSearch = (text) => `https://m.youtube.com/results?search_query=${encodeURIComponent(text)}`;

/** Lisää videon kirjastoon ja joko lavalle tai jonoon. known: nimi ja kanava, jos ne tulivat jo hakutuloksesta. */
async function addVideo(videoId, known = null) {
  let song = Library.byVideo(videoId);
  if (!song) {
    const button = $('#adderButton');
    button.disabled = true;
    try {
      const info = known || await askVideo(videoId), name = info.title ? splitTitle(info.title, info.channel) : { title: 'Nimetön kappale', artist: '' };
      song = {
        id: freshId(), videoId, ...name, lyrics: { origin: KARAOKE.test(info.title) ? 'video' : 'none', synced: null, plain: [] }, // karaokevideossa sanat ovat jo kuvassa
        marks: [], offset: 0, from: null, to: null, duration: 0, created: Date.now(), sung: 0, last: 0,
      };
      await Library.save(song).catch(() => toast('Kappaleen tallennus ei onnistunut. Puhelimen muisti voi olla täynnä.', 8));
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    } finally { button.disabled = false; }
  }
  S.hunting = '';
  $('#wish').value = '';
  $('#wish').blur();
  tuneAdder();
  drawFound();
  place(song);
  findWords(song.id);
}

async function pasteLink() {
  let text = '';
  try { text = await navigator.clipboard.readText(); } catch { throw new Error('Selain ei antanut lukea leikepöytää. Paina kenttää pitkään ja valitse Liitä.'); }
  const id = videoIdFrom(text);
  if (!id) throw new Error('Leikepöydällä ei ole YouTube-linkkiä. Paina YouTubessa Jaa ja sitten Kopioi linkki.');
  await addVideo(id);
}

function tuneAdder() {
  const text = $('#wish').value.trim();
  $('#adderButton').textContent = !text ? 'Liitä linkki' : videoIdFrom(text) ? 'Lisää' : 'Etsi';
  drawLibrary();
}

/** Haku sovelluksessa, jos puhelimeen on tallennettu YouTube-avain. Muuten YouTube avataan ja linkki tuodaan sieltä. */
async function search(text) {
  const wanted = remember.get('karaokeOnly', false) && !/karaoke/i.test(text) ? `${text} karaoke` : text, key = remember.get('key', '');
  S.hits = null;
  if (key) {
    $('#found').replaceChildren(el('p', { class: 'hint' }, 'Etsitään YouTubesta…'));
    try {
      const data = await askJson('https://www.googleapis.com/youtube/v3/search', { part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: 15, q: wanted, key });
      S.hits = (data.items || []).filter((item) => item.id && item.id.videoId).map(({ id, snippet }) => ({ id: id.videoId, title: plainText(snippet.title), channel: plainText(snippet.channelTitle), image: ((snippet.thumbnails || {}).medium || {}).url }));
      S.hunting = '';
      drawFound();
      $('#wish').blur();
      return;
    } catch (error) {
      toast(error.status === 403 ? 'YouTube-haun päivän kiintiö täyttyi tai avain ei kelpaa. Etsitään YouTubessa.' : error.status === 400 ? 'YouTube-avain ei kelpaa. Tarkista se asetuksista.' : 'Haku ei onnistunut. Etsitään YouTubessa.', 8);
    }
  }
  S.hunting = text;
  drawFound();
  window.open(youTubeSearch(wanted), '_blank', 'noopener');
}

function drawFound() {
  const box = $('#found');
  if (S.hits) {
    box.replaceChildren(el('div', { class: 'ask' },
      el('div', { class: 'actions' }, el('b', {}, S.hits.length ? 'Tulokset YouTubesta' : 'YouTubesta ei löytynyt mitään'), el('button', { class: 'btn small quiet', onclick: () => { S.hits = null; drawFound(); } }, 'Sulje')),
      S.hits.map((hit) => el('button', { class: 'hit', onclick: guard(() => addVideo(hit.id, hit)) }, el('img', { src: hit.image, alt: '', loading: 'lazy' }), el('span', {}, el('span', { class: 'title' }, hit.title), el('span', { class: 'by' }, hit.channel))))));
    return;
  }
  if (!S.hunting) { box.replaceChildren(); return; }
  box.replaceChildren(el('div', { class: 'ask' },
    el('p', {}, installed && !iPhone ? 'Avaa kappale YouTubessa, paina Jaa ja valitse Juhon karaoke.' : 'Avaa kappale YouTubessa, paina Jaa ja sitten Kopioi linkki. Palaa sen jälkeen tänne.'),
    el('div', { class: 'actions' },
      el('button', { class: 'btn lamp', onclick: guard(pasteLink) }, 'Liitä linkki'),
      el('button', { class: 'btn quiet', onclick: () => { window.open(youTubeSearch(S.hunting), '_blank', 'noopener'); } }, 'Avaa YouTube'))));
}

/** YouTubesta jaettu tai kopioitu linkki. */
const takeShared = guard(async (text) => {
  const id = videoIdFrom(text);
  if (!id) throw new Error('Jaetussa tekstissä ei ollut YouTube-linkkiä.');
  await addVideo(id);
});

/* ------------------------------------------------------------ lava */

const events = {
  state(playing) {
    S.playing = playing;
    if (playing) {
      clearTimeout(S.skip);
      S.trouble = '';
      keepAwake();
      if (S.view !== 'live' || S.rest) { S.view = 'live'; S.rest = null; refresh(); if (S.tab === 'songs' && !typing($('#songs'))) go('stage'); }
      wakeHands();
    }
    drawDesk();
  },
  end() { finish(); },
  problem(text) {
    S.trouble = text;
    refresh();
    if (!S.auto || !S.party.queue.length || S.playing) return;
    toast(`${S.song.title} ei soi. Jono jatkuu hetken päästä.`, 6);
    clearTimeout(S.skip);
    S.skip = setTimeout(() => { if (!S.playing && S.view === 'ready') nextTurn(); }, 6000);
  },
  trusted() { if (S.view !== 'live') refresh(); },
  silent(why) {
    S.trouble = { muted: 'YouTube mykisti videon. Napauta videon kaiutinkuvaketta.', refused: 'Puhelin odottaa napautusta. Käynnistä video sen omasta painikkeesta.', stuck: 'YouTube ei aloittanut. Käynnistä video sen omasta painikkeesta.' }[why];
    S.rest = null;
    refresh();
  },
  captions(found) {
    if (!S.song || S.mode !== 'video' || S.song.lyrics.origin === 'video') return;
    if (found) { toast(found.automatic ? 'Sanoina on YouTuben automaattinen tekstitys. Siinä voi olla virheitä.' : 'Sanoina on videon oma tekstitys.', 6); return; }
    S.noCaptions = S.song.id;
    refresh();
  },
};

const goOnStage = guard(async (entry, autoplay = false) => {
  const mine = ++turn, song = Library.get(entry.song);
  S.party.queue = S.party.queue.filter((other) => other.id !== entry.id);
  if (!song) { saveParty(); refresh(); return; }
  clearTimeout(S.skip);
  nameSinger(entry.singer);
  S.party.current = entry;
  saveParty();
  Object.assign(S, { song, view: 'ready', rest: null, auto: false, trouble: '', playing: false, time: 0 });
  ticker.reset(0);
  refresh();
  if (song.lyrics.origin === 'none' && !looked.has(song.id)) findWords(song.id);
  try { await player.load(song.videoId, { autoplay, captions: S.mode === 'video' && song.lyrics.origin !== 'video' }); } catch (error) { if (mine === turn) events.problem(error.message); }
});

/** Puhelin sallii äänen vasta, kun video on kerran käynnistetty sen omasta painikkeesta. Sen jälkeen jono etenee itse. */
const start = guard(async () => {
  if (!S.song) return;
  S.trouble = '';
  if (S.view === 'done') { player.seek(0); S.view = 'ready'; }
  if (S.rest) { S.rest = null; refresh(); }
  player.play();
});
function togglePlay() { if (S.playing) player.pause(); else start(); }

function finish() {
  const done = S.party.current;
  S.playing = false;
  if (S.song) { S.song.sung = (S.song.sung || 0) + 1; S.song.last = Date.now(); Library.save(S.song).catch(() => {}); }
  if (S.party.queue.length) { nextTurn(done); return; }
  S.view = 'done';
  keepAwake(false);
  refresh();
}

/** Seuraava kappale lavalle. Se alkaa itsestään lyhyen väliajan jälkeen. */
async function nextTurn(before) {
  const [next] = S.party.queue;
  if (!next) return;
  await goOnStage(next);
  if (S.party.current !== next || S.view !== 'ready') return;
  go('stage');
  const seconds = remember.get('gap', 10);
  S.auto = seconds >= 0 && player.trusted;
  if (!S.auto) return;
  if (!seconds) { start(); return; }
  S.rest = { ends: performance.now() + seconds * 1000, thanks: (before && before.singer) || '' };
  refresh();
}
setInterval(() => {
  if (!S.rest) return;
  const left = (S.rest.ends - performance.now()) / 1000;
  if (left <= 0) { start(); return; }
  const shown = $('#restLeft');
  if (shown) shown.textContent = Math.ceil(left);
}, 200);

function clearStage() {
  turn++;
  player.rest();
  Object.assign(S, { song: null, view: 'idle', lines: [], mode: 'none', playing: false, time: 0, rest: null, trouble: '' });
  S.party.current = null;
  saveParty();
  keepAwake(false);
  go('songs');
  refresh();
}

/* ------------------------------------------------------------ sanat ja niiden kohdistus */

const saveSong = later((song) => { if (Library.get(song.id)) Library.save(song).catch(() => {}); }, 400);
const songLength = () => S.song.duration || player.duration || S.song.lyrics.duration || 210;
const reading = () => S.view === 'live' && S.lines.length > 0;

function rollRange() {
  const length = songLength(), from = S.song.from ?? Math.min(15, length * 0.08);
  return [from, Math.max(from + 15, S.song.to ?? length - Math.min(15, length * 0.07))];
}

function layWords() {
  const { song } = S, { lyrics } = song, count = (lyrics.synced || lyrics.plain || []).length, marks = song.marks.filter(([row]) => row < count);
  if (lyrics.origin === 'video') { S.mode = 'video'; S.lines = []; }
  else if (lyrics.synced) { S.mode = 'synced'; S.lines = Timing.shift(lyrics.synced.map(([time, text]) => [time + (song.offset || 0), text]), marks); }
  else if (lyrics.plain && lyrics.plain.length) { S.mode = Timing.exact(lyrics.plain, marks) ? 'synced' : 'rolling'; S.lines = Timing.spread(lyrics.plain, ...rollRange(), songLength(), marks); }
  else { S.mode = S.looking !== song.id && looked.has(song.id) && S.noCaptions !== song.id ? 'video' : 'none'; S.lines = []; } // YouTuben oma tekstitys, jos videossa on sellainen
  words.set(S.lines, S.mode, lyrics.credit);
  words.render(S.time, 0);
}

function moved() { layWords(); saveSong(S.song); }

/** Sanat puoli sekuntia aiemmin tai myöhemmin. */
function shiftWords(step) {
  if (!S.lines.length) return;
  if (S.song.lyrics.synced) S.song.offset = Math.round(((S.song.offset || 0) + step) * 100) / 100;
  else { const [from, to] = rollRange(); S.song.from = from + step; S.song.to = to + step; }
  S.song.marks = S.song.marks.map(([row, at]) => [row, at + step]);
  moved();
}

/** Laulaja napauttaa riviä, jota lauletaan nyt. Sovellus muistaa kohdan, ja muut rivit asettuvat sen mukaan. */
function pickLine(row) {
  if (S.view !== 'live') return;
  const before = [...S.song.marks], { song } = S;
  song.marks = Timing.mark(song.marks, row, Math.max(0, S.time - 0.15));
  moved();
  toast('Sanat jatkuvat tästä rivistä. Kohta jäi muistiin.', 5, [['Kumoa', () => { song.marks = before; if (S.song === song) moved(); }]]);
}

/** Hakee sanat, kun niitä ei ole, tai tarkistaa kerran osuvamman version, kun videon pituus on selvinnyt. */
async function findWords(id, duration = 0) {
  const song = Library.get(id);
  if (!song || S.looking === id || !(song.lyrics.origin === 'none' || (duration && song.lyrics.auto && !song.lyrics.checked))) return;
  if (song.lyrics.origin === 'none') { S.looking = id; if (S.song === song) refresh(); }
  const { found, down, asked } = await searchLyrics(song.title, song.artist, duration, false, song.videoId, remember.get('key', ''));
  looked.set(id, { down, asked });
  if (S.looking === id) S.looking = '';
  const { lyrics } = song, first = lyrics.origin === 'none', best = found.find((item) => item.sure);
  if (first || (lyrics.auto && !song.marks.length)) { // käyttäjä ei ole ehtinyt valita tai kohdistaa sanoja itse
    if (best) {
      song.lyrics = lyricsFrom(best, true, Boolean(duration));
      if (song.had && song.had !== song.lyrics.plain.join('\n').length) Object.assign(song, { marks: [], offset: 0, from: null, to: null }); // teksti muuttui, joten vanhat kohdistukset eivät päde
      delete song.had;
      if (first && best.title && best.artist) Object.assign(song, { title: best.title.slice(0, 200), artist: best.artist.slice(0, 200) });
    } else if (duration && !first) lyrics.checked = true;
    if (Library.get(id)) await Library.save(song).catch(() => {});
  }
  showWords(song);
  if (song.lyrics.origin === 'none') writeWords(id);
}

/** Sanat vaihtuivat: ne näkyviin lavalle, jos kappale on siellä, ja aina kirjastoon. */
function showWords(song) {
  if (S.song !== song) { drawLists(); return; }
  refresh();
  player.setCaptions(S.mode === 'video' && song.lyrics.origin !== 'video');
}

/** Kun sanoja ei löydy mistään, Gemini kuuntelee videon ja kirjoittaa ne. Kaksi kappaletta kerrallaan. again: käyttäjä pyysi itse. */
const waiting = [];
async function writeWords(id, again = false) {
  const song = Library.get(id), key = remember.get('gemini', '');
  if (!key || !song || S.writing.has(id) || (!again && (song.lyrics.origin !== 'none' || song.refused === song.videoId))) return;
  S.writing.add(id);
  S.refused.delete(id);
  showWords(song);
  while (S.writing.size - waiting.length > 2) await new Promise((go) => { waiting.push(go); });
  const before = song.lyrics;
  try {
    const lyrics = await writeLyrics(key, song.videoId, song.title, song.artist, song.duration);
    if (Library.get(id) && (again ? song.lyrics === before : song.lyrics.origin === 'none')) { // käyttäjä ei ole ehtinyt valita muita sanoja
      Object.assign(song, { lyrics, marks: [], offset: 0, from: null, to: null, refused: '' });
      await Library.save(song).catch(() => {});
      if (S.song === song) toast('Gemini kirjoitti sanat. Niissä voi olla virheitä.', 7);
    }
  } catch (error) {
    S.refused.set(id, error.message);
    if (error.lasting && Library.get(id)) { song.refused = song.videoId; saveSong(song); }
    if (again) toast(error.message, 9);
  }
  S.writing.delete(id);
  if (waiting.length) waiting.shift()();
  showWords(song);
}

/** Kun videon oikea pituus selviää, se tallennetaan ja sanoille haetaan kerran osuvampi versio. */
function noteLength() {
  const { song } = S, length = Math.round(player.duration * 10) / 10;
  if (!song || player.videoId !== song.videoId || length < 5 || Math.abs((song.duration || 0) - length) < 1) return;
  song.duration = length;
  saveSong(song);
  if (S.lines.length && !song.lyrics.synced) layWords();
  findWords(song.id, length);
}

function saveWords(song, lyrics) {
  Object.assign(song, { lyrics, marks: [], offset: 0, from: null, to: null });
  Library.save(song).catch(() => {});
  if (S.song === song) { S.noCaptions = ''; layWords(); player.setCaptions(false); }
  closeSheet();
  toast('Sanat tallentuivat.');
}

/* ------------------------------------------------------------ kappaleen sanat ja tiedot */

/** Kertoo, mistä sanoja haettiin turhaan ja mikä lähde ei vastannut. */
const noWords = ({ asked = [], down = [] } = {}) => ['Sanoja ei löytynyt.', asked.length ? `Haettu: ${asked.join(', ')}.` : '', down.length ? `Ei vastannut: ${down.join(', ')}. Yritä hetken päästä uudelleen.` : ''].filter(Boolean).join(' ');

function openSong(song) {
  const title = el('input', { value: song.title, placeholder: 'Kappaleen nimi', 'aria-label': 'Kappaleen nimi', spellcheck: 'false', autocomplete: 'off' });
  const artist = el('input', { value: song.artist, placeholder: 'Artisti', 'aria-label': 'Artisti', spellcheck: 'false', autocomplete: 'off' });
  const results = el('div', { role: 'status' }), area = el('textarea', { placeholder: 'Liitä sanat tähän', 'aria-label': 'Sanat', spellcheck: 'false' });
  const rename = () => {
    Object.assign(song, { title: title.value.trim().slice(0, 200) || song.title, artist: artist.value.trim().slice(0, 200) });
    saveSong(song);
    drawAbout();
  };
  const look = guard(async (event) => {
    if (event) event.preventDefault();
    rename();
    drawPages();
    results.replaceChildren(el('p', { class: 'hint' }, 'Etsitään sanoja…'));
    const { found, down, asked } = await searchLyrics(song.title, song.artist, song.duration, true, song.videoId, remember.get('key', ''));
    results.replaceChildren(
      ...(found.length ? found.slice(0, 12).map((item) => el('button', { class: 'result', type: 'button', onclick: () => saveWords(song, lyricsFrom(item, false, true)) },
        el('span', { class: 'title' }, item.title), item.artist ? `, ${item.artist}` : '', el('span', { class: 'by', style: { display: 'block' } },
          item.synced ? el('span', { class: 'timed' }, 'Ajastettu') : 'Ei ajastusta', `, ${item.source}${item.duration ? `, ${clock(item.duration)}` : ''}`)))
        : [el('p', { class: 'hint' }, `${noWords({ asked, down })} Tarkista kappaleen nimi ja artisti.`)]),
      found.length && down.length ? el('p', { class: 'hint' }, `Ei vastannut: ${down.join(', ')}.`) : '');
  });
  // Muilta sivuilta sanat tuodaan kopioimalla. Leikepöytää luetaan vain painikkeesta.
  const pages = el('div', { class: 'actions' }), drawPages = () => {
    const text = encodeURIComponent(`${artist.value} ${title.value}`.trim()), page = (href, name) => el('a', { class: 'btn', href, target: '_blank', rel: 'noopener' }, name);
    pages.replaceChildren(page(`https://genius.com/search?q=${text}`, 'Genius'), page(`https://www.google.com/search?q=${text}%20sanat%20lyrics`, 'Google'));
  };
  const keep = (text) => { rename(); const lyrics = lyricsFromText(text); if (!lyrics || lyrics.plain.filter(Boolean).length < 4) return false; saveWords(song, lyrics); return true; };
  const pasteWords = guard(async () => {
    let text = '';
    try { text = await navigator.clipboard.readText(); } catch { area.focus(); throw new Error('Selain ei antanut lukea leikepöytää. Paina kenttää pitkään ja valitse Liitä.'); }
    if (!keep(text)) throw new Error('Leikepöydällä ei ole sanoja. Kopioi ne ensin sivulta.');
  });
  area.addEventListener('paste', () => { if (!area.value.trim()) setTimeout(() => keep(area.value), 0); });
  title.addEventListener('input', drawPages);
  artist.addEventListener('input', drawPages);
  drawPages();
  const gemini = Boolean(remember.get('gemini', ''));
  openSheet('Sanat ja tiedot',
    el('form', { onsubmit: look }, title, artist, el('button', { class: 'btn lamp' }, 'Hae sanat')), results,
    el('h3', {}, 'Sanat muualta'),
    el('p', { class: 'hint' }, 'Avaa sivu, kopioi sanat ja palaa tänne. Jos kopioit YouTuben transkription, myös ajat tulevat mukana.'),
    pages,
    el('div', { class: 'actions' }, el('button', { class: 'btn lamp', onclick: pasteWords }, 'Liitä kopioidut sanat')),
    area,
    el('div', { class: 'actions' },
      el('button', { class: 'btn', onclick: guard(async () => { rename(); const lyrics = lyricsFromText(area.value); if (!lyrics) throw new Error('Kirjoita tai liitä sanat ensin kenttään.'); saveWords(song, lyrics); }) }, 'Tallenna sanat'),
      el('button', { class: 'btn', onclick: () => { rename(); saveWords(song, { origin: 'video', synced: null, plain: [] }); } }, 'Sanat näkyvät videossa')),
    el('h3', {}, 'Gemini kirjoittaa sanat'),
    el('p', { class: 'hint' }, gemini ? 'Gemini kuuntelee videon ja kirjoittaa sanat. Niissä voi olla virheitä.' : 'Gemini voi kuunnella videon ja kirjoittaa sanat. Se tarvitsee oman avaimen, jonka saa ilmaiseksi Googlelta.'),
    el('div', { class: 'actions' }, gemini
      ? el('button', { class: 'btn', onclick: () => { rename(); closeSheet(); writeWords(song.id, true); if (S.song !== song) toast('Gemini kirjoittaa sanat. Tämä kestää hetken.'); } }, 'Pyydä Geminiltä')
      : el('button', { class: 'btn', onclick: () => openSettings('gemini') }, 'Ota Gemini käyttöön')),
    el('h3', {}, 'Kappale'),
    el('div', { class: 'actions' }, el('a', { class: 'btn', href: `https://www.youtube.com/watch?v=${song.videoId}`, target: '_blank', rel: 'noopener' }, 'Avaa YouTubessa'), removeButton(song)));
  if (song.lyrics.origin === 'none') look();
}

/* ------------------------------------------------------------ televisio ja asetukset */

function openTv(phone = iPhone ? 'iphone' : 'android') {
  const steps = {
    android: ['Yhdistä puhelin ja televisio samaan wifi-verkkoon.', 'Pyyhkäise puhelimen yläreunasta alas kaksi kertaa.', 'Valitse Suoratoisto. Samsungissa nimi on Smart View. Jos kuvaketta ei ole, avaa Google Home, valitse televisio ja sieltä näytön striimaus.', 'Valitse televisio.', 'Käännä puhelin vaakaan. Lava täyttää television ruudun.'],
    iphone: ['Yhdistä iPhone ja televisio samaan wifi-verkkoon.', 'Avaa ohjauskeskus: pyyhkäise alas näytön oikeasta yläkulmasta.', 'Valitse Näytön peilaus ja sitten televisio tai Apple TV.', 'Käännä puhelin vaakaan. Suuntalukon pitää olla pois päältä.'],
  }[phone];
  openSheet('Kuva televisioon',
    el('p', {}, 'Televisioon ei tarvitse asentaa mitään. Puhelin jakaa näyttönsä, ja ääni tulee televisiosta.'),
    el('div', { class: 'choice' }, [['android', 'Android'], ['iphone', 'iPhone']].map(([kind, name]) => el('button', { class: `btn small${kind === phone ? ' on' : ''}`, onclick: () => openTv(kind) }, name))),
    el('ol', {}, steps.map((step) => el('li', {}, step))),
    el('p', { class: 'hint' }, phone === 'iphone' ? 'Toimii Apple TV:ssä ja televisioissa, joissa on AirPlay. HDMI-sovitin käy myös.' : 'Toimii televisioissa, joissa on Google Cast tai näytön jakaminen. HDMI-sovitin käy myös, jos puhelin tukee sitä.'),
    document.fullscreenEnabled && !installed ? el('div', { class: 'actions' }, el('button', { class: 'btn', onclick: goFull }, 'Koko ruutu')) : null);
}

const goFull = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => toast('Koko ruutu ei onnistunut.')); };

/** Googlen avain, joka kokeillaan ennen tallennusta. Se on vain tässä puhelimessa ja lähetetään vain Googlelle. */
function keyField(kind, name, saved, done) {
  const field = el('input', { type: 'password', placeholder: name, 'aria-label': name, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' }), box = el('div', { class: 'stack', 'data-place': kind });
  const draw = () => {
    if (remember.get(saved, '')) { box.replaceChildren(el('div', { class: 'actions' }, el('span', { class: 'on' }, 'Käytössä'), el('button', { class: 'btn small quiet', type: 'button', onclick: () => { remember.set(saved, ''); field.value = ''; draw(); toast('Avain poistettiin.'); } }, 'Poista avain'))); return; }
    const button = el('button', { class: 'btn' }, 'Ota käyttöön');
    box.replaceChildren(el('form', { onsubmit: guard(async (event) => {
      event.preventDefault();
      const key = field.value.trim();
      if (!key) { field.focus(); return; }
      button.disabled = true;
      button.textContent = 'Kokeillaan…';
      try { await checkKey(kind, key); } catch (error) { button.disabled = false; button.textContent = 'Ota käyttöön'; throw error; }
      remember.set(saved, key);
      field.value = '';
      draw();
      toast(done);
      if (S.song && S.song.lyrics.origin === 'none') { looked.delete(S.song.id); findWords(S.song.id); }
    }) }, field, button));
  };
  draw();
  return box;
}

/** place: kohta, johon mennään suoraan. */
function openSettings(place = '') {
  const gap = el('select', { 'aria-label': 'Väliaika', onchange: (event) => remember.set('gap', Number(event.target.value)) }, [[0, 'Ei väliaikaa'], [5, '5 sekuntia'], [10, '10 sekuntia'], [20, '20 sekuntia'], [30, '30 sekuntia'], [-1, 'Odota painiketta']].map(([value, name]) => el('option', { value }, name)));
  gap.value = String(remember.get('gap', 10));
  const link = (href, text) => el('a', { href, target: '_blank', rel: 'noopener' }, text);
  const file = el('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: guard(async () => { const [chosen] = file.files; file.value = ''; if (!chosen) return; const added = await Library.unpack(await chosen.text()); drawLists(); toast(`Kirjastoon lisättiin ${added} ${added === 1 ? 'kappale' : 'kappaletta'}.`); }) });
  openSheet('Asetukset',
    el('h3', {}, 'Väliaika kappaleiden välissä'), gap,
    el('h3', {}, 'Haku'),
    el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: remember.get('karaokeOnly', false), onchange: (event) => remember.set('karaokeOnly', event.target.checked) }), 'Etsi ensisijaisesti karaokeversioita'),
    el('h3', {}, 'YouTube-avain'),
    el('p', { class: 'hint' }, 'Avaimen kanssa hakutulokset näkyvät suoraan sovelluksessa, ja sanoja etsitään myös videon kuvauksesta. Avain on ilmainen: ', link('https://console.cloud.google.com/apis/library/youtube.googleapis.com', 'ota YouTube Data API käyttöön'), ' ja ', link('https://console.cloud.google.com/apis/credentials', 'luo avain'), '.'),
    keyField('youtube', 'YouTube-avain', 'key', 'Avain toimii. Kokeile hakua.'),
    el('h3', {}, 'Gemini-avain'),
    el('p', { class: 'hint' }, 'Kun sanoja ei löydy mistään, Gemini kuuntelee videon ja kirjoittaa ne. Niissä voi olla virheitä. ', link('https://aistudio.google.com/apikey', 'Hae ilmainen avain Google AI Studiosta'), '.'),
    keyField('gemini', 'Gemini-avain', 'gemini', 'Avain toimii. Gemini kirjoittaa nyt puuttuvat sanat.'),
    el('p', { class: 'hint' }, 'Avaimet ovat henkilökohtaisia. Ne tallentuvat vain tähän puhelimeen.'),
    el('h3', {}, 'Kirjasto'),
    el('p', { class: 'hint' }, 'Kappaleet ja sanat ovat vain tässä puhelimessa. Voit viedä ne tiedostona toiseen.'),
    el('div', { class: 'actions' }, el('button', { class: 'btn', onclick: guard(giveLibrary) }, 'Vie kirjasto'), el('button', { class: 'btn', onclick: () => file.click() }, 'Tuo kirjasto'), file),
    el('h3', {}, 'Tietoja'),
    el('p', { class: 'hint' }, `Juhon karaoke ${VERSION}. Videot näyttää YouTuben oma soitin, ja siihen pätevät `, link('https://www.youtube.com/t/terms', 'YouTuben käyttöehdot'), ' ja ', link('https://policies.google.com/privacy', 'Googlen tietosuojakäytäntö'), '. Sanat tulevat LRCLIBistä, Unisonista ja Wikiaineistosta.'),
    el('div', { class: 'actions' }, el('button', { class: 'btn quiet', onclick: guard(copyReport) }, 'Kopioi vikatiedot')));
  const spot = place && $(`#sheet [data-place=${place}]`);
  if (spot) spot.scrollIntoView({ block: 'center' });
}

async function giveLibrary() {
  if (!Library.songs.size) throw new Error('Kirjasto on tyhjä.');
  const file = new File([Library.pack()], 'juhon-karaoke-kirjasto.json', { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }).catch(() => {}); return; }
  const url = URL.createObjectURL(file), link = el('a', { href: url, download: file.name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function copyReport() {
  const text = [`Juhon karaoke puhelimessa ${VERSION}`, navigator.userAgent, `näyttö ${innerWidth}×${innerHeight}, ${installed ? 'asennettu' : 'selaimessa'}, tallennus ${Library.db ? 'toimii' : 'EI TOIMI'}, kappaleita ${Library.songs.size}`,
    `näkymä ${S.view}/${S.tab}, sanat ${S.mode}, soi ${S.playing}, lupa ${player.trusted}, vika ${S.trouble || '-'}`, ...player.trace.slice(-30)].join('\n');
  try { await navigator.clipboard.writeText(text); } catch { throw new Error('Kopiointi ei onnistunut.'); }
  toast('Vikatiedot kopioitiin. Liitä ne keskusteluun Claudelle.');
}

/* ------------------------------------------------------------ piirtäminen */

const NOTES = { synced: 'Sanat on ajastettu valmiiksi.', rolling: 'Sanoja ei ole ajastettu, joten ne kulkevat arvion mukaan.' };

/** Mitä sanoista kerrotaan kortissa. Palauttaa tekstin ja linkkien osat. */
function wordsNote() {
  const { song, mode } = S, { lyrics } = song;
  if (S.looking === song.id) return ['Etsitään sanoja…'];
  if (S.writing.has(song.id)) return ['Gemini kuuntelee kappaletta ja kirjoittaa sanat. Tämä kestää hetken.'];
  if (lyrics.origin === 'video') return ['Sanat näkyvät videossa. Käännä puhelin vaakaan, niin video täyttää ruudun.'];
  if (lyrics.origin === 'gemini') return ['Sanat kirjoitti Gemini kuulemansa perusteella, joten niissä voi olla virheitä.', mode === 'rolling' ? ' Ne kulkevat arvion mukaan.' : ''];
  if (lyrics.origin === 'none') return [noWords(looked.get(song.id)), S.refused.has(song.id) ? ` ${S.refused.get(song.id)}` : '', mode === 'video' ? ' Tilalla näkyy YouTuben tekstitys, jos videossa on sellainen.' : ''];
  return [NOTES[mode] || '', ...(lyrics.credit ? [' ', ...creditOf(lyrics.credit), '.'] : [` Lähde: ${lyrics.source || 'itse liitetty'}.`])];
}

function drawCard() {
  const box = $('#card'), { song, view } = S;
  if (!song) { box.replaceChildren(); return; }
  const { singer } = S.party.current || {}, missing = song.lyrics.origin === 'none', note = wordsNote();
  const trouble = S.trouble ? el('div', { class: 'trouble' }, el('p', {}, S.trouble), el('div', { class: 'actions' }, el('button', { class: 'btn small', onclick: () => { $('#wish').value = `${song.artist} ${song.title}`.trim(); tuneAdder(); go('songs'); } }, 'Etsi toinen video'))) : null;
  const wordsButton = el('button', { class: 'btn', onclick: () => openSong(song) }, missing ? 'Lisää sanat' : 'Vaihda sanat');
  const name = singer && view !== 'done' ? [el('p', { class: 'big singerName' }, singer), el('p', { class: 'songName' }, song.title)] : [el('p', { class: 'big' }, song.title)];
  if (view === 'live') { box.replaceChildren(...[...name, el('p', { class: 'lead by' }, song.artist), trouble, el('p', { class: 'hint' }, note), el('div', { class: 'actions' }, wordsButton)].filter(Boolean)); return; }
  if (S.rest) {
    box.replaceChildren(el('p', { class: 'lead' }, S.rest.thanks ? `Kiitos, ${S.rest.thanks}! Seuraavana` : 'Väliaika. Seuraavana'), ...name, el('p', { class: 'lead by' }, song.artist),
      el('p', { class: 'count' }, 'Alkaa ', el('b', { id: 'restLeft' }, String(Math.max(1, Math.ceil((S.rest.ends - performance.now()) / 1000)))), ' sekunnin päästä'),
      el('div', { class: 'actions' }, el('button', { class: 'btn lamp large', onclick: start }, 'Aloita heti'), el('button', { class: 'btn', onclick: () => { S.rest = null; S.auto = false; refresh(); } }, 'Odota')));
    return;
  }
  const byHand = view === 'ready' && !player.trusted;
  box.replaceChildren(...[
    view === 'done' ? el('p', { class: 'lead' }, singer ? `Kiitos, ${singer}!` : 'Kappale on laulettu.') : null, ...name, el('p', { class: 'lead by' }, song.artist), trouble,
    byHand && !trouble ? el('p', { class: 'cue' }, 'Aloita napauttamalla videota') : null,
    el('div', { class: 'actions' }, byHand ? null : el('button', { class: 'btn lamp large', onclick: start }, view === 'done' ? 'Uudelleen' : 'Aloita'), view === 'done' ? el('button', { class: 'btn', onclick: () => go('songs') }, 'Valitse seuraava') : wordsButton),
    el('p', { class: 'hint' }, note)].filter(Boolean));
}

function drawAbout() {
  const box = $('#about'), { song } = S, entry = S.party.current || {}, [next] = S.party.queue, after = next && Library.get(next.song);
  if (!song) { box.replaceChildren(); return; }
  const now = S.view === 'live' ? [entry.singer ? el('p', { class: 'by singing' }, entry.singer) : null, el('p', { class: 'title' }, song.title), el('p', { class: 'by' }, song.artist)] : []; // muulloin samat tiedot ovat isona lavalla
  box.replaceChildren(...[...now,
    after ? el('p', { class: 'after' }, `${S.view === 'live' ? 'Seuraavaksi' : 'Sen jälkeen'} ${next.singer ? `${next.singer}, ` : ''}${after.title}`) : null].filter(Boolean));
}

function drawDesk() {
  const button = $('#play'), kind = S.playing ? 'pause' : 'play';
  if (button.dataset.kind !== kind) { button.dataset.kind = kind; button.replaceChildren(icon(kind)); button.setAttribute('aria-label', S.playing ? 'Keskeytä' : 'Toista'); }
  $('#next').hidden = !S.party.queue.length;
  $('#nudge').hidden = !reading();
}

function refresh() {
  const lamp = lampOf((S.party.current || {}).singer);
  lightStage(lamp);
  document.body.dataset.view = S.view;
  if (S.song) layWords(); else { S.mode = 'none'; words.set([], 'none'); }
  document.body.dataset.mode = S.mode;
  festoon.set({ wanted: S.lines.length || 24, party: S.view !== 'live', lamp });
  document.title = S.song ? `${S.song.title}, Juhon karaoke` : 'Juhon karaoke';
  paintSky(lamp);
  drawCard(); drawAbout(); drawDesk(); drawLists();
}

/** Yötaivas, metsänraja ja järvi. Maisema piirretään kerran eikä liiku, jotta puhelimen teho riittää videoon ja näytönjakoon. */
function paintSky(lamp) {
  const canvas = $('#sky'), w = 240, h = Math.max(90, Math.round((240 * canvas.clientHeight) / (canvas.clientWidth || 1))), look = `${lamp}/${h}`;
  if (!canvas.clientWidth || canvas.dataset.look === look) return;
  canvas.dataset.look = look;
  Object.assign(canvas, { width: w, height: h });
  const c = canvas.getContext('2d'), shore = Math.round(h * 0.8), tint = [1, 3, 5].map((i) => parseInt(LAMPS[lamp].slice(i, i + 2), 16) / 255);
  const tone = (base) => base.map((value, i) => Math.round(value * 0.75 + tint[i] * 64)).join(','), night = c.createLinearGradient(0, 0, 0, shore);
  night.addColorStop(0, '#0b1f28');
  night.addColorStop(1, '#153640');
  c.fillStyle = night;
  c.fillRect(0, 0, w, shore);
  c.globalCompositeOperation = 'lighter';
  for (let k = 0; k < 3; k++) {
    for (let x = 0; x < w; x += 2) {
      const at = x / w, low = shore * (0.84 - 0.16 * k - 0.07 * Math.sin(at * (4 + 2 * k) + 5 + k * 2.3) - 0.04 * Math.sin(at * 11 + k)), tall = shore * (0.24 + 0.1 * Math.sin(at * 7 + k)), ray = 0.55 + 0.45 * Math.sin(at * (60 - 9 * k) + 3 * Math.sin(at * 9 + 4) + 2);
      const fall = c.createLinearGradient(0, low - tall, 0, low);
      fall.addColorStop(0, `rgba(${tone([118, 88, 245])},0)`);
      fall.addColorStop(0.55, `rgba(${tone([90, 150, 200])},${0.05 * ray})`);
      fall.addColorStop(0.93, `rgba(${tone([66, 250, 165])},${0.13 * ray})`);
      fall.addColorStop(1, `rgba(${tone([66, 250, 165])},0)`);
      c.fillStyle = fall;
      c.fillRect(x, low - tall, 2, tall);
    }
  }
  c.globalCompositeOperation = 'source-over';
  c.fillStyle = '#05121a';
  for (let x = 0; x < w; x += 4) {
    const tall = 5 + 9 * Math.abs(Math.sin(x * 12.9898));
    c.beginPath(); c.moveTo(x - 1, shore); c.lineTo(x + 2, shore - tall); c.lineTo(x + 5, shore); c.fill();
  }
  c.save(); c.translate(0, shore * 2); c.scale(1, -1); c.drawImage(canvas, 0, 0, w, shore, 0, 0, w, shore); c.restore();
  c.fillStyle = 'rgba(9, 30, 39, .72)';
  c.fillRect(0, shore, w, h - shore);
}

/** Vaakanäkymässä säätimet väistyvät laulun ajaksi, jotta televisiossa näkyvät vain sanat ja video. */
let handsTimer;
function wakeHands() {
  document.body.classList.remove('rest-hands');
  clearTimeout(handsTimer);
  handsTimer = setTimeout(() => document.body.classList.add('rest-hands'), 4500);
}

/** Näyttö pysyy päällä laulun ja väliajan ajan. */
let lock = null;
async function keepAwake(on = true) {
  if (!on) { if (lock) lock.release().catch(() => {}); lock = null; return; }
  if (!navigator.wakeLock || lock || document.hidden) return;
  try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch { lock = null; }
}

function paintSeek(value) { const bar = $('#seek'); bar.value = value; bar.style.setProperty('--at', `${value / 10}%`); }

let last = 0, slow = 0, seeking = false;
function frame(now) {
  requestAnimationFrame(frame);
  if (!S.song || document.hidden) return;
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  S.time = ticker.read(player.videoId === S.song.videoId ? player.time : 0, S.playing);
  if (S.view === 'live' && S.lines.length) words.render(S.time, dt);
  if (now - slow < 250) return;
  slow = now;
  noteLength();
  const length = songLength();
  if (!seeking) { $('#now').textContent = clock(S.time); paintSeek(Math.round((1000 * S.time) / length)); }
  $('#length').textContent = clock(length);
  if (S.view === 'live') festoon.light(S.lines.length ? S.lines.filter(([at]) => at <= S.time).length / S.lines.length : S.time / length);
}

/* ------------------------------------------------------------ käynnistys */

const words = new Words($('#words'), pickLine), festoon = new Festoon($('#festoon')), ticker = new SmoothClock(), player = new YouTubePlayer($('#screen'), events);

$('#adder').addEventListener('submit', guard(async (event) => {
  event.preventDefault();
  const text = $('#wish').value.trim(), id = videoIdFrom(text);
  if (!text) await pasteLink(); else if (id) await addVideo(id); else await search(text);
}));
$('#wish').addEventListener('input', tuneAdder);
$('#play').addEventListener('click', togglePlay);
$('#next').addEventListener('click', guard(() => nextTurn(S.party.current)));
$('#goStage').addEventListener('click', () => { if (!S.song) toast('Lisää ensin kappale.'); go('stage'); });
$('#goSongs').addEventListener('click', () => go('songs'));
$('#earlier').addEventListener('click', () => shiftWords(-0.5));
$('#later').addEventListener('click', () => shiftWords(0.5));
$('#tvButton').addEventListener('click', () => openTv());
$('#moreButton').addEventListener('click', () => openSettings());
$('#seek').addEventListener('input', (event) => { seeking = true; paintSeek(event.target.value); $('#now').textContent = clock((event.target.value / 1000) * songLength()); });
$('#seek').addEventListener('change', (event) => { seeking = false; const at = (event.target.value / 1000) * songLength(); player.seek(at); ticker.reset(at); });
document.addEventListener('pointerdown', wakeHands, { passive: true });
addEventListener('resize', later(() => { paintSky(lampOf((S.party.current || {}).singer)); words.measure(); wakeHands(); }, 150));

/** Kun käyttäjä palaa YouTubesta, kopioitu linkki otetaan heti, jos selain on jo antanut siihen luvan. */
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (S.playing || S.rest) keepAwake();
  if (S.hunting) setTimeout(async () => {
    try {
      const { state } = await navigator.permissions.query({ name: 'clipboard-read' });
      const id = state === 'granted' ? videoIdFrom(await navigator.clipboard.readText()) : '';
      if (id && S.hunting && !Library.byVideo(id)) await addVideo(id);
    } catch { /* linkki liitetään painikkeesta */ }
  }, 400);
});

// Sovelluksen tekijän kyltti: seitsemän napautusta otsikkoon.
let taps = [];
$('#wordmark').addEventListener('click', () => {
  taps = [...taps.filter((at) => performance.now() - at < 3500), performance.now()];
  if (taps.length < 7) return;
  taps = [];
  const sign = el('div', { class: 'sign', role: 'dialog', onclick: () => sign.remove() }, el('p', {}, 'Tämän sovelluksen vibekoodasi Juho, ei Henkka'));
  document.body.append(sign);
});

addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  $('#install').replaceChildren(el('div', { class: 'ask' }, el('p', {}, 'Asenna sovellus puhelimeen. Silloin voit jakaa kappaleet tänne suoraan YouTubesta, eivätkä selaimen palkit näy televisiossa.'),
    el('div', { class: 'actions' }, el('button', { class: 'btn', onclick: async () => { event.prompt(); await event.userChoice; $('#install').replaceChildren(); } }, 'Asenna'))));
});

(async () => {
  Object.assign(S.party, remember.get('party', {}));
  const safe = await Library.open();
  Library.forgetOld().catch(() => {});
  if (!safe) toast('Selain ei anna tallentaa kappaleita. Sulje yksityinen selaus, niin kirjasto säilyy.', 10);
  if (iPhone && !installed) $('#install').replaceChildren(el('div', { class: 'ask' }, el('p', {}, 'Lisää sovellus Koti-valikkoon: paina Safarissa Jaa ja valitse Lisää Koti-valikkoon. Silloin kirjasto pysyy tallessa, eivätkä selaimen palkit näy televisiossa.')));
  const { current } = S.party, given = new URLSearchParams(location.search), link = [given.get('jaettu'), given.get('linkki')].filter(Boolean).join(' ');
  if (location.search) history.replaceState(null, '', location.pathname);
  S.party.queue = S.party.queue.filter((entry) => Library.get(entry.song));
  if (current && Library.get(current.song)) await goOnStage(current); else { S.party.current = null; refresh(); }
  go('songs');
  requestAnimationFrame(frame);
  if (link) takeShared(link);
  if (!navigator.serviceWorker) return;
  navigator.serviceWorker.addEventListener('message', ({ data }) => { if (data && data.shared) takeShared(data.shared); });
  navigator.serviceWorker.register('sw.js').catch(() => {});
})();
