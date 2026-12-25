'use strict';
/* YouTuben oma upotettu soitin. Sama osa kuin tietokoneversiossa. */

const YT_PROBLEMS = {
  2: 'Videon tunnus on virheellinen. Tarkista linkki.',
  5: 'Soitin ei pysty toistamaan tätä videota.',
  100: 'Video on poistettu tai yksityinen. Lisää kappaleesta toinen video.',
  101: 'YouTube ei anna toistaa tätä videota täällä. Lisää kappaleesta toinen video.',
  150: 'YouTube ei anna toistaa tätä videota täällä. Lisää kappaleesta toinen video.',
  153: 'YouTube ei tunnistanut sivua. Avaa sivu uudelleen tavallisessa selaimessa.',
};

let youTubeReady = null;
function loadYouTube() {
  if (window.YT && window.YT.Player) return Promise.resolve();
  if (!youTubeReady) {
    youTubeReady = new Promise((done, fail) => {
      const lost = () => fail(new Error('YouTubeen ei saada yhteyttä. Tarkista verkkoyhteys ja mainosten esto.'));
      const timer = setTimeout(lost, 15000);
      window.onYouTubeIframeAPIReady = () => { clearTimeout(timer); done(); };
      document.head.append(el('script', { src: 'https://www.youtube.com/iframe_api', onerror: lost }));
    }).catch((error) => { youTubeReady = null; throw error; });
  }
  return youTubeReady;
}

/** YouTuben oma upotettu soitin. Ääni ja kuva tulevat suoraan YouTubesta, eikä niihin kosketa. */
class YouTubePlayer {
  constructor(host, events) {
    this.host = host;
    this.events = events;
    this.volume = 100; // voimakkuutta säädetään puhelimen omista painikkeista
    this.playing = false;
    this.state = -1;
    this.trusted = false; // selain sallii äänen vasta, kun käyttäjä on kerran käynnistänyt videon itse
    this.trace = [];
    this.timers = [];
  }

  note(what) {
    this.trace.push(`${(performance.now() / 1000).toFixed(1)} ${what}`);
    if (this.trace.length > 60) this.trace.shift();
  }

  /** YouTube käynnistää upotetun videon usein mykistettynä. Avataan mykistys ja asetetaan voimakkuus. */
  wake() {
    if (!this.ready) return;
    this.api.unMute();
    this.api.setVolume(this.volume);
  }

  get muted() { return Boolean(this.ready && this.api.isMuted && this.api.isMuted()); }

  after(ms, fn) { this.timers.push(setTimeout(() => { if (this.ready) fn(); }, ms)); }
  calmDown() { this.timers.forEach(clearTimeout); this.timers = []; }

  /** YouTuben oma tekstitys päälle tai pois. Valitaan ensisijaisesti tekijän tekemä, muuten automaattinen. */
  setCaptions(on) {
    if (on === this.captions && (!on || this.track)) return;
    this.captions = on;
    this.track = null;
    if (!this.ready) return;
    const change = on ? this.api.loadModule : this.api.unloadModule;
    if (change) change.call(this.api, 'captions');
    if (on && this.playing) this.seekTrack();
  }

  pickTrack() {
    if (!this.captions || this.track || !this.ready) return Boolean(this.track);
    let tracks = [];
    try { tracks = this.api.getOption('captions', 'tracklist') || []; } catch { /* moduuli ei ole vielä valmis */ }
    if (!tracks.length) return false;
    const heard = tracks.find((t) => t.kind === 'asr'), made = tracks.filter((t) => t.kind !== 'asr');
    const same = (t, code) => code && String(t.languageCode).split('-')[0] === String(code).split('-')[0];
    this.track = made.find((t) => heard && same(t, heard.languageCode)) || heard || made.find((t) => same(t, 'fi')) || made[0];
    this.api.setOption('captions', 'track', this.track);
    this.api.setOption('captions', 'fontSize', 3);
    this.note(`tekstitys ${this.track.languageCode} ${this.track.kind || 'tehty'}`);
    this.events.captions({ automatic: this.track.kind === 'asr' });
    return true;
  }

  /** Tekstitysluettelo tulee vasta, kun video on käynnissä. */
  seekTrack() {
    for (const ms of [200, 900, 2000, 4000]) this.after(ms, () => this.pickTrack());
    this.after(6500, () => { if (this.captions && this.playing && !this.pickTrack()) this.events.captions(null); });
  }

  /** Toiston alussa varmistetaan muutaman kerran, että ääni todella avautui. */
  secureSound() {
    this.calmDown();
    this.wake();
    for (const ms of [250, 800, 1800]) this.after(ms, () => { if (this.muted) { this.note('mykistetty, avataan'); this.wake(); } });
    this.after(2200, () => { if (this.playing && !this.muted && !this.trusted) { this.trusted = true; this.events.trusted(); } });
    this.after(2800, () => { if (this.playing && this.muted) { this.trusted = false; this.events.silent('muted'); } });
  }

  async load(videoId, { captions = false, autoplay = false } = {}) {
    this.wantPlay = autoplay;
    this.videoId = videoId;
    await loadYouTube();
    if (this.videoId !== videoId) return;
    if (this.api) {
      // Sama soitin säilyy koko ajan. Uusi soitin alkaisi taas mykistettynä.
      if (!this.ready) return;
      this.calmDown();
      this.playing = false;
      this.track = null;
      this.setCaptions(captions);
      this.api.cueVideoById(videoId);
      if (autoplay) this.play();
      return;
    }
    this.ready = false;
    this.captions = captions;
    const spot = el('div');
    this.host.replaceChildren(spot);
    const vars = { playsinline: 1, rel: 0, hl: 'fi', iv_load_policy: 3, origin: location.origin };
    if (captions) vars.cc_load_policy = 1;
    this.api = new YT.Player(spot, {
      width: '100%', height: '100%', videoId, playerVars: vars,
      events: {
        onReady: () => {
          this.ready = true;
          this.note('valmis');
          this.wake();
          if (this.videoId && this.videoId !== videoId) this.api.cueVideoById(this.videoId);
          if (this.wantPlay) this.play();
        },
        onStateChange: ({ data }) => {
          const playing = data === 1, soon = performance.now() - this.asked < 6000;
          this.note(`tila ${data}${this.muted ? ' mykistetty' : ''}`);
          this.state = data;
          if (playing) {
            this.wantPlay = false;
            if (!soon && !this.trusted) this.note('käynnistettiin videosta');
            if (soon || !this.secured) this.secureSound();
            this.secured = true;
            if (this.captions && !this.track) this.seekTrack();
          }
          // Jos selain pysäyttää videon heti, kun mykistys avataan, käyttäjän täytyy napsauttaa videota itse.
          if (data === 2 && soon && !this.pausedByUs) this.events.silent('refused');
          if (playing !== this.playing && data !== 3) { this.playing = playing; this.events.state(playing); }
          if (data === 0) this.events.end();
        },
        onApiChange: () => this.pickTrack(),
        onError: ({ data }) => { this.note(`virhe ${data}`); this.calmDown(); this.events.problem(YT_PROBLEMS[data] || `YouTube ilmoitti virheestä ${data}.`, data); },
        onAutoplayBlocked: () => { this.note('selain esti'); this.events.silent('refused'); },
      },
    });
  }

  play() {
    this.asked = performance.now();
    this.pausedByUs = false;
    this.note('toista');
    if (!this.ready) { this.wantPlay = true; return; }
    this.wake();
    this.api.playVideo();
    // YouTube ei aina kerro, jos toisto ei lähde käyntiin.
    this.calmDown();
    this.after(7000, () => { if (this.state !== 1 && !this.pausedByUs) this.events.silent('stuck'); });
  }

  pause() { this.wantPlay = false; this.pausedByUs = true; this.calmDown(); if (this.ready) this.api.pauseVideo(); }
  seek(time) { if (this.ready) this.api.seekTo(Math.max(0, time), true); }
  get time() { return this.ready && this.api.getCurrentTime ? this.api.getCurrentTime() || 0 : 0; }
  get duration() { return this.ready && this.api.getDuration ? this.api.getDuration() || 0 : 0; }
  /** Hiljennetään, mutta soitin jää odottamaan seuraavaa kappaletta. */
  rest() { this.calmDown(); this.playing = false; this.videoId = null; if (this.ready) this.api.stopVideo(); this.pausedByUs = true; }
}
