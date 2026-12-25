'use strict';
/* Sanat: videon otsikon siivous ja haku avoimista lähteistä. Sama logiikka kuin tietokoneversion palvelimessa,
   mutta puhelimen selain kysyy sanat suoraan lähteiltä, joten omaa palvelinta ei tarvita. */

const LRCLIB = 'https://lrclib.net/api/search';
const WIKISOURCES = ['fi.wikisource.org', 'wikisource.org', 'sv.wikisource.org', 'en.wikisource.org'];
const OEMBED = 'https://www.youtube.com/oembed';
const YOUTUBE = 'https://www.googleapis.com/youtube/v3'; // virallinen rajapinta, tarvitsee käyttäjän oman avaimen
const UNISON = 'https://unison.betterlyrics.org';
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta';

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

const CLOCK = '(?:(\\d{1,2})[:.])?(\\d{1,2})[:.]([0-5]\\d)'; // 1:05 tai suomalaisittain 1.05
/** Aika sanoina: 1 minuutti 5 sekuntia. Suomeksi, englanniksi ja ruotsiksi. */
const SPOKEN = (() => {
  const [hour, minute, second] = [['tunti|hour|timme', 'tuntia|hours|timmar'], ['minuutti|minute|minut', 'minuuttia|minutes|minuter'], ['sekunti|second|sekund', 'sekuntia|seconds|sekunder']]
    .map(([one, many]) => `(?:1[ \\u00a0]?(?:${one})|\\d+[ \\u00a0]?(?:${many}))`);
  const joint = ',?[ \\u00a0](?:(?:ja|and|och)[ \\u00a0])?';
  return `(?:${hour}(?:${joint}${minute})?(?:${joint}${second})?|${minute}(?:${joint}${second})?|${second})`;
})();
const TOLD = new RegExp(`${CLOCK}\\s*(${SPOKEN})`, 'gi'), STAMP = new RegExp(`^(\\ue000)?${CLOCK}(?!\\d|[:.,]\\d)\\s*(.*)$`), SPOKEN_ROW = new RegExp(`^${SPOKEN}$`, 'i');
const WHOLE_PAGE = /^\s*(?:skip navigation|ohita navigointi)[ \t\r]*(?:\n|$)/i; // YouTuben sivun ensimmäinen teksti

/** Lukee YouTuben transkription, joka on kopioitu videon sivulta. Kelpaa myös koko sivu. Muista teksteistä tulee tyhjä lista.
 *  Sivulla jokaisen ajan perässä on sama aika ruudunlukijalle, ja kopioituna kaikki ovat kiinni toisissaan: "1:051 minute, 5 secondsRivi".
 *  Suomenkielinen YouTube kirjoittaa ajan pisteellä ja lukee sen itse väärin: "1.051 sekuntiRivi". */
function parseTranscript(text) {
  let told = 0;
  const marked = String(text || '').replace(/\r\n?|\u2028/g, '\n').replace(TOLD, (whole, hours, minutes, seconds, label) => {
    const said = label.match(/\d+/g).map(Number), real = [hours, minutes, seconds].filter(Boolean).map(Number);
    if (String(said.filter(Boolean)) !== String(real.filter(Boolean)) && String(said) !== String(real[0])) return whole;
    told++;
    return `\n\ue000${whole.slice(0, -label.length).trim()}\n`;
  });
  const rows = marked.split('\n').map((row) => row.replace(/[ \t\u00a0\u200b]+/g, ' ').trim());
  // Kun aika on varma, muut sivun ajat ovat jotain muuta, kuten toisten videoiden kestoja.
  const sure = told >= 3 || (told > 0 && told === rows.filter((row) => STAMP.test(row)).length), runs = [[]];
  if (!sure && WHOLE_PAGE.test(marked)) return []; // videon sivu, jolla transkriptio ei ole auki
  for (const row of rows) {
    const match = STAMP.exec(row);
    let run = runs[runs.length - 1];
    if (match && (!sure || match[1])) {
      const at = Number(match[2] || 0) * 3600 + Number(match[3]) * 60 + Number(match[4]);
      if (run.length && at < run[run.length - 1][0]) {
        if (!sure) continue;
        runs.push(run = []);
      }
      run.push([at, match[5] ? [match[5]] : []]);
    } else if (row && run.length && (sure || !SPOKEN_ROW.test(row))) run[run.length - 1][1].push(row);
  }
  const parts = runs.reduce((best, run) => (run.length > best.length ? run : best));
  if (parts.length < (sure ? 1 : 3)) return [];
  if (sure) {
    const before = parts.slice(0, -1);
    for (const [, rows] of before) if (rows.length > 1 && /^\p{L}+ \d+: \S/u.test(rows[rows.length - 1])) rows.pop(); // väliotsikko: Luku 2: Kertosäe
    const counts = before.length ? before.map(([, rows]) => rows.length).sort((a, b) => a - b) : [1];
    parts[parts.length - 1][1].splice(Math.max(1, counts[Math.floor((counts.length - 1) / 2)])); // viimeisen rivin perässä jatkuu muu sivu
  }
  const lines = [];
  let pace = 0.1; // sekuntia merkkiä kohti
  parts.forEach(([at, raw], index) => {
    const rows = raw.map(spokenWords).filter(Boolean);
    if (!rows.length) {
      if (lines.length && lines[lines.length - 1][1]) lines.push([at, '']);
      return;
    }
    // viimeinen rivi jatkaa edellisen tahtia, ja ennen taukoa sanat eivät veny koko väliin
    if (index + 1 < parts.length) pace = Math.min((parts[index + 1][0] - at) / rows.reduce((sum, row) => sum + row.length + 1, 0), 1 / 6);
    let place = 0;
    for (const row of rows) {
      for (const piece of cutRow(row)) {
        lines.push([Math.floor((at + place * pace) * 100 + 0.5) / 100, piece]);
        place += piece.length + 1;
      }
    }
  });
  return lines;
}

/** Rivi ilman tekstityksen omia merkintöjä. Piilotetun kirosanan paikalle jää ***. */
const spokenWords = (row) => row.replace(/\[\s*_+\s*\]/g, ' *** ').replace(/\[[^\]]{0,40}\]|\([^)]{0,40}(?:musi|music|applau|taputu)[^)]{0,20}\)|[♪♫]+|>>/gi, ' ').replace(/\s+/g, ' ').trim();

/** Jakaa pitkän rivin suunnilleen yhtä pitkiksi laulettaviksi riveiksi. */
function cutRow(words, width = 46) {
  const count = Math.ceil(words.length / width), parts = [];
  let last = -1, place = 0;
  for (const word of words.split(' ')) {
    const spot = Math.min(count - 1, Math.floor((place + word.length / 2) * count / words.length));
    if (spot !== last) { parts.push([]); last = spot; }
    parts[parts.length - 1].push(word);
    place += word.length + 1;
  }
  return parts.map((part) => part.join(' '));
}

/** TTML-aika sekunteina: 12.3, 12.3s, 1:02.3 tai 0:01:02.3. */
function ttmlTime(text) {
  const match = /^(?:(?:(\d+):)?(\d+):)?(\d+(?:\.\d+)?)(ms|s|m|h)?$/.exec(String(text || '').trim());
  if (!match) return null;
  const [, hours, minutes, amount, unit] = match;
  return Number(hours || 0) * 3600 + Number(minutes || 0) * 60 + Number(amount) * ({ ms: 0.001, m: 60, h: 3600 }[unit] || 1);
}

function attribute(tag, name) {
  const match = new RegExp(`(?:^|\\s)(?:[\\w-]+:)?${name}=(?:"([^"]*)"|'([^']*)')`).exec(tag);
  return match ? match[1] || match[2] || '' : '';
}

/** Lukee TTML-muotoiset sanat listaksi [sekunti, rivi]. Käännökset ja ääntämisohjeet jäävät pois. */
function parseTtml(text) {
  const lines = [], round = (value) => Math.round(value * 1000) / 1000;
  let last = 0;
  for (const [, tag, inside] of String(text || '').matchAll(/<p\b((?:[^>/]|\/(?!>))*)>([\s\S]*?)<\/p>/g)) {
    let words = '', hidden = 0;
    const roles = [];
    for (const piece of inside.split(/(<[^>]*>)/)) {
      if (!piece.startsWith('<')) words += hidden ? '' : piece;
      else if (piece.startsWith('</')) {
        const role = roles.pop() || '';
        if (role && role !== 'x-bg') hidden--;
        if (role === 'x-bg') words += ' ';
      } else if (!piece.endsWith('/>')) {
        const role = attribute(piece.slice(1, -1), 'role');
        roles.push(role);
        if (role && role !== 'x-bg') hidden++;
        if (role === 'x-bg') words += ' ';
      }
    }
    words = plainText(words).replace(/\s+/g, ' ').trim();
    const at = ttmlTime(attribute(tag, 'begin')) ?? ttmlTime(attribute(inside, 'begin'));
    if (!words || at === null) continue;
    if (last && at - last >= 5) lines.push([round(last), '']); // välisoitto
    lines.push([round(at), words]);
    last = ttmlTime(attribute(tag, 'end')) || 0;
  }
  return lines.sort((a, b) => a[0] - b[0]);
}

/** Jos koko sanasivu on kopioitu, jättää siitä vain sanat. Geniuksessa ne ovat rivien "Kappale Lyrics" ja "Embed" välissä. */
function pagePart(rows) {
  const bottom = rows.findIndex((row) => row.trim() === 'How to Format Lyrics:');
  if (bottom < 0) return rows;
  const first = (list, test) => { const at = list.findIndex((row) => test.test(row.trim())); return at < 0 ? null : at; };
  const end = first(rows.slice(0, bottom), /^\d*\s*Embed$/) ?? bottom, head = first(rows.slice(0, end), /\S Lyrics$/), start = head === null ? 0 : head + 1;
  let from = start;
  rows.slice(0, end).forEach((row, i) => { if (i >= start && i < start + 12 && /\bRead More$/.test(row.trim())) from = i + 1; });
  return rows.slice(from, end);
}

/** Siistii liitetyt sanat: pois väliotsikot ja sivustojen omat tekstit, enintään yksi tyhjä rivi peräkkäin. */
function cleanPlain(text) {
  const out = [], rows = pagePart(String(text || '').split(/\r\n|\r|\n|\u2028/));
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

// Vanhoissa iPhoneissa säännöllinen lauseke ei osaa katsoa taaksepäin, joten sanan alku tunnistetaan edeltävästä merkistä.
const LYRIC_WORD = /(?:^|[^\p{L}\p{N}_])(?:lyrics?|lyriikat|sanat|sanoitus|sanoitukset|letra|paroles|songtext)(?![\p{L}\p{N}_])/iu;
const SMALL_WORDS = ['to', 'of', 'for', 'by', 'the', 'a', 'full', 'song', 'official', 'with', 'in', 'on', 'and', 'ja', 'laulun', 'kappaleen', 'biisin', 'tekstit', 'text', 'video', 'suomeksi', 'english', 'finnish'];
const SECTION = /^[^\p{L}\p{N}]*(?:verse|chorus|post.?chorus|pre.?chorus|bridge|intro|outro|hook|refrain|interlude|säkeistö|kertosäe|kertsi|väliosa|välisoitto|c.?osa)(?![\p{L}\p{N}_])[\s\d:.x×()[\]/-]*$/iu;
const LEAFLET = new RegExp( // kuvauksen muut tekstit: linkit, tekijätiedot, mainokset ja oikeudet
  'https?://|www\\.|(?:^|[^\\p{L}\\p{N}_])[\\p{L}\\p{N}_]+\\.(?:com|fi|net|ly|be|me|gg)(?![\\p{L}\\p{N}_])|@[\\p{L}\\p{N}_]{3}|^[^\\p{L}\\p{N}_]*#[\\p{L}\\p{N}_]|[℗©]|\\((?:c|p)\\)\\s*\\d{4}|all rights reserved|auto-generated by youtube|provided to youtube|'
  + '^[^\\p{L}\\p{N}_]*(?:(?:music |lyric )?video|direct|dir(?![\\p{L}\\p{N}_])|prod|mix|master|record|written|compos|music|lyrics|words|guitar|drums|bass|vocals?|camera|edit|label|publish|management|booking|contact|artist|title|album|track|'
  + 'ohja(?:us|aja)|kuva(?:us|aja)|leikkau|tuotta|tuotanto|sävel|sanat|sanoit|sovitu|miksau|äänity|julkai|levy|keikka|esittä|kappale|laulu|kitara|rummut|basso|'
  + 'instagram|facebook|tiktok|twitter|spotify|snapchat|soundcloud|youtube)[^:]{0,40}:\\s*\\S|'
  + '(?:^|[^\\p{L}\\p{N}_])(?:follow (?:me|us|[\\p{L}\\p{N}_]+) (?:on|at)|subscribe|tilaa kanava|seuraa (?:meitä|minua|mua) (?:[\\p{L}\\p{N}_]+issa|[\\p{L}\\p{N}_]+ssa)|kuuntele spotify|stream now|lisää musiikkia)', 'iu');

/** Poimii laulun sanat videon kuvauksesta. Palauttaa rivit, tai tyhjän, jos kuvauksessa ei selvästi ole sanoja. */
function describedLyrics(text, title = '', artist = '') {
  const rows = String(text || '').replace(/\r/g, '').split('\n').map((row) => row.replace(/\s+/g, ' ').trim());
  const known = new Set([...norm(title).split(' '), ...norm(artist).split(' '), ...SMALL_WORDS]), full = (lines) => lines.filter(Boolean), length = (row) => [...row].length;
  // Otsikko on esimerkiksi "Sanat:" tai "Lyrics - Kappaleen nimi". Rivi "Sanat: Maija Meikäläinen" kertoo tekijän eikä ole otsikko.
  const heading = (row) => length(row) <= 90 && LYRIC_WORD.test(row) && norm(row.replace(/[()[\]]/g, ' ').replace(new RegExp(LYRIC_WORD, 'giu'), ' ')).split(' ').filter(Boolean).every((word) => known.has(word));
  const block = (start) => { // rivit siihen asti, missä kuvaus vaihtuu muuhun tekstiin
    const out = [];
    for (const row of rows.slice(start)) {
      const sung = full(out).length, bare = /^[^\p{L}\p{N}]*$/u.test(row);
      if (row && (LEAFLET.test(row) || (sung >= 4 && (heading(row) || /(?:^|[^\p{L}\p{N}_])(?:translation|käännös|romani[sz]ed)(?![\p{L}\p{N}_])/iu.test(row))))) break;
      if (bare && length(row) >= 3 && sung >= 8) break;
      out.push(bare || SECTION.test(row) ? '' : row);
    }
    return cleanPlain(out.join('\n').replace(/^\n+|\n+$/g, ''));
  };
  const average = (lines) => full(lines).reduce((sum, line) => sum + length(line), 0) / full(lines).length;
  const sungLike = (lines, least) => full(lines).length >= least && average(lines) <= 60 && full(lines).filter((line) => length(line) > 110).length <= full(lines).length * 0.05;
  for (let i = 0; i < rows.length; i++) {
    if (!heading(rows[i])) continue;
    const lines = block(i + 1);
    if (sungLike(lines, 6)) return lines;
  }
  // Ilman otsikkoa kelpaa vain pitkä yhtenäinen jakso lyhyitä rivejä.
  let best = [];
  for (let start = 0; start < rows.length;) {
    const lines = rows[start] && LEAFLET.test(rows[start]) ? [] : block(start);
    if (full(lines).length > full(best).length) best = lines;
    start += Math.max(1, lines.length);
  }
  const lists = full(best).filter((line) => /^[^\p{L}\p{N}_]*\d/u.test(line) || /:| [-–—] |\d{4}/.test(line)).length; // kappaleluettelot ja tekijätiedot
  return sungLike(best, 16) && average(best) <= 48 && lists <= full(best).length * 0.15 ? best : [];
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
async function askJson(url, params, timeout = 12000, headers = {}) {
  for (let attempt = 1; ; attempt++) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), timeout);
    try {
      const answer = await fetch(`${url}?${new URLSearchParams(params)}`, { signal: stop.signal, credentials: 'omit', headers });
      if (answer.ok) return await answer.json();
      if (answer.status === 404) return null;
      const wait = Number(answer.headers.get('Retry-After')) || 1;
      if (attempt > 1 || ![429, 503].includes(answer.status) || wait > 4) throw Object.assign(new Error(`virhe ${answer.status}`), { status: answer.status });
      await pauseFor(wait * 1000);
    } finally { clearTimeout(timer); }
  }
}

const candidate = (source, key, title, artist, more) => ({ source, key: `${source}:${key}`, title, artist, synced: '', lines: [], plain: '', duration: 0, sure: false, score: 0, exact: false, credit: null, fetched: 0, ...more });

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

/** Unison: avoin, yhteisön tekemä sanapalvelu, joka tuntee kappaleen suoraan YouTube-videosta.
 *  Ehtojen mukaan sanojen yhteydessä näytetään palvelun ja sanat lähettäneen nimi linkkeinä. */
async function askUnison(title, artist, duration, videoId, byVideo) {
  let rows = [], near = false;
  if (byVideo) rows = videoId ? [((await askJson(`${UNISON}/lyrics`, { v: videoId })) || {}).data] : [];
  else if (title && artist) {
    const query = { song: withoutFeat(title), artist, limit: 8 };
    for (const wanted of duration ? [{ ...query, duration: Math.round(duration) }, query] : [query]) {
      rows = ((await askJson(`${UNISON}/lyrics/search`, wanted)) || {}).data || [];
      near = 'duration' in wanted;
      if (rows.length) break;
    }
  }
  const found = [], page = (kind, code) => (code ? `${UNISON}/${kind}/${encodeURIComponent(code)}` : UNISON);
  for (const item of rows) {
    if (!item || typeof item.lyrics !== 'string') continue;
    const timed = item.format === 'ttml' ? parseTtml(item.lyrics) : item.format === 'lrc' ? parseLrc(item.lyrics) : [], lines = timed.filter(([, words]) => words).length >= 3 ? timed : [];
    if (!lines.length && (item.format !== 'plain' || cleanPlain(item.lyrics).length < 4)) continue;
    const name = String(item.song || '').slice(0, 200), who = String(item.artist || '').slice(0, 200), sender = item.submitter || {};
    const [nameFit, artistFit] = byVideo ? [1, 1] : fit(name, who, title, artist);
    found.push(candidate('Unison', item.id, name, who, {
      lines, plain: lines.length ? '' : item.lyrics, exact: byVideo, sure: byVideo || (nameFit >= 0.6 && artistFit >= 0.6),
      score: 4 * nameFit + 3 * artistFit + (lines.length ? 4 : 0) + (byVideo ? 10 : near ? 2.5 : 0),
      credit: { text: 'Lyrics from Unison', url: page('song', item.videoId), by: String(sender.displayName || '').slice(0, 60), byUrl: page('curator', sender.keyId) },
    }));
  }
  return found;
}

/** Videon oma kuvaus YouTuben virallisesta rajapinnasta. YouTuben sääntöjen mukaan tekstiä saa säilyttää enintään 30 päivää. */
const DESCRIPTION = 'Videon kuvaus', KEEP = 30 * 86400000;
async function askDescription(title, artist, videoId, key) {
  if (!videoId) return [];
  const answer = await askJson(`${YOUTUBE}/videos`, { part: 'snippet', id: videoId }, 12000, { 'x-goog-api-key': key });
  const [item = {}] = (answer || {}).items || [], lines = describedLyrics((item.snippet || {}).description, title, artist);
  return lines.length ? [candidate(DESCRIPTION, videoId, title, artist, { plain: lines.join('\n'), sure: true, exact: true, score: 7, fetched: Date.now() })] : [];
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

/** Kysyy lähteiltä järjestyksessä. everything: kysy kaikilta, älä pysähdy ensimmäiseen varmaan osumaan. key: käyttäjän YouTube-avain.
 *  Palauttaa löydöt, lähteet, joista haettiin, ja lähteet, jotka eivät vastanneet. */
async function searchLyrics(title, artist, duration = 0, everything = false, videoId = '', key = '') {
  const name = title.trim(), who = artist.trim(), found = [], asked = new Set(), down = new Set();
  const sources = [
    ['Unison', () => askUnison(name, who, duration, videoId, true)], ['LRCLIB', () => askLrclib(name, who, duration)], ['Unison', () => askUnison(name, who, duration, videoId, false)],
    ...(key ? [[DESCRIPTION, () => askDescription(name, who, videoId, key)]] : []), ['Wikiaineisto', () => askWikisource(name)]];
  for (const [source, ask] of sources) {
    let items = [];
    try { items = await ask(); asked.add(source); } catch { down.add(source); }
    found.push(...items.filter((item) => !found.some((other) => other.key === item.key)).sort((a, b) => b.score - a.score));
    if (!everything && items.some((item) => item.sure)) break;
  }
  return { found, down: [...down], asked: [...asked].filter((source) => !down.has(source)) };
}

/* ------------------------------------------------------------ Gemini kirjoittaa puuttuvat sanat */

/** Gemini ei antanut sanoja. lasting: samaa videota ei kannata kysyä itsestään uudelleen. */
class NoWords extends Error { constructor(text, lasting = false) { super(text); this.lasting = lasting; } }

// Jokaisella mallilla on oma ilmainen määränsä. Ensimmäinen nimi osoittaa aina uusimpaan malliin.
const MODELS = ['gemini-flash-latest', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'];
const WISH = (title, artist) => `Write down what is sung or rapped in this video, for a karaoke screen. The video is "${title.replace(/"/g, "'")}"${artist ? ` by ${artist}` : ''}.
- Write in the original language, exactly as performed, slang and dialect included. Do not translate, explain or shorten.
- One line for each sung phrase, the way lyrics are normally divided into lines, at most about 45 characters.
- "time" is the moment when the first word of the line is sung, as MM:SS from the beginning of the video.
- Write every line every time it is sung, also when the chorus repeats.
- If the words are shown in the picture, use them to check the spelling.
- Leave out talk that does not belong to the song, sound effects, section headings and chords.
- If nobody sings, return an empty list.`;
const SHAPE = { type: 'OBJECT', required: ['lines'], properties: { lines: { type: 'ARRAY', items: { type: 'OBJECT', required: ['time', 'text'], properties: { time: { type: 'STRING' }, text: { type: 'STRING' } } } } } };

/** Lähettää pyynnön Googlelle. Virheessä on Googlen oma viesti ja tilanumero, tai tila 0, jos yhteyttä ei ollut. */
async function askGoogle(url, key, body, timeout = 280000) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), timeout);
  try {
    const answer = await fetch(url, { signal: stop.signal, credentials: 'omit', headers: { 'x-goog-api-key': key, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) }).catch(() => { throw Object.assign(new Error('Googleen ei saatu yhteyttä.'), { status: 0 }); });
    const data = await answer.json().catch(() => ({}));
    if (answer.ok) return data;
    const { error } = Array.isArray(data) ? data[0] || {} : data;
    throw Object.assign(new Error((error && error.message) || `virhe ${answer.status}`), { status: answer.status });
  } finally { clearTimeout(timer); }
}

/** Kokeilee avainta. Gemini-avaimen kokeilu ei kuluta ilmaista määrää, ja YouTube-avaimen kokeilu vie yhden yksikön päivän kymmenestätuhannesta. */
async function checkKey(kind, key) {
  if (!/^[\w.-]{20,300}$/.test(key)) throw new Error('Tämä ei näytä avaimelta. Kopioi avain kokonaan.');
  try { await askGoogle(kind === 'gemini' ? `${GEMINI}/models?pageSize=1` : `${YOUTUBE}/videos?part=id&id=M7lc1UVf-VE`, key, null, 20000); } catch (error) {
    if (!error.status) throw new Error('Googleen ei saatu yhteyttä. Tarkista verkko ja yritä uudelleen.');
    if (kind === 'youtube' && error.status === 403 && /has not been used|is disabled|not been configured/i.test(error.message)) throw new Error('Avain on oikea, mutta YouTube Data API v3 ei ole sille päällä. Ota se käyttöön ja kokeile hetken päästä uudelleen.');
    if ([400, 401, 403].includes(error.status) && !/quota/i.test(error.message)) throw new Error(kind === 'gemini' ? 'Google ei hyväksynyt avainta. Kopioi se uudelleen Google AI Studiosta.' : 'Google ei hyväksynyt avainta. Tarkista, että se on YouTube Data API v3:n avain.');
  }
}

/** Gemini kuuntelee YouTube-videon ja kirjoittaa sen sanat aikoineen. Google lukee videon itse linkin perusteella. */
async function writeLyrics(key, videoId, title, artist, duration = 0) {
  const contents = [{ role: 'user', parts: [{ fileData: { fileUri: `https://www.youtube.com/watch?v=${videoId}`, mimeType: 'video/mp4' } }, { text: WISH(title, artist) }] }];
  const plain = { responseMimeType: 'application/json', responseSchema: SHAPE }, light = { ...plain, mediaResolution: 'MEDIA_RESOLUTION_LOW', thinkingConfig: { thinkingLevel: 'low' } };
  let trouble = 'Googlen palvelu ei vastannut.';
  for (const model of MODELS) {
    let settings = light, waited = false;
    for (;;) {
      try { return readWritten(await askGoogle(`${GEMINI}/models/${model}:generateContent`, key, { contents, generationConfig: settings }), duration); } catch (error) {
        const { status, message } = error;
        if (error instanceof NoWords) throw error;
        if (!status) throw new NoWords('Googleen ei saatu yhteyttä.');
        if (status === 401 || ([400, 403].includes(status) && /api.?key|credential|has not been used|is disabled|consumer/i.test(message))) throw new NoWords('Google ei hyväksynyt Gemini-avainta. Tarkista se asetuksista.');
        if (status === 403) throw new NoWords('Google ei pääse tähän videoon. Se voi olla piilotettu, ikärajattu tai rajattu muihin maihin.', true);
        if (status === 400 && settings === light) { settings = plain; continue; } // malli ei tunne jotakin lisäasetusta
        if ([500, 503, 504].includes(status) && !waited) { waited = true; await pauseFor(4000); continue; }
        trouble = status === 429 ? 'Geminin ilmainen määrä on nyt käytetty. Kokeile myöhemmin uudelleen.' : status >= 500 ? 'Googlen palvelu on ruuhkainen. Kokeile hetken päästä uudelleen.' : `Google vastasi: ${message.slice(0, 200)}`;
        break; // seuraava malli
      }
    }
  }
  throw new NoWords(trouble);
}

function readWritten(answer, duration) {
  const [first = {}] = answer.candidates || [];
  if ((answer.promptFeedback || {}).blockReason || ['RECITATION', 'SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII'].includes(first.finishReason)) throw new NoWords('Google ei anna tämän kappaleen sanoja, koska se pitää niitä suojattuina.', true);
  const text = ((first.content || {}).parts || []).filter((part) => !part.thought).map((part) => part.text || '').join(''), { rows, timed } = writtenRows(text, duration);
  if (rows.filter(([, words]) => words).length < 4) throw new NoWords('Gemini ei kuullut videossa laulua.', true);
  return { origin: 'gemini', source: 'Gemini', synced: timed ? rows : null, plain: rows.map(([, words]) => words) };
}

/** Lukee vastauksen rivit ja päättelee, voiko aikoihin luottaa. Kesken jäänyt vastaus luetaan siihen asti kuin se riittää. */
function writtenRows(text, duration) {
  let data = null;
  for (const attempt of [text, `${text.slice(0, text.lastIndexOf('}') + 1)}]}`]) { try { data = JSON.parse(attempt); break; } catch { /* kokeillaan lyhyempää */ } }
  const items = Array.isArray(data) ? data : (data || {}).lines, rows = [];
  let last = 0, wrong = 0;
  for (const item of Array.isArray(items) ? items : []) {
    const words = item && typeof item === 'object' ? String(item.text || '').replace(/\s+/g, ' ').trim().slice(0, 200) : '';
    if (!words || /^(?:\[[^\]]*\]|[♪♫\s]+)$/.test(words) || rows.length >= 700) continue;
    let at = ttmlTime(item.time);
    if (at === null || at < last - 0.5 || (duration && at > duration + 3)) { wrong++; at = last; }
    if (rows.length && at - last > 14) rows.push([Math.round((last + 6) * 100) / 100, '']); // välisoitto
    last = Math.max(last, at);
    rows.push([Math.round(last * 100) / 100, words]);
  }
  const moments = new Set(rows.filter(([, words]) => words).map(([at]) => at)).size;
  return { rows, timed: rows.length > 0 && wrong <= rows.length * 0.12 && moments >= rows.length * 0.4 };
}

/* ------------------------------------------------------------ tallennusmuoto */

/** Hakutulos muodossa, jossa se tallennetaan kappaleelle. */
function lyricsFrom(item, auto, checked) {
  const timed = item.lines.length ? item.lines : item.synced ? parseLrc(item.synced) : [], words = timed.some(([, text]) => text);
  return { origin: 'pool', source: item.source, key: item.key, synced: words ? timed : null, plain: item.plain ? cleanPlain(item.plain) : timed.map(([, text]) => text), duration: item.duration, auto, checked: checked || item.exact,
    ...(item.credit ? { credit: item.credit } : {}), ...(item.fetched ? { fetched: item.fetched } : {}) };
}

/** Käyttäjän liittämä teksti: ajastettu LRC, YouTuben transkriptio tai pelkät sanat. Tyhjästä tulee null. */
function lyricsFromText(text) {
  let timed = parseLrc(text);
  if (!timed.length) timed = parseTranscript(text);
  if (timed.filter(([, words]) => words).length >= 3) return { origin: 'paste', synced: timed, plain: timed.map(([, words]) => words) };
  const plain = WHOLE_PAGE.test(text) ? [] : cleanPlain(text);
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

if (typeof module !== 'undefined') module.exports = { videoIdFrom, cleanTitle, splitTitle, norm, likeness, fit, parseLrc, parseTranscript, cleanPlain, poemFrom, parseTtml, ttmlTime, describedLyrics, writtenRows, lyricsFrom, lyricsFromText, searchLyrics, writeLyrics, checkKey, askVideo, KARAOKE };
