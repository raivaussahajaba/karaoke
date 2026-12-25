'use strict';
/* Kirjasto puhelimen omassa muistissa. Kappaleet sanoineen ovat selaimen tietokannassa, jono ja asetukset sen pienessä muistissa. */

const remember = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(`karaoke.${key}`)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(`karaoke.${key}`, JSON.stringify(value)); } catch { /* yksityinen selaus: asetus unohtuu */ } },
};

const freshId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (byte) => byte.toString(16).padStart(2, '0')).join('');

const Library = {
  songs: new Map(),
  db: null,

  /** Lukee kaikki kappaleet muistiin. Palauttaa false, jos selain ei anna tallentaa. */
  async open() {
    try {
      this.db = await new Promise((done, fail) => {
        const ask = indexedDB.open('juhon-karaoke', 1);
        ask.onupgradeneeded = () => ask.result.createObjectStore('songs', { keyPath: 'id' });
        ask.onsuccess = () => done(ask.result);
        ask.onerror = ask.onblocked = () => fail(ask.error);
      });
      const all = await this.deal('readonly', (store) => store.getAll());
      for (const song of all) this.songs.set(song.id, song);
      return true;
    } catch { this.db = null; return false; }
  },

  deal(mode, action) {
    return new Promise((done, fail) => {
      const work = this.db.transaction('songs', mode), ask = action(work.objectStore('songs'));
      work.oncomplete = () => done(ask.result);
      work.onerror = work.onabort = () => fail(work.error);
    });
  },

  async save(song) {
    this.songs.set(song.id, song);
    if (this.db) await this.deal('readwrite', (store) => store.put(song));
  },

  async remove(id) {
    this.songs.delete(id);
    if (this.db) await this.deal('readwrite', (store) => store.delete(id));
  },

  get(id) { return this.songs.get(id) || null; },
  byVideo(videoId) { return [...this.songs.values()].find((song) => song.videoId === videoId) || null; },

  /** Uusin ensin: viimeksi lisätty tai laulettu. */
  list(filter = '') {
    const words = filter.toLocaleLowerCase('fi').split(/\s+/).filter(Boolean), age = (song) => Math.max(song.created || 0, song.last || 0);
    return [...this.songs.values()]
      .filter((song) => words.every((word) => `${song.title} ${song.artist}`.toLocaleLowerCase('fi').includes(word)))
      .sort((a, b) => age(b) - age(a));
  },

  /** Poistaa videon kuvauksesta otetut sanat, kun niiden säilytysaika on täynnä. Ne haetaan uudelleen, kun kappale otetaan esiin. */
  async forgetOld() {
    for (const song of this.songs.values()) {
      if (!song.lyrics.fetched || Date.now() - song.lyrics.fetched <= KEEP) continue;
      Object.assign(song, { had: song.lyrics.plain.join('\n').length, lyrics: { origin: 'none', synced: null, plain: [] } });
      await this.save(song);
    }
  },

  /** Koko kirjasto yhtenä tekstinä, jonka voi viedä toiseen puhelimeen. Videon kuvauksesta otetut sanat haetaan siellä uudelleen. */
  pack() {
    const songs = [...this.songs.values()].map((song) => (song.lyrics.fetched ? { ...song, lyrics: { origin: 'none', synced: null, plain: [] } } : song));
    return JSON.stringify({ app: 'juhon-karaoke', version: 1, songs });
  },

  /** Lisää kirjastoon toisesta puhelimesta tuodut kappaleet. Omat kappaleet säilyvät. Palauttaa lisättyjen määrän. */
  async unpack(text) {
    let data;
    try { data = JSON.parse(text); } catch { data = null; }
    if (!data || data.app !== 'juhon-karaoke' || !Array.isArray(data.songs)) throw new Error('Tiedosto ei ole Juhon karaoken kirjasto.');
    let added = 0;
    for (const raw of data.songs) {
      const song = this.tidy(raw);
      if (!song || this.byVideo(song.videoId)) continue;
      await this.save(song);
      added++;
    }
    return added;
  },

  /** Tuodusta kappaleesta otetaan mukaan vain tunnetut tiedot oikeassa muodossa. */
  tidy(raw) {
    if (!raw || !/^[\w-]{11}$/.test(raw.videoId || '')) return null;
    const text = (value, limit) => String(value ?? '').slice(0, limit), number = (value) => (Number.isFinite(value) ? value : 0);
    const pairs = (list) => (Array.isArray(list) ? list.filter((row) => Array.isArray(row) && Number.isFinite(row[0])) : []);
    const given = raw.lyrics || {}, synced = pairs(given.synced).slice(0, 2000).map(([at, words]) => [at, text(words, 400)]);
    const plain = (Array.isArray(given.plain) ? given.plain : []).slice(0, 2000).map((row) => text(row, 400));
    const site = (url) => (/^https:\/\/unison\.betterlyrics\.org(\/|$)/.test(url || '') ? text(url, 300) : UNISON), { credit } = given;
    return {
      id: freshId(), videoId: raw.videoId, title: text(raw.title, 200) || 'Nimetön kappale', artist: text(raw.artist, 200),
      lyrics: {
        origin: ['pool', 'paste', 'video', 'gemini'].includes(given.origin) ? given.origin : 'none', source: text(given.source, 40),
        synced: synced.length ? synced : null, plain, duration: number(given.duration), auto: Boolean(given.auto), checked: Boolean(given.checked),
        ...(credit && credit.text ? { credit: { text: text(credit.text, 60), url: site(credit.url), by: text(credit.by, 60), byUrl: site(credit.byUrl) } } : {}),
      },
      marks: pairs(raw.marks).filter((row) => Number.isInteger(row[0]) && Number.isFinite(row[1])).slice(0, 500), offset: number(raw.offset), from: Number.isFinite(raw.from) ? raw.from : null, to: Number.isFinite(raw.to) ? raw.to : null,
      duration: number(raw.duration), created: Date.now(), sung: number(raw.sung), last: 0,
    };
  },
};
