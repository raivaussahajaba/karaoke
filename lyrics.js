'use strict';
/* Sanat: videon otsikon siivous ja haku avoimista lähteistä. Sama logiikka kuin tietokoneversion palvelimessa,
   mutta puhelimen selain kysyy sanat suoraan lähteiltä, joten omaa palvelinta ei tarvita. */

const LRCLIB = 'https://lrclib.net/api/search';
const WIKISOURCES = ['fi.wikisource.org', 'wikisource.org', 'sv.wikisource.org', 'en.wikisource.org'];
const OEMBED = 'https://www.youtube.com/oembed';

/* ------------------------------------------------------------ linkit ja nimet */

/** YouTube-videon tunnus tekstistä, jossa voi olla muutakin kuin linkki. Tyhjä, jos linkkiä ei ole. */
function videoIdFrom(text) {
  for (const piece of String(text || '').split(/\s+/)) {
    if (!/youtu/i.test(piece)) continue;
    let url;
    try { url = new URL(/\/\//.test(piece) ? piece : `https://${piece}`); } catch { continue; }
    const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
    const parts = url.pathname.split('/').filter(Boolean);
    let id = '';
    if (host === 'youtu.be') [id = ''] = parts;
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      id = ['embed', 'shorts', 'live', 'v'].includes(parts[0]) ? parts[1] : url.searchParams.get('v');
    }
    if (/^[\w-]{11}$/.test(id || '')) return id;
  }
  return '';
}

const KARAOKE = /\b(karaoke\w*|instrumental\w*|instrumentaali\w*|backing track|taustanauha\w*|taustamusiikki\w*|minus ?one|off vocal|ilman laulua)\b/i;
const NOISE = /\b(official|virallinen|music video|musiikkivideo|video ?clip|videoklippi|video|lyrics?|sanat|sanoilla|sanoitus|sanoitukset|audio|hd|hq|4k|uhd|1080p|720p|remaster(ed)?|visuali[sz]er|mv|m\/v|clip|subtitles?|tekstitys|tekstitetty|full song|premiere)\b/i;
const TAIL = /[\s,|+&-]*(?:\b(?:with|w\/|sis\.?)\s+)?(?:\b(?:official|virallinen)\s+)?(?:\b(?:music video|musiikkivideo|lyrics? video|lyrics?|video|audio|sanat|sanoilla|karaoke version|karaokeversio|karaoke|instrumental|hd|hq|4k)\b)\s*$/i;

const plainText = (text) => String(text || '').replace(/&(?:#(\d+)|#x([0-9a-f]+)|(amp|lt|gt|quot|apos|nbsp));/gi, (whole, ten, hex, name) => (
  name ? { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }[name.toLowerCase()] : String.fromCodePoint(ten ? Number(ten) : parseInt(hex, 16))));
const trimEdges = (text) => text.replace(/^[ \-–—|,]+|[ \-–—|,]+$/g, '');

/** Poistaa lainausmerkit vain, jos koko teksti on niiden sisällä. */
function withoutQuotes(text) {
  const match = /^["“”'‘’«»]([^"“”«»]+)["“”'‘’«»]$/.exec(text.trim());
  return match ? match[1].trim() : text.trim();
}

/** Siivoaa videon otsikosta esimerkiksi (Official Video) ja [HD] -merkinnät. */
function cleanTitle(raw) {
  let text = plainText(raw).replace(/\([^()]*\)|\[[^\[\]]*\]|\{[^{}]*\}|【[^】]*】/g, (whole) => {
    const inside = whole.slice(1, -1);
    return NOISE.test(inside) || KARAOKE.test(inside) ? ' ' : whole;
  });
  text = text.split(/\s+(?:\||\/\/|•)\s+/).filter((piece, i) => !i || !(NOISE.test(piece) || KARAOKE.test(piece))).join(' | ');
  for (let i = 0; i < 4; i++) {
    const shorter = text.replace(TAIL, '');
    if (shorter === text || !shorter.trim()) break;
    text = shorter;
  }
  return withoutQuotes(trimEdges(text.replace(/\s+/g, ' ')));
}

/** Jakaa tekstin ensimmäisen erottimen kohdalta. */
function splitOnce(text, mark) {
  const match = mark.exec(text);
  return match ? [text.slice(0, match.index), text.slice(match.index + match[0].length)] : [text];
}

/** Päättelee videon otsikosta ja kanavan nimestä esittäjän ja kappaleen nimen. */
function splitTitle(raw, channelName = '') {
  const channel = plainText(channelName).trim(), topic = /^(.*?)\s+-\s+(Topic|Aihe)$/.exec(channel), title = cleanTitle(raw);
  if (topic) return { artist: topic[1].trim(), title: title.replace(/\s+-\s+.*\b(remaster(ed)?|version|versio|mix|edit)\b.*$/i, '') || title };
  const whole = (parts) => parts.length === 2 && parts.every((part) => part.trim());
  let parts = splitOnce(title, /\s+[-–—~]\s+|\s*[–—]\s*/);
  if (!whole(parts)) {
    const quoted = /^(.+?)\s+["“”'‘’«»](.+?)["“”'‘’«»]\s*(.*)$/.exec(title);
    parts = quoted ? [quoted[1], quoted[2]] : splitOnce(title, /:\s+/);
  }
  if (whole(parts)) return { artist: withoutQuotes(parts[0]), title: withoutQuotes(parts[1]) };
  return { artist: channel.replace(/(\s*VEVO|\s+(Official|Virallinen|Music|Official Channel))$/i, '').trim(), title };
}

/** Vertailumuoto: pienet kirjaimet, ei välimerkkejä, ei feat.-osia eikä sulkeita. */
function norm(text) {
  return String(text || '').normalize('NFKC').toLowerCase().replace(/ß/g, 'ss')
    .replace(/\([^()]*\)|\[[^\[\]]*\]/g, ' ')
    .replace(/\b(feat|ft|featuring)\b\.?.*$/, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** Kuinka monta merkkiä kahdessa tekstissä on samaa samassa järjestyksessä: pisin yhteinen pätkä ja sen molemmat puolet. */
function sameLetters(first, second) {
  const a = [...first], b = [...second], places = new Map();
  b.forEach((c, j) => { if (places.has(c)) places.get(c).push(j); else places.set(c, [j]); });
  let total = 0;
  const left = [[0, a.length, 0, b.length]];
  while (left.length) {
    const [aFrom, aTo, bFrom, bTo] = left.pop();
    let [bestA, bestB, size] = [aFrom, bFrom, 0], runs = new Map();
    for (let i = aFrom; i < aTo; i++) {
      const next = new Map();
      for (const j of places.get(a[i]) || []) {
        if (j < bFrom || j >= bTo) continue;
        const run = (runs.get(j - 1) || 0) + 1;
        next.set(j, run);
        if (run > size) { bestA = i - run + 1; bestB = j - run + 1; size = run; }
      }
      runs = next;
    }
    if (!size) continue;
    total += size;
    left.push([aFrom, bestA, bFrom, bestB], [bestA + size, aTo, bestB + size, bTo]);
  }
  return total;
}

/** Kahden nimen samankaltaisuus 0–1. */
function likeness(one, other) {
  const a = norm(one), b = norm(other);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const letters = [...a].length + [...b].length, ratio = (2 * sameLetters(a, b)) / letters;
  return Math.min([...a].length, [...b].length) >= 4 && (a.includes(b) || b.includes(a)) ? Math.max(ratio, 0.8) : ratio;
}

/** Kuinka hyvin löydetty kappale vastaa haettua. Sallii myös otsikot, joissa järjestys on väärin päin. */
function fit(name, who, title, artist) {
  const straight = [likeness(name, title), artist ? likeness(who, artist) : 0.6];
  const crossed = artist ? [likeness(name, artist), likeness(who, title)] : [0, 0];
  return crossed[0] + crossed[1] > straight[0] + straight[1] ? crossed : straight;
}

const withoutFeat = (title) => String(title || '').replace(/\s*[([]?\b(feat|ft|featuring)\b\.?.*$/i, '').trim() || String(title || '');
const withoutBrackets = (title) => title.replace(/\([^()]*\)|\[[^\[\]]*\]/g, ' ').trim() || title;

/* ------------------------------------------------------------ sanatekstit */

/** Lukee LRC-muotoiset ajastetut sanat listaksi [sekunti, rivi]. */
function parseLrc(text) {
  const offset = /^\[offset:\s*([+-]?\d+)\s*\]/im.exec(text || ''), shift = offset ? -Number(offset[1]) / 1000 : 0;
  const lines = [];
  for (const row of String(text || '').split(/\r\n|\r|\n/)) {
    let raw = row.trim(), match;
    const stamps = [];
    while ((match = /^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/.exec(raw))) {
      stamps.push(Number(match[1]) * 60 + Number(match[2]) + (match[3] ? Number(`0.${match[3]}`) : 0));
      raw = raw.slice(match[0].length).trimStart();
    }
    const words = raw.replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, '').replace(/\s+/g, ' ').trim();
    for (const stamp of stamps) lines.push([Math.round(Math.max(0, stamp + shift) * 1000) / 1000, words]);
  }
  return lines.sort((a, b) => a[0] - b[0]);
}

const SPOKEN = /(?:\d+\s*(?:tuntia?|minuuttia?|minuutti|sekuntia?|sekunti|hours?|minutes?|seconds?)[\s,ja]*)+/i;

/** Lukee YouTuben transkription, jossa rivien edellä on aika muodossa 1:23. Muista teksteistä tulee tyhjä lista. */
function parseTranscript(text) {
  const lines = [];
  let stamps = 0;
  for (const raw of String(text || '').split(/\r\n|\r|\n/)) {
    const row = raw.replace(/[ \t\u00a0\u200b]+/g, ' ').trim(), spoken = SPOKEN.exec(row);
    if (!row || (spoken && spoken[0].length === row.length)) continue;
    const match = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:\s+(.*))?$/.exec(row);
    if (match) {
      const at = Number(match[1] || 0) * 3600 + Number(match[2]) * 60 + Number(match[3]);
      if (lines.length && at < lines[lines.length - 1][0]) continue;
      stamps++;
      lines.push([at, (match[4] || '').replace(SPOKEN, '').trim()]);
    } else if (lines.length) lines[lines.length - 1][1] = `${lines[lines.length - 1][1]} ${row}`.trim();
  }
  if (stamps < 3) return [];
  for (const line of lines) {
    line[1] = line[1].replace(/\[[^\]]{0,40}\]|\([^)]{0,40}(?:musi|music|applau|taputu)[^)]{0,20}\)|[♪♫]+|>>/gi, ' ').replace(/\s+/g, ' ').trim();
  }
  return lines.filter((line, i) => line[1] || (i && lines[i - 1][1]));
}

/** Siistii liitetyt sanat: pois väliotsikot ja sivustojen omat tekstit, enintään yksi tyhjä rivi peräkkäin. */
function cleanPlain(text) {
  const out = [], rows = String(text || '').split(/\r\n|\r|\n|\u2028/);
  rows.forEach((raw, index) => {
    let row = raw.replace(/[ \t\u00a0\u200b]+/g, ' ').trim();
    if (/^\[[^\]]{1,80}\]$/.test(row)) row = '';
    else if (index < 6 && /^\d+\s*Contributors?/i.test(row)) return;
    else if (/^(?:You might also like|See .{1,60} Live|Get tickets as low as .{1,20})$/i.test(row)) return;
    else if (index >= rows.length - 3) row = row.replace(/\d*\s*Embed$/, '').trim();
    if (row || (out.length && out[out.length - 1])) out.push(row);
  });
  while (out.length && !out[out.length - 1]) out.pop();
  return out;
}

/** Poimii säkeet wikitekstistä. Ne ovat joko poem-merkinnän sisällä tai kaksoispisteellä sisennettyinä. */
function poemFrom(wikitext) {
  const blocks = [...wikitext.matchAll(/<poem[^>]*>([\s\S]*?)<\/poem>/gi)].map((match) => match[1]), rows = wikitext.split('\n');
  let text;
  if (blocks.length) text = blocks.join('\n\n');
  else if (rows.filter((row) => /^:+\s*\S/.test(row)).length >= 4) text = rows.filter((row) => row.startsWith(':') || !row.trim()).join('\n');
  else return '';
  text = text.replace(/<ref[^>/]*\/>|<ref[^>]*>[\s\S]*?<\/ref>|<!--[\s\S]*?-->/gi, '');
  for (let i = 0; i < 4; i++) text = text.replace(/\{\{[^{}]*\}\}/g, '');
  text = text.replace(/\[\[(?:[^\[\]|]*\|)?([^\[\]|]*)\]\]/g, '$1').replace(/'{2,}|<[^>]+>|__\w+__/g, '');
  return plainText(text.replace(/^[ \t:*#;=]+|[ \t]*={2,}$/gm, ''));
}

/* ------------------------------------------------------------ verkkohaut */

const pauseFor = (ms) => new Promise((done) => setTimeout(done, ms));

/** Kysyy yhdeltä lähteeltä. Lyhyt ruuhka odotetaan kerran. Palauttaa null, jos mitään ei ole, ja heittää virheen, jos lähde ei vastaa. */
async function askJson(url, params, timeout = 12000) {
  for (let attempt = 1; ; attempt++) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), timeout);
    try {
      const answer = await fetch(`${url}?${new URLSearchParams(params)}`, { signal: stop.signal, credentials: 'omit' });
      if (answer.ok) return await answer.json();
      if (answer.status === 404) return null;
      const wait = Number(answer.headers.get('Retry-After')) || 1;
      if (attempt > 1 || ![429, 503].includes(answer.status) || wait > 4) throw Object.assign(new Error(`virhe ${answer.status}`), { status: answer.status });
      await pauseFor(wait * 1000);
    } finally { clearTimeout(timer); }
  }
}

const candidate = (source, key, title, artist, more) => ({ source, key: `${source}:${key}`, title, artist, synced: '', plain: '', duration: 0, sure: false, score: 0, ...more });

/** LRCLIB: avoin, yhteisön ylläpitämä tietokanta. Haku jatkuu, kunnes varma ajastettu versio löytyy. */
async function askLrclib(title, artist, duration) {
  const plain = withoutFeat(title), bare = withoutBrackets(plain), found = [], seen = new Set(), asked = new Set();
  const tries = title && artist ? [{ track_name: plain, artist_name: artist }, { q: `${artist} ${bare}` }, { track_name: artist, artist_name: plain }] : [];
  tries.push({ track_name: bare || artist });
  for (const query of tries) {
    const same = JSON.stringify(query);
    if (asked.has(same)) continue;
    if (asked.size) await pauseFor(250); // LRCLIB pyytää pitämään pienen tauon hakujen välissä
    asked.add(same);
    const answer = await askJson(LRCLIB, query);
    for (const item of Array.isArray(answer) ? answer : []) {
      const synced = (item && item.syncedLyrics) || '', words = (item && item.plainLyrics) || '';
      if (!item || item.instrumental || seen.has(item.id) || !(synced || words)) continue;
      seen.add(item.id);
      const name = item.trackName || item.name || '', who = item.artistName || '', length = item.duration || 0;
      const [nameFit, artistFit] = fit(name, who, title, artist), off = duration && length ? Math.abs(length - duration) : null;
      found.push(candidate('LRCLIB', item.id, name, who, {
        synced, plain: words, duration: length,
        score: 4 * nameFit + 3 * artistFit + (synced ? 4 : 0) + (off === null ? 0 : Math.max(0, 2.5 - off / 4)),
        sure: (nameFit >= 0.6 && artistFit >= 0.6) || (nameFit >= 0.95 && off !== null && off <= 3),
      }));
    }
    if (found.some((item) => item.sure && item.synced)) break;
  }
  return found;
}

/** Wikiaineisto: vapaat tekstit, kuten kansanlaulut, vanhat joululaulut ja virret. */
async function askWikisource(title) {
  const wanted = norm(withoutFeat(title)), found = [];
  if (wanted.length < 4) return found;
  const phrase = withoutFeat(title).replace(/\([^()]*\)/g, ' ').replace(/["\\]/g, ' ').trim(), short = (page) => page.split('/').pop().replace(/\s*\([^()]*\)$/, '').trim();
  let answered = 0;
  for (const host of WIKISOURCES) {
    const api = `https://${host}/w/api.php`, common = { format: 'json', formatversion: '2', origin: '*' };
    try {
      const data = await askJson(api, { action: 'query', list: 'search', srsearch: `intitle:"${phrase}"`, srnamespace: '0', srlimit: '4', srprop: '', ...common }, 8000);
      answered++;
      const pages = (((data || {}).query || {}).search || []).map((hit) => hit.title || '').filter((page) => likeness(short(page), wanted) >= 0.85).slice(0, 2);
      for (const page of pages) {
        const answer = await askJson(api, { action: 'parse', page, prop: 'wikitext', redirects: '1', ...common }, 8000);
        const plain = poemFrom(((answer || {}).parse || {}).wikitext || '');
        if (plain.split('\n').filter((row) => row.trim()).length < 4) continue;
        const same = norm(short(page)) === wanted;
        // Esittäjää ei voi varmistaa, joten vain täsmälleen sama, monisanainen nimi kelpaa itsestään.
        found.push(candidate('Wikiaineisto', `${host}/${page}`, short(page), '', { plain, score: 5 + (same ? 1 : 0), sure: same && wanted.includes(' ') && wanted.length >= 8 }));
      }
    } catch { continue; }
    if (found.some((item) => item.sure)) break;
  }
  if (!answered) throw new Error('ei vastannut');
  return found;
}

/** Kysyy lähteiltä järjestyksessä. everything: kysy kaikilta, älä pysähdy ensimmäiseen varmaan osumaan. */
async function searchLyrics(title, artist, duration = 0, everything = false) {
  const found = [], down = [];
  for (const [name, ask] of [['LRCLIB', askLrclib], ['Wikiaineisto', askWikisource]]) {
    let items = [];
    try { items = await ask(title.trim(), artist.trim(), duration); } catch { down.push(name); }
    found.push(...items.sort((a, b) => b.score - a.score));
    if (!everything && items.some((item) => item.sure)) break;
  }
  return { found, down };
}

/** Hakutulos muodossa, jossa se tallennetaan kappaleelle. */
function lyricsFrom(item, auto, checked) {
  const timed = item.synced ? parseLrc(item.synced) : [], words = timed.some(([, text]) => text);
  return { origin: 'pool', source: item.source, key: item.key, synced: words ? timed : null, plain: item.plain ? cleanPlain(item.plain) : timed.map(([, text]) => text), duration: item.duration, auto, checked };
}

/** Käyttäjän liittämä teksti: ajastettu LRC, YouTuben transkriptio tai pelkät sanat. Tyhjästä tulee null. */
function lyricsFromText(text) {
  let timed = parseLrc(text);
  if (!timed.length) timed = parseTranscript(text);
  if (timed.filter(([, words]) => words).length >= 3) return { origin: 'paste', synced: timed, plain: timed.map(([, words]) => words) };
  const plain = cleanPlain(text);
  return plain.length ? { origin: 'paste', synced: null, plain } : null;
}

/** Videon nimi ja kanava YouTubelta. Kertoo myös, jos videota ei saa soittaa muualla kuin YouTubessa. */
async function askVideo(videoId) {
  try {
    const data = await askJson(OEMBED, { url: `https://www.youtube.com/watch?v=${videoId}`, format: 'json' }, 10000);
    if (!data) throw Object.assign(new Error('ei löytynyt'), { status: 400 });
    return { title: String(data.title || ''), channel: String(data.author_name || '') };
  } catch (error) {
    if (error.status === 400) throw new Error('Videota ei löytynyt. Tarkista linkki.');
    if (error.status === 401 || error.status === 403) throw new Error('Tämän videon omistaja ei salli soittamista muualla kuin YouTubessa. Valitse toinen video.');
    return { title: '', channel: '' }; // verkko pätkii: kappale lisätään silti, ja nimen voi kirjoittaa itse
  }
}

if (typeof module !== 'undefined') module.exports = { videoIdFrom, cleanTitle, splitTitle, norm, likeness, fit, parseLrc, parseTranscript, cleanPlain, poemFrom, lyricsFrom, lyricsFromText, searchLyrics, askVideo, KARAOKE };
